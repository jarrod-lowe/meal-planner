package main

import (
	"errors"
	"fmt"
	"slices"
	"strings"
	"time"

	"github.com/golang-jwt/jwt/v5"
)

// identity is what a valid token says about its caller. Name and Email come
// from ID tokens only; access tokens carry neither.
type identity struct {
	Sub      string
	Name     string
	Email    string
	TokenUse string
	ClientID string
}

// verifier checks a Cognito token from the pool: the RS256 signature against
// the pool's keys, `iss`, `exp`, and then by `token_use`:
//   - an ID token must be for the SPA's web client (`aud`);
//   - an access token must be the MCP client's (`client_id`), issued for the
//     MCP resource (`aud`, set by RFC 8707's `resource` parameter).
//
// Anything else, the web client's access tokens included, is rejected.
type verifier struct {
	issuer      string
	webClientID string
	mcpClientID string
	mcpResource string
	keys        jwt.Keyfunc
	now         func() time.Time
}

func (v verifier) verify(token string) (identity, error) {
	claims := jwt.MapClaims{}
	_, err := jwt.ParseWithClaims(token, claims, v.keys,
		jwt.WithValidMethods([]string{jwt.SigningMethodRS256.Alg()}),
		jwt.WithIssuer(v.issuer),
		jwt.WithExpirationRequired(),
		jwt.WithIssuedAt(),
		jwt.WithTimeFunc(v.now),
	)
	if err != nil {
		return identity{}, err
	}
	str := func(key string) string {
		s, _ := claims[key].(string)
		return s
	}
	id := identity{Sub: str("sub"), TokenUse: str("token_use")}
	if id.Sub == "" {
		return identity{}, errors.New("no sub")
	}
	aud, err := claims.GetAudience()
	if err != nil {
		return identity{}, fmt.Errorf("aud: %w", err)
	}
	switch id.TokenUse {
	case "id":
		if !slices.Contains(aud, v.webClientID) {
			return identity{}, errors.New("ID token not for the web client")
		}
		id.ClientID = v.webClientID
		id.Name = strings.TrimSpace(str("name"))
		id.Email = str("email")
	case "access":
		if str("client_id") != v.mcpClientID {
			return identity{}, errors.New("access token not issued to the MCP client")
		}
		if !slices.Contains(aud, v.mcpResource) {
			return identity{}, errors.New("access token not for the MCP resource")
		}
		id.ClientID = v.mcpClientID
	default:
		return identity{}, fmt.Errorf("token_use %q", id.TokenUse)
	}
	return id, nil
}
