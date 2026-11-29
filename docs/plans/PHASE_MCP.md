# Phase MCP: An MCP server for AI clients

**Goal:** let an MCP client (Claude Code is the spike-proven one; ChatGPT
when its apps UI arrives) answer questions about a holiday — shopping
lists, shortfalls, stock — and then act on it, through a stateless MCP
server that runs the planning engine server-side and replays the REST API
for every fact and write.

You can:

- connect an MCP client to your meal-planner account, signing in with your
  usual credentials
- ask it which holidays you're a member of
- ask it for a holiday's meals and trips, a trip's shopping list, the
  shortfalls, or projected stock, and get the same numbers the app shows
- ask it to search the catalogue
- tell it what you bought on a trip, or to add or consume stock, and see the
  change in the app
- have it create and edit recipes

Source: [MCP.md](../design/MCP.md) — this phase implements that design.
DESIGN.md is unchanged (no existing component's behaviour changes); its §5
(API) and §6 (Lambdas) are the reference for the endpoints the server
replays.

This is not a numbered phase, and it doesn't renumber or delay phases 8–9 in
[IMPLEMENTATION_PLAN.md](IMPLEMENTATION_PLAN.md). PRs MCP.1 and MCP.2 are
purely additive and can start any time; **PR MCP.3 is stacked after phase 8**,
whose recorded purchases its write tools use. Branch: `phase-mcp`.

## Decisions

- **No UI**, so the i18n, theme and phone-first rules don't apply, and there
  are no Playwright tests: the flows run in the MCP client, not a browser we
  control. The handler is TypeScript tested in Vitest, and `make test` gates
  it as usual. The engine's purity rule is untouched: `backend/mcp` imports
  `src/lib/engine`; the engine imports nothing new.
- **Lambda behind an HTTP API**, not a function URL: in this account
  function URLs 403 every unsigned request even with `AuthType NONE`
  (spike-proven, root cause unexplained), while an HTTP API `$default`
  stage worked first try. The API's execute-api endpoint is public, the
  same posture as the app's existing REST API: nothing names it, and
  direct callers still face JWT validation, the body cap and the quota. A
  new `terraform/module/mcp/` (not the shared `terraform/module/lambda/`,
  whose Go runtime, handler and zip name are hardcoded) holds the function
  (newest Node runtime at implementation, arm64, 512 MB, 10 s,
  `reserved_concurrency = 4`) and the HTTP API. Code is deployed
  out-of-band by `make deploy-lambdas` like the Go Lambdas: placeholder
  zip at apply time, `ignore_changes` on filename and hash. The module is
  instantiated **from within** the meal-planner module (`lambdas.tf`), so
  `cdn.tf` can reference the API's execute-api host, and the function name
  joins the module's `lambda_function_names` output so `deploy-lambda/mcp`
  finds it. Env vars: `API_BASE_URL` (the existing REST API's
  execute-api stage URL,
  `https://<api-id>.execute-api.<region>.amazonaws.com/api`),
  `USER_POOL_ISSUER` (`https://cognito-idp.<region>.amazonaws.com/<poolId>`),
  `MCP_RESOURCE` (`https://<site-domain>/mcp` — the audience and the
  discovery document's `resource`), and `DAILY_CALL_QUOTA` backed by the
  `mcp_quota` counter table.
- **CloudFront:** a new `mcp` origin (the HTTP API's execute-api host,
  HTTPS-only) and two ordered behaviours beside `/api/*` in `cdn.tf`:
  `/mcp*` with the `/api/*` behaviour's managed policies (`CachingDisabled`
  and `AllViewerExceptHostHeader`, so the Authorization header reaches the
  Lambda) and the same security response headers policy; `/.well-known/*`
  cached with a long TTL and invalidated on deploy, since the document only
  changes with infrastructure. Editing the meal-planner module replans the
  app stamp; `make deploy-test` already handles that.
- **Cognito gains an OAuth surface, spike-shaped.** Today the pool has no
  hosted UI domain and no OAuth at all (`cognito.tf`: Amplify SRP only).
  PR MCP.1 adds: an `aws_cognito_user_pool_domain` with
  `managed_login_version = 2`; **managed-login branding per client** with
  Cognito-provided values; a **resource server whose identifier is the MCP
  endpoint URL** (without it, every token exchange fails with an opaque
  `invalid_grant`); and a **pre-created public client** — authorization
  code + PKCE, scopes `openid`, `SupportedIdentityProviders =
  ["COGNITO"]`, callbacks `http://localhost:<port>/callback` (explicit
  port; the portless form breaks the login page) plus ChatGPT's stable
  redirect URI. **Dynamic client registration stays off**: a security
  review found open DCR is a phishing-to-token path, and the spike proved
  we don't need it. The SPA's `web` client is untouched —
  `allowed_oauth_flows_user_pool_client` stays `false` — and the SPA keeps
  using ID tokens over SRP; nothing about human sign-in changes.
- **Tokens.** MCP clients run OAuth authorization code + PKCE against the
  hosted UI and send Cognito **access** tokens, where the SPA sends ID tokens.
  The spike proved the client side end to end: Claude Code (with
  `--client-id` and `--callback-port`) follows discovery to the issuer's
  OIDC document, signs in, sends the RFC 8707 `resource` parameter, and the
  access token comes back with `aud` equal to the MCP URL. Still unproven is
  the app's own API side: AWS documents that a scope-less
  `CognitoAuthorizer` — ours, `[]` in `openapi.yaml` — is ID-token
  authorization, and access tokens may need OAuth scopes on the method. The
  first `list_holidays` call against the real API settles it, and task 10b
  is the fix if access tokens are rejected: a Lambda JWT authorizer that
  takes either token type. The handler validates with `jose`: signature
  via a module-cached remote JWKS from the issuer, plus `iss`, `exp`,
  `token_use = access`, and `aud` equal to `MCP_RESOURCE`.
- **Transport is hand-written**, not an SDK: stateless JSON over the HTTP
  API's payload. Single JSON-RPC requests only — a batch gets `-32600`.
  `initialize` negotiates the protocol version (echo the client's if it's
  one of `2025-06-18` through `2026-07-28`, else `2025-06-18`), `ping`,
  `tools/list`, `tools/call`; notifications get `202`; `GET /mcp` gets
  `405`; no `Mcp-Session-Id` is ever issued.
  `GET /.well-known/oauth-protected-resource` returns the constant
  discovery document; other well-known paths `404`.
- **Tools are thin:** validate arguments, replay the API, render compact
  JSON. Reads fetch the holiday partition and catalogue once per call (in
  parallel) and run `plan()` server-side; writes are one API operation each.
  Errors come back as MCP tool errors with human-readable text, and the
  server's `instructions` field summarises the domain terms
  (holiday/meal/mealtime/trip/stock) so the model doesn't guess.
- **`list_holidays` is the first tool**, because one call through it
  exercises the OAuth flow, JWT validation, CloudFront, the replay and the
  API authorizer's access-token acceptance — everything the spike couldn't
  test against the real pool.
- **Engine inputs are extracted.** `engineFacts()`/`engineCatalogue()` move
  from `src/lib/stores/plan.svelte.ts` to a pure `src/lib/engine/inputs.ts`;
  the store imports them from there, and the MCP bundle can too (esbuild
  can't resolve `.svelte.ts`).
- **`now`** for `plan()` is the current time in the holiday's IANA zone via
  `Intl` (Lambda's Node runtimes ship full ICU).
- **Writes ride these paths** (note the real names): stock changes are
  `PUT /holidays/{holidayId}/stock-changes/{id}` — not `/stock/` — and
  recipes `PUT /catalogue/recipes/{id}`, with new ingredients created first
  via `PUT /catalogue/ingredients/{id}`, matching the pickers' helpfulness.
  IDs are client-generated UUIDv7 reusing the app's generator; creates send
  `version` `0` — DESIGN §5.1's create sentinel, which is what makes
  `attribute_not_exists` apply in `backend/internal/store` — and updates are
  version-conditioned. `update_recipe` is read-then-write, and a `409`
  returns "someone else changed this recipe — re-read it and retry" rather
  than retrying silently.
- **The cost ceiling is enforced, not just alarmed.** Reserved concurrency
  caps simultaneous calls, not volume (~100 ms calls through four slots ≈
  millions a day, each with its replayed API charges), so the handler takes
  one conditional increment against a per-day counter in a tiny `mcp_quota`
  DynamoDB table and answers `429` past the quota (default 2,000/day; env
  var `DAILY_CALL_QUOTA`). Alarms (daily `Invocations`, `Throttles`, SNS
  topic the human subscribes to once) watch; the quota stops. Unauthenticated
  traffic is cheaper still: JWT validation runs before the increment, so it
  never touches DynamoDB or the API (~$1 per million rejections, bounded by
  reserved concurrency); bodies over 64 KB get `413`; and the discovery
  document is served from the CloudFront cache. A WAF rate-based rule is the
  escalation if a flood ever materialises.
- **IMPLEMENTATION_PLAN.md is not renumbered.** This plan sources from
  MCP.md; when the phase is done a line can note it there without a number.

## PR MCP.1: Walking skeleton (the gate is already passed)

- [ ] **1. Cognito OAuth surface.** In
      `terraform/module/meal-planner/cognito.tf`: the hosted-UI domain
      (`managed_login_version = 2`), managed-login branding for the new
      client (Cognito-provided values), the resource server whose
      identifier is `https://<site-domain>/mcp`, and the pre-created
      public client (code + PKCE, scopes `openid`,
      `SupportedIdentityProviders = ["COGNITO"]`, callbacks
      `http://localhost:<port>/callback` and ChatGPT's stable redirect).
      No DCR setting; the `web` client's flags don't change. Send complete
      client configs in Terraform always — Cognito's update APIs reset
      every omitted field.
  - Tests first: the module's Terraform tests assert the domain's managed
    login version, the branding resource, the resource server identifier,
    the client's flows/scopes/IdPs/callbacks, and that `web` still has no
    OAuth flows and no DCR is configured.
- [ ] **2. MCP Lambda module.** `terraform/module/mcp/` (`main.tf`,
      `variables.tf`, `outputs.tf`): function (Node runtime, arm64, 512 MB,
      10 s, `reserved_concurrency = 4`, placeholder zip + `ignore_changes`),
      the HTTP API in front of it (`$default` stage, a `$default` route to
      a Lambda-proxy integration, the invoke permission), role with
      logs-only policy plus one conditional-write permission on the
      `mcp_quota` table, log group (14-day retention), the `mcp_quota`
      table itself (on-demand, one item per UTC day), env vars from the
      meal-planner module; instantiated as `module "mcp"` in `lambdas.tf`,
      function name added to the `lambda_function_names` output.
  - Tests first: module test asserting runtime, arch, memory, timeout,
    reserved concurrency, the HTTP API route/stage/permission, env vars,
    the quota table and its IAM, and the placeholder-zip lifecycle.
- [ ] **3. CloudFront origin and behaviours.** The `mcp` origin (the HTTP
      API's execute-api host) and the ordered behaviours in
      `terraform/module/meal-planner/cdn.tf`: `/mcp*` with the `/api/*`
      locals (no cache, Authorization forwarded), `/.well-known/*` cached
      with a long TTL and invalidated on deploy.
  - Tests first: the distribution test asserts the origin and both
    behaviours' policies and methods, and the well-known behaviour's cache
    TTL.
- [ ] **4. Test and build wiring.** `backend/mcp/src/` picked up by the
      Vitest node project (`vite.config.ts` include), `tsconfig.json` and
      `eslint.config.js`; Makefile rules to esbuild
      `backend/mcp/src/index.ts` into `dist/lambdas/mcp/index.mjs` and zip it
      to `dist/archives/mcp.zip`; `mcp` added to `LAMBDAS`.
  - Tests first: the transport tests in task 5 are written before the
    handler and only run once this wiring lands; `make build` produces the
    zip; `make validate` and `make test` stay green.
- [ ] **5. Transport core.** `backend/mcp/src/{protocol,handler}.ts`: HTTP
      API payload → a `413` for bodies over 64 KB, routing, JSON-RPC parse,
      `initialize` (version negotiation, capabilities, serverInfo), `ping`,
      `tools/list`, `tools/call` dispatch, `202` for notifications, `405`
      for `GET /mcp`. Authentication failures are `401` with
      `WWW-Authenticate: Bearer resource_metadata="<site
      origin>/.well-known/oauth-protected-resource"` — the challenge the
      MCP spec requires, and the only way a client facing `/mcp` finds
      discovery that lives at the origin root. The daily-quota check (one
      conditional increment on the day's `mcp_quota` item, `429` past the
      limit) runs **after** JWT validation, so unauthenticated requests
      never touch DynamoDB.
  - Tests first: initialize round trip, including an unsupported version
    falling back to `2025-06-18`; `ping`; `tools/list` shape; dispatch to a
    registered fake tool; notification → `202`; malformed JSON → `-32700`;
    a non-request → `-32600`; a batch → `-32600`; unknown method →
    `-32601`; `GET /mcp` → `405`; no session header on any response; a call
    at the quota → `429` with a clear message, and the counter's key is the
    UTC date; an oversized body → `413`; a `401` carries `WWW-Authenticate`
    with the `resource_metadata` URL.
- [ ] **6. Discovery document.** `backend/mcp/src/discovery.ts`: the constant
      protected-resource metadata — `resource` is the MCP endpoint URL
      (`MCP_RESOURCE`), which compliant clients then send as Cognito's
      `resource` parameter — pointing at the Cognito issuer.
  - Tests first: the exact document shape (`resource`, `authorization_servers`
    with the issuer); other well-known paths → `404`.
- [ ] **7. JWT validation.** `backend/mcp/src/auth.ts`: `jose` with a
      module-cached remote JWKS; `iss`, `exp`, `token_use = access`, and
      `aud` equal to `MCP_RESOURCE`; the `sub` passed to the tools.
  - Tests first (locally generated keys): a valid access token passes and
    yields its `sub`; expired, wrong issuer, `token_use = id`, a wrong
    audience and a missing audience each reject with `401`, every `401`
    carrying the `WWW-Authenticate` challenge; garbage too; and rejection
    happens before any quota write.
- [ ] **8. `list_holidays` and the first replay.** `backend/mcp/src/tools.ts`
      with the tool registry, and a minimal API replay
      (`GET {API_BASE_URL}/holidays`) rendering id, name and dates.
  - Tests first: fields mapped compactly; the Authorization header is sent;
    `401`/`403`/`404`/`5xx` become tool errors with human text.
- [ ] **9. Deploy to test.** The agent runs `make deploy-test`; then a curl
      of `/.well-known/oauth-protected-resource` returns the document, and a
      `POST /mcp` without a token returns `401`.
- [ ] **10. Verify with a real client (human).** Connect Claude Code to the
       test environment — `claude mcp add --transport http meal-planner-test
       <site>/mcp --client-id <predefined-client-id> --callback-port <port>`
       — sign in with real credentials through the hosted UI, and ask
       "list my holidays": real data comes back through the whole chain,
       including the still-unproven API authorizer accepting an access
       token. If that last link fails, task 10b is the fix; anything else
       failing, stop and ask the human before PR MCP.2.
- [ ] **10b. Authorizer contingency** (only if task 10 showed access tokens
       rejected by the API). A Go Lambda JWT authorizer
       (`backend/cmd/authorizer`) validating either Cognito token type
       against the pool's JWKS and returning the policy plus scalar context
       keys (`sub`, `name`) — API Gateway forbids objects in
       Lambda-authorizer context, so the nested `claims` map can't be
       reproduced. `CallerFromRequest` in `backend/internal/auth` learns to
       read either shape, and the authorizer is swapped in for the Cognito
       one in `openapi.yaml` and `api.tf`. The SPA is untouched; a custom
       scope on the methods was rejected because ID tokens carry none and
       the SPA would have to move to the OAuth code flow.
  - Tests first: `CallerFromRequest` tests for both context shapes; Go
    authorizer tests (valid ID token, valid access token, expired, wrong
    pool, garbage → deny; context values are scalars only); the existing
    handler tests pass unchanged; after `make deploy-test`, both a SPA
    login and an MCP client call still work in test.
- [ ] **11. Docs.** MCP.md's delivery-order section links here; markdownlint
       and cSpell pass.
- [ ] **12. PR and review.** Open the PR; Codex loop.

## PR MCP.2: Read tools

- [ ] **13. Engine inputs extracted.** `engineFacts()`/`engineCatalogue()`
       move to `src/lib/engine/inputs.ts` (pure; generated types only);
       `src/lib/stores/plan.svelte.ts` imports them.
  - Tests first: the mapping strips `members` and passes attendees, meals,
    trips and stock changes through; the store's existing tests pass
    unchanged.
- [ ] **14. Replay client.** `backend/mcp/src/api.ts`: GET/PUT helpers over
       `API_BASE_URL` with the caller's token, a timeout via
       `AbortController`, and status → error mapping (`409` keeps the
       conflict's current version).
  - Tests first (stubbed `fetch`): headers, happy paths, timeout, network
    failure message, each status mapping.
- [ ] **15. Read tools and instructions.** The registry grows `get_meals`,
       `get_trips`, `get_shopping_list`, `get_shortfalls`, `get_stock`
       (uses `stockAt`, optional `at`), `search_catalogue`; `list_holidays`
       moves onto the shared replay; each read fetches holiday + catalogue
       once, in parallel, and runs `plan()`; the `instructions` text lands.
  - Tests first, on engine `factsBuilder` fixtures: a trip's list grouped by
    shop section in order, quantities with units, same-named ingredients
    adjacent; shortfall lines naming mealtime and ingredient; stock at an
    explicit time and at "now"; meals with recipe names and attendee counts;
    trips with sections and status; catalogue matching ranks exact over
    prefix over substring, using the pickers' matcher if it's already pure
    (extract it if not); an unknown holiday yields "no such holiday", not a
    stack trace.
- [ ] **16. Alarms.** `terraform/module/mcp/alarms.tf`: daily `Invocations`
       threshold, `Throttles` above zero, SNS topic.
  - Tests first: module test asserting the metrics, thresholds and topic.
- [ ] **17. Verify in test (human).** The agent runs `make deploy-test` and
       `make seed-test`; the human asks the MCP client about the sample
       holiday — "what's on Big shop's list?", "any shortfalls?" — and the
       numbers match the app.
- [ ] **18. PR and review.** Open the PR; Codex loop.

## PR MCP.3: Write tools (stacked after phase 8)

- [ ] **19. Write plumbing.** The app's UUIDv7 generator reused (extracted to
       a pure module if it isn't), argument validation (quantities finite and
       positive, names non-empty), and error rendering that keeps `409`
       detail.
  - Tests first: generated IDs are UUIDv7; validation table for quantities
    and names.
- [ ] **20. Stock write tools.** `record_purchase`, `add_stock`,
       `consume_stock`, each one `PUT
       /holidays/{holidayId}/stock-changes/{id}` with the kinds and
       trip-source semantics DESIGN §2.2/§5.2 have by then (phase 8's
       recorded purchases exist).
  - Tests first: payload shape (generated id, `version` `0` — the create
    sentinel — kind, source, `at` in the holiday's zone); membership `403`
    and unknown holiday/ingredient errors render as tool errors; a retried
    call reuses its id and cannot double-write.
- [ ] **21. Recipe tools.** `create_recipe` / `update_recipe` via
       `PUT /catalogue/recipes/{id}`; ingredients passed by name that don't
       exist are created first via `PUT /catalogue/ingredients/{id}`;
       `update_recipe` reads, applies, and writes under its version.
  - Tests first: create with existing ingredient IDs; create that adds a new
    ingredient first; update happy path; `409` returns the retry message and
    does not auto-retry; a recipe with no servings or empty name is
    rejected before any write.
- [ ] **22. Verify in test (human).** The agent deploys; the human tells
       the MCP client to record a purchase on Big shop and to add a recipe,
       and checks both in the app — including a conflict: edit the recipe
       in the app between the client's read and write, and see the clear
       retry message.
- [ ] **23. Docs and ticks.** MCP.md updated if anything diverged; this
       plan's boxes ticked.
- [ ] **24. PR and review.** Open the PR; Codex loop.
