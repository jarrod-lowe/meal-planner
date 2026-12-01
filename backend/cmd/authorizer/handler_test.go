package main

import (
	"bytes"
	"context"
	"encoding/json"
	"log/slog"
	"strings"
	"testing"

	"github.com/aws/aws-lambda-go/events"
)

const testMethodArn = "arn:aws:execute-api:ap-southeast-2:123456789012:abc123/api/GET/holidays"

func newTestHandler(t *testing.T) (signer, *handler, *bytes.Buffer) {
	t.Helper()
	s := newSigner(t)
	var logs bytes.Buffer
	return s, &handler{verifier: s.verifier, log: slog.New(slog.NewJSONHandler(&logs, nil))}, &logs
}

func authorize(t *testing.T, h *handler, token string) (events.APIGatewayCustomAuthorizerResponse, error) {
	t.Helper()
	return h.handle(context.Background(), events.APIGatewayCustomAuthorizerRequest{
		Type:               "TOKEN",
		AuthorizationToken: token,
		MethodArn:          testMethodArn,
	})
}

func TestHandleAllowsEveryMethodOfTheStage(t *testing.T) {
	s, h, _ := newTestHandler(t)
	got, err := authorize(t, h, sign(t, s.key, testKeyID, idClaims()))
	if err != nil {
		t.Fatalf("handle() error = %v", err)
	}
	if got.PrincipalID != "sub-1" {
		t.Errorf("PrincipalID = %q, want sub-1", got.PrincipalID)
	}
	// The policy is cached per token, so it must cover every route, not just
	// the one first called.
	want := events.APIGatewayCustomAuthorizerPolicy{
		Version: "2012-10-17",
		Statement: []events.IAMPolicyStatement{{
			Action:   []string{"execute-api:Invoke"},
			Effect:   "Allow",
			Resource: []string{"arn:aws:execute-api:ap-southeast-2:123456789012:abc123/api/*/*"},
		}},
	}
	gotPolicy, _ := json.Marshal(got.PolicyDocument)
	wantPolicy, _ := json.Marshal(want)
	if string(gotPolicy) != string(wantPolicy) {
		t.Errorf("PolicyDocument = %s, want %s", gotPolicy, wantPolicy)
	}
}

func TestHandleContextIsScalar(t *testing.T) {
	s, h, _ := newTestHandler(t)
	tests := []struct {
		name  string
		token string
		want  map[string]any
	}{
		{
			name:  "ID token",
			token: sign(t, s.key, testKeyID, idClaims()),
			want:  map[string]any{"sub": "sub-1", "name": "Sam Smith", "email": "sam@example.com", "tokenUse": "id", "clientId": testWebClientID},
		},
		{
			name:  "access token",
			token: sign(t, s.key, testKeyID, accessClaims()),
			want:  map[string]any{"sub": "sub-1", "name": "", "email": "", "tokenUse": "access", "clientId": testMCPClientID},
		},
		{
			name:  "with a Bearer prefix",
			token: "Bearer " + sign(t, s.key, testKeyID, accessClaims()),
			want:  map[string]any{"sub": "sub-1", "name": "", "email": "", "tokenUse": "access", "clientId": testMCPClientID},
		},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			got, err := authorize(t, h, tt.token)
			if err != nil {
				t.Fatalf("handle() error = %v", err)
			}
			// API Gateway rejects objects and arrays in a Lambda authoriser's
			// context: every value must be a string, number or boolean.
			for k, v := range got.Context {
				switch v.(type) {
				case string, bool, int, int64, float64:
				default:
					t.Errorf("Context[%q] = %T, want a scalar", k, v)
				}
			}
			gotJSON, _ := json.Marshal(got.Context)
			wantJSON, _ := json.Marshal(tt.want)
			if string(gotJSON) != string(wantJSON) {
				t.Errorf("Context = %s, want %s", gotJSON, wantJSON)
			}
		})
	}
}

func TestHandleDeniesWithUnauthorized(t *testing.T) {
	s, h, logs := newTestHandler(t)
	token := sign(t, s.key, testKeyID, with(accessClaims(), map[string]any{"client_id": testWebClientID}))
	_, err := authorize(t, h, token)
	// This exact error is what makes API Gateway answer 401, as the Cognito
	// authoriser did.
	if err == nil || err.Error() != "Unauthorized" {
		t.Fatalf("handle() error = %v, want Unauthorized", err)
	}
	if strings.Contains(logs.String(), token) {
		t.Error("the log must never contain the token")
	}
	var line map[string]any
	if err := json.Unmarshal(bytes.TrimSpace(logs.Bytes()), &line); err != nil {
		t.Fatalf("log line %q: %v", logs.String(), err)
	}
	if line["msg"] != "denied" || line["reason"] == "" || line["reason"] == nil {
		t.Errorf("log line = %v, want msg denied with a reason", line)
	}
}

func TestHandleDeniesAMissingToken(t *testing.T) {
	_, h, _ := newTestHandler(t)
	for _, token := range []string{"", "Bearer ", "Bearer"} {
		if _, err := authorize(t, h, token); err == nil || err.Error() != "Unauthorized" {
			t.Errorf("handle(%q) error = %v, want Unauthorized", token, err)
		}
	}
}

func TestHandleLogsAllowedClaimsButNotTheToken(t *testing.T) {
	s, h, logs := newTestHandler(t)
	token := sign(t, s.key, testKeyID, accessClaims())
	if _, err := authorize(t, h, token); err != nil {
		t.Fatal(err)
	}
	if strings.Contains(logs.String(), token) {
		t.Error("the log must never contain the token")
	}
	var line map[string]any
	if err := json.Unmarshal(bytes.TrimSpace(logs.Bytes()), &line); err != nil {
		t.Fatalf("log line %q: %v", logs.String(), err)
	}
	for k, want := range map[string]any{"msg": "allowed", "sub": "sub-1", "tokenUse": "access", "clientId": testMCPClientID} {
		if line[k] != want {
			t.Errorf("log %s = %v, want %v", k, line[k], want)
		}
	}
}

func TestStageResource(t *testing.T) {
	tests := map[string]string{
		testMethodArn: "arn:aws:execute-api:ap-southeast-2:123456789012:abc123/api/*/*",
		"arn:aws:execute-api:ap-southeast-2:123456789012:abc123/api/PUT/holidays/h1/meals/m1": "arn:aws:execute-api:ap-southeast-2:123456789012:abc123/api/*/*",
	}
	for in, want := range tests {
		if got, err := stageResource(in); err != nil || got != want {
			t.Errorf("stageResource(%q) = %q, %v; want %q", in, got, err, want)
		}
	}
	for _, in := range []string{"", "arn:aws:execute-api:ap-southeast-2:123456789012:abc123"} {
		if _, err := stageResource(in); err == nil {
			t.Errorf("stageResource(%q) want an error", in)
		}
	}
}
