package main

import (
	"crypto/rand"
	"crypto/rsa"
	"encoding/base64"
	"encoding/json"
	"math/big"
	"testing"
	"time"

	"github.com/MicahParks/keyfunc/v3"
	"github.com/golang-jwt/jwt/v5"
)

const (
	testIssuer      = "https://cognito-idp.ap-southeast-2.amazonaws.com/ap-southeast-2_example"
	testWebClientID = "web-client"
	testMCPClientID = "mcp-client"
	testMCPResource = "https://meal-planner-test.example.com/mcp"
	testKeyID       = "key-1"
)

var testNow = time.Date(2026, 12, 2, 9, 0, 0, 0, time.UTC)

// signer holds a locally generated key and a verifier that trusts it through
// a JWKS document, as the pool's would be.
type signer struct {
	key      *rsa.PrivateKey
	verifier verifier
}

func newRSAKey(t *testing.T) *rsa.PrivateKey {
	t.Helper()
	key, err := rsa.GenerateKey(rand.Reader, 2048)
	if err != nil {
		t.Fatal(err)
	}
	return key
}

func jwksJSON(t *testing.T, kid string, pub *rsa.PublicKey) json.RawMessage {
	t.Helper()
	raw, err := json.Marshal(map[string]any{"keys": []map[string]string{{
		"kty": "RSA",
		"alg": "RS256",
		"use": "sig",
		"kid": kid,
		"n":   base64.RawURLEncoding.EncodeToString(pub.N.Bytes()),
		"e":   base64.RawURLEncoding.EncodeToString(big.NewInt(int64(pub.E)).Bytes()),
	}}})
	if err != nil {
		t.Fatal(err)
	}
	return raw
}

func newSigner(t *testing.T) signer {
	t.Helper()
	key := newRSAKey(t)
	keys, err := keyfunc.NewJWKSetJSON(jwksJSON(t, testKeyID, &key.PublicKey))
	if err != nil {
		t.Fatal(err)
	}
	return signer{key: key, verifier: verifier{
		issuer:      testIssuer,
		webClientID: testWebClientID,
		mcpClientID: testMCPClientID,
		mcpResource: testMCPResource,
		keys:        keys.Keyfunc,
		now:         func() time.Time { return testNow },
	}}
}

func sign(t *testing.T, key *rsa.PrivateKey, kid string, claims jwt.MapClaims) string {
	t.Helper()
	token := jwt.NewWithClaims(jwt.SigningMethodRS256, claims)
	token.Header["kid"] = kid
	signed, err := token.SignedString(key)
	if err != nil {
		t.Fatal(err)
	}
	return signed
}

// idClaims are an ID token's claims for the SPA's web client.
func idClaims() jwt.MapClaims {
	return jwt.MapClaims{
		"iss":       testIssuer,
		"sub":       "sub-1",
		"aud":       testWebClientID,
		"token_use": "id",
		"name":      "Sam Smith",
		"email":     "sam@example.com",
		"iat":       testNow.Add(-time.Minute).Unix(),
		"exp":       testNow.Add(time.Hour).Unix(),
	}
}

// accessClaims are an access token's claims for the MCP client, issued with
// the MCP resource as its audience.
func accessClaims() jwt.MapClaims {
	return jwt.MapClaims{
		"iss":       testIssuer,
		"sub":       "sub-1",
		"aud":       testMCPResource,
		"client_id": testMCPClientID,
		"token_use": "access",
		"scope":     "openid",
		"username":  "sub-1",
		"iat":       testNow.Add(-time.Minute).Unix(),
		"exp":       testNow.Add(time.Hour).Unix(),
	}
}

func with(claims jwt.MapClaims, changes map[string]any) jwt.MapClaims {
	for k, v := range changes {
		if v == nil {
			delete(claims, k)
		} else {
			claims[k] = v
		}
	}
	return claims
}

func TestVerifyAccepts(t *testing.T) {
	s := newSigner(t)
	tests := []struct {
		name   string
		claims jwt.MapClaims
		want   identity
	}{
		{
			name:   "the web client's ID token",
			claims: idClaims(),
			want:   identity{Sub: "sub-1", Name: "Sam Smith", Email: "sam@example.com", TokenUse: "id", ClientID: testWebClientID},
		},
		{
			name:   "the MCP client's access token for the MCP resource",
			claims: accessClaims(),
			want:   identity{Sub: "sub-1", TokenUse: "access", ClientID: testMCPClientID},
		},
		{
			name:   "an access token whose audience lists the MCP resource among others",
			claims: with(accessClaims(), map[string]any{"aud": []string{"other", testMCPResource}}),
			want:   identity{Sub: "sub-1", TokenUse: "access", ClientID: testMCPClientID},
		},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			got, err := s.verifier.verify(sign(t, s.key, testKeyID, tt.claims))
			if err != nil {
				t.Fatalf("verify() error = %v", err)
			}
			if got != tt.want {
				t.Errorf("verify() = %+v, want %+v", got, tt.want)
			}
		})
	}
}

func TestVerifyRejects(t *testing.T) {
	s := newSigner(t)
	otherPool := newRSAKey(t)
	hmac, err := jwt.NewWithClaims(jwt.SigningMethodHS256, idClaims()).SignedString([]byte("secret"))
	if err != nil {
		t.Fatal(err)
	}
	none, err := jwt.NewWithClaims(jwt.SigningMethodNone, idClaims()).SignedString(jwt.UnsafeAllowNoneSignatureType)
	if err != nil {
		t.Fatal(err)
	}
	tests := []struct {
		name  string
		token string
	}{
		{"an ID token for another client", sign(t, s.key, testKeyID, with(idClaims(), map[string]any{"aud": "other-client"}))},
		{"an ID token with no audience", sign(t, s.key, testKeyID, with(idClaims(), map[string]any{"aud": nil}))},
		{"an ID token from another issuer", sign(t, s.key, testKeyID, with(idClaims(), map[string]any{"iss": "https://cognito-idp.ap-southeast-2.amazonaws.com/ap-southeast-2_other"}))},
		{"an expired ID token", sign(t, s.key, testKeyID, with(idClaims(), map[string]any{"exp": testNow.Add(-time.Minute).Unix()}))},
		{"an ID token with no expiry", sign(t, s.key, testKeyID, with(idClaims(), map[string]any{"exp": nil}))},
		{"an ID token with no sub", sign(t, s.key, testKeyID, with(idClaims(), map[string]any{"sub": nil}))},
		{"an ID token signed by another pool's key", sign(t, otherPool, testKeyID, idClaims())},
		{"an ID token signed with an unknown key ID", sign(t, s.key, "key-2", idClaims())},
		{"an HMAC-signed token", hmac},
		{"an unsigned token", none},
		{"the web client's access token", sign(t, s.key, testKeyID, with(accessClaims(), map[string]any{"client_id": testWebClientID, "aud": nil}))},
		{"another client's access token for the MCP resource", sign(t, s.key, testKeyID, with(accessClaims(), map[string]any{"client_id": "other-client"}))},
		{"the MCP client's access token for another audience", sign(t, s.key, testKeyID, with(accessClaims(), map[string]any{"aud": "https://elsewhere.example.com/mcp"}))},
		{"the MCP client's access token with no audience", sign(t, s.key, testKeyID, with(accessClaims(), map[string]any{"aud": nil}))},
		{"an expired access token", sign(t, s.key, testKeyID, with(accessClaims(), map[string]any{"exp": testNow.Add(-time.Minute).Unix()}))},
		{"an access token from another issuer", sign(t, s.key, testKeyID, with(accessClaims(), map[string]any{"iss": "https://example.com"}))},
		{"a token of another use", sign(t, s.key, testKeyID, with(idClaims(), map[string]any{"token_use": "refresh"}))},
		{"a token with no use", sign(t, s.key, testKeyID, with(idClaims(), map[string]any{"token_use": nil}))},
		{"a malformed token", "not-a-jwt"},
		{"a token with a garbage payload", "eyJhbGciOiJSUzI1NiJ9.!!!.sig"},
		{"an empty token", ""},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			if got, err := s.verifier.verify(tt.token); err == nil {
				t.Errorf("verify() = %+v, want an error", got)
			}
		})
	}
}
