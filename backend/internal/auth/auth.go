// Package auth reads the caller from an API Gateway proxy event's authoriser
// context. It reads both shapes the API has used: the Cognito user-pool
// authoriser's nested `claims` map, and the Lambda JWT authoriser's scalar
// keys (`sub`, `name`, `email`; cmd/authorizer). An ID token carries `name`
// and `email`; an MCP client's access token carries neither.
package auth

import (
	"errors"
	"strings"

	"github.com/aws/aws-lambda-go/events"
)

// ErrNoCaller means the event has no usable `sub` claim.
var ErrNoCaller = errors.New("no sub claim in the request's authoriser context")

// Caller is the signed-in user making a request.
type Caller struct {
	Sub  string
	Name string
}

// CallerFromRequest returns the caller from the authoriser's context. The
// name falls back to the email's local part, then to the sub.
func CallerFromRequest(req events.APIGatewayProxyRequest) (Caller, error) {
	values := req.RequestContext.Authorizer
	if claims, ok := values["claims"].(map[string]any); ok {
		values = claims
	}
	sub, _ := values["sub"].(string)
	if sub == "" {
		return Caller{}, ErrNoCaller
	}
	name, _ := values["name"].(string)
	name = strings.TrimSpace(name)
	if name == "" {
		email, _ := values["email"].(string)
		name = EmailLocalPart(email)
	}
	if name == "" {
		name = sub
	}
	return Caller{Sub: sub, Name: name}, nil
}

// EmailLocalPart returns the part of an email address before the `@`.
func EmailLocalPart(email string) string {
	local, _, _ := strings.Cut(email, "@")
	return local
}
