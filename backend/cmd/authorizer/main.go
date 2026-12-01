// Command authorizer is the REST API's Lambda TOKEN authoriser (DESIGN §5,
// §6). It accepts the SPA's Cognito ID tokens and MCP clients' access
// tokens, verified against the pool's JWKS, and passes the caller to the
// Lambdas as scalar context keys.
package main

import (
	"context"
	"log/slog"
	"os"
	"time"

	"github.com/MicahParks/keyfunc/v3"
	"github.com/aws/aws-lambda-go/lambda"
)

func main() {
	log := slog.New(slog.NewJSONHandler(os.Stdout, nil))
	env := map[string]string{}
	for _, name := range []string{"USER_POOL_ISSUER", "WEB_CLIENT_ID", "MCP_CLIENT_ID", "MCP_RESOURCE"} {
		env[name] = os.Getenv(name)
		if env[name] == "" {
			log.Error("starting", "error", name+" is not set")
			os.Exit(1)
		}
	}
	// Fetched once per cold start, and again (rate-limited) for an unknown
	// key ID, so a rotated key is picked up.
	keys, err := keyfunc.NewDefaultCtx(context.Background(), []string{env["USER_POOL_ISSUER"] + "/.well-known/jwks.json"})
	if err != nil {
		log.Error("starting", "error", err.Error())
		os.Exit(1)
	}
	h := &handler{
		verifier: verifier{
			issuer:      env["USER_POOL_ISSUER"],
			webClientID: env["WEB_CLIENT_ID"],
			mcpClientID: env["MCP_CLIENT_ID"],
			mcpResource: env["MCP_RESOURCE"],
			keys:        keys.Keyfunc,
			now:         time.Now,
		},
		log: log,
	}
	lambda.Start(h.handle)
}
