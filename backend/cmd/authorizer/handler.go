package main

import (
	"context"
	"errors"
	"fmt"
	"log/slog"
	"strings"

	"github.com/aws/aws-lambda-go/events"
	"github.com/golang-jwt/jwt/v5"
)

// errUnauthorized is the exact error that makes API Gateway answer 401.
var errUnauthorized = errors.New("Unauthorized")

type handler struct {
	verifier verifier
	log      *slog.Logger
}

// handle is a TOKEN authoriser: the Authorization header (with or without
// "Bearer ") in, a policy and scalar context out. API Gateway caches the
// result per token, so the policy allows every method of the stage.
func (h *handler) handle(_ context.Context, req events.APIGatewayCustomAuthorizerRequest) (events.APIGatewayCustomAuthorizerResponse, error) {
	token := strings.TrimSpace(req.AuthorizationToken)
	if scheme, rest, ok := strings.Cut(token, " "); ok && strings.EqualFold(scheme, "Bearer") {
		token = strings.TrimSpace(rest)
	} else if strings.EqualFold(token, "Bearer") {
		token = ""
	}
	if token == "" {
		h.log.Info("denied", "reason", "no token")
		return events.APIGatewayCustomAuthorizerResponse{}, errUnauthorized
	}
	id, err := h.verifier.verify(token)
	if err != nil {
		h.deny(token, err)
		return events.APIGatewayCustomAuthorizerResponse{}, errUnauthorized
	}
	resource, err := stageResource(req.MethodArn)
	if err != nil {
		h.log.Error("denied", "reason", err.Error())
		return events.APIGatewayCustomAuthorizerResponse{}, errUnauthorized
	}
	h.log.Info("allowed", "sub", id.Sub, "tokenUse", id.TokenUse, "clientId", id.ClientID)
	return events.APIGatewayCustomAuthorizerResponse{
		PrincipalID: id.Sub,
		PolicyDocument: events.APIGatewayCustomAuthorizerPolicy{
			Version: "2012-10-17",
			Statement: []events.IAMPolicyStatement{{
				Action:   []string{"execute-api:Invoke"},
				Effect:   "Allow",
				Resource: []string{resource},
			}},
		},
		// Scalars only: API Gateway rejects objects in this context.
		Context: map[string]any{
			"sub":      id.Sub,
			"name":     id.Name,
			"email":    id.Email,
			"tokenUse": id.TokenUse,
			"clientId": id.ClientID,
		},
	}, nil
}

// deny logs why a token was refused, with its unverified non-secret claims
// for diagnosis; never the token itself.
func (h *handler) deny(token string, reason error) {
	attrs := []any{"reason", reason.Error()}
	claims := jwt.MapClaims{}
	if _, _, err := jwt.NewParser().ParseUnverified(token, claims); err == nil {
		for _, key := range []string{"token_use", "client_id", "aud", "iss", "sub"} {
			if v, ok := claims[key]; ok {
				attrs = append(attrs, key, v)
			}
		}
	}
	h.log.Info("denied", attrs...)
}

// stageResource turns a method ARN
// (arn:aws:execute-api:<region>:<account>:<api>/<stage>/<method>/<path>) into
// one covering every method and path of that API's stage.
func stageResource(methodArn string) (string, error) {
	parts := strings.SplitN(methodArn, "/", 3)
	if len(parts) < 3 || !strings.HasPrefix(parts[0], "arn:") || parts[1] == "" {
		return "", fmt.Errorf("unexpected method ARN %q", methodArn)
	}
	return parts[0] + "/" + parts[1] + "/*/*", nil
}
