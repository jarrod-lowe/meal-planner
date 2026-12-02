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
DESIGN.md §5 (API) and §6 (Lambdas) are the reference for the endpoints
the server replays. Task 10b changed one existing component, the REST
API's authorizer, so DESIGN.md describes that change too.

This is not a numbered phase in
[IMPLEMENTATION_PLAN.md](IMPLEMENTATION_PLAN.md), and it comes after phases
8 and 9, which have merged. The PRs are purely additive and run in order,
each building on the one before; none waits on anything outside this plan.
PR MCP.3's write tools use phase 8's recorded purchases, which are in place.
Branch: `phase-mcp`.

## Decisions

- **No UI**, so the theme and phone-first rules don't apply, and there are
  no Playwright browser tests: the flows run in the MCP client, not a
  browser we control. Text the server shares with the app (meal labels,
  shopping list rows) still comes from `en.ts`. The handler is TypeScript
  tested in Vitest, and `make test` gates it as usual; the deployed
  endpoint's checks join the smoke test (below). The engine's purity rule
  is untouched: `backend/mcp` imports `src/lib/engine`; the engine imports
  nothing new.
- **Lambda behind an HTTP API**, not a function URL: in this account
  function URLs 403 every unsigned request even with `AuthType NONE`
  (spike-proven, root cause unexplained), while an HTTP API `$default`
  stage worked first try. The API's execute-api endpoint is public, the
  same posture as the app's existing REST API: nothing names it, and
  direct callers still face JWT validation, the body cap and the quota. A
  new `terraform/module/mcp/` (not the shared `terraform/module/lambda/`,
  whose Go runtime, handler and zip name are hardcoded) holds the function
  (`nodejs26.x` — the newest Node runtime Lambda offers, matching
  `.nvmrc` and `package.json`'s `engines` (Node 26) — arm64, 512 MB, 10 s,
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
  `meal-planner-<env>-mcp-quota` counter table.
- **CloudFront:** a new `mcp` origin (the HTTP API's execute-api host,
  HTTPS-only) and two ordered behaviours beside `/api/*` in `cdn.tf`:
  `/mcp*` with the `/api/*` behaviour's managed policies (`CachingDisabled`
  and `AllViewerExceptHostHeader`, so the Authorization header reaches the
  Lambda) and the same security response headers policy; `/.well-known/*`
  cached with a long TTL and invalidated on deploy, since the document only
  changes with infrastructure. Editing the meal-planner module replans the
  environment's `.stamp`, and `make deploy-test` applies it, deploys the
  Lambdas (MCP's included, once it's in `LAMBDAS`) and ends with
  `make test-smoke`, which must stay green. The stamp only watches
  `terraform/module/meal-planner/`, so task 2 adds the new module's files
  to its prerequisites.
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
- **Tools name things as the app does.** A meal's name is optional since
  phase 9 (`OptionalName`, may be `""`), so a tool never shows a meal by
  its bare `name`: it uses `mealLabel`/`mealLabelOn` (the name, else the
  recipe's, else the slot), and orders meals as the planner does (by time,
  then the engine's `compareMealtimes`). Shopping lists reuse
  `shoppingListGroups`.
- **Shared plan views move out of the components.** `meal-label.ts` and
  `shopping-list.ts` (with their tests, and `finish-summary.ts`'s import)
  move from `src/lib/components/` to a new `src/lib/plan/`, which both the
  app and the MCP server import. The name follows the repo's pure,
  non-UI directories named by domain area (`src/lib/catalogue/` holds the
  catalogue's search and usage); `plan/` holds views of the derived plan.
  Neither `format/` (value formats) nor `model/` fits: `model/` must stay
  importable by the engine, and these modules read text through `t()`.
  User-facing text stays in `src/lib/i18n/en.ts`, which esbuild bundles
  like any module.
- **The API client is split, and the replay reuses it.**
  `createApiClient`'s request logic and error mapping (the Lambdas'
  `{ error: { code, message } }` bodies, `version-conflict` with
  `current`, `already-exists`) move from `src/lib/api/client.ts` to a
  module with no Amplify import, which takes a token source, `fetch` and
  a base URL. The app's `api` wraps it with its Amplify ID-token source;
  the MCP replay client wraps it with the caller's bearer token and
  `API_BASE_URL`.
- **Trips have a finished state.** Since phase 8 a trip is `planned` until
  the shopper finishes it (`status: done`); a planned trip whose time has
  passed gets the engine's `trip-not-finished` warning. A done trip moves
  only what was recorded, and its list still shows planned against bought
  (DESIGN §3.5). Purchases can be recorded on a trip whatever its status.
  **Finishing a trip is out of scope:** there's no `finish_trip` tool; the
  shopper finishes trips in the app.
- **`list_holidays` is the first tool**, because one call through it
  exercises the OAuth flow, JWT validation, CloudFront, the replay and the
  API authorizer's access-token acceptance — everything the spike couldn't
  test against the real pool.
- **Engine inputs are extracted.** `engineFacts()`/`engineCatalogue()` move
  from `src/lib/stores/plan.svelte.ts` to a pure `src/lib/engine/inputs.ts`;
  the store and the components that import them from it today
  (`StockChangeSheet`, `TripPage`, `MealEditor`) import them from there,
  and the MCP bundle can too (esbuild can't resolve `.svelte.ts`).
  `engineCatalogue` takes `Pick<CatalogueStore, 'recipes' | 'ingredients'>`
  today; in the engine it takes the plain `{ recipes, ingredients }` shape,
  since the engine can't import stores.
- **`now`** for `plan()` is the current time in the holiday's IANA zone via
  `Intl` (Lambda's Node runtimes ship full ICU).
- **Writes ride these paths** (note the real names): stock changes are
  `PUT /holidays/{holidayId}/stock-changes/{id}` — not `/stock/` — and
  recipes `PUT /catalogue/recipes/{id}`, with new ingredients created first
  via `PUT /catalogue/ingredients/{id}`, matching the pickers' helpfulness.
  A stock change is one of two shapes (`StockChangeInput` in
  `openapi.yaml`): a manual change `{ kind: add | remove, ingredientId,
  quantity, at, note?, version }`, or a purchase `{ kind: purchase, tripId,
  ingredientId, quantity, version }`, which has no `at` or `note` — it
  takes its trip's time. IDs are client-generated UUIDv7 from the `uuid`
  package's `v7`, as the app's sheets use; creates send `version` `0` —
  DESIGN §5.1's create sentinel, which is what makes `attribute_not_exists`
  apply in `backend/internal/store`, so a repeated create gets
  `409 already-exists` instead of writing twice — and updates are
  version-conditioned. `update_recipe` is read-then-write, and a `409`
  returns "someone else changed this recipe — re-read it and retry" rather
  than retrying silently.
- **Creates are safe to retry.** Each create tool (`record_purchase`,
  `add_stock`, `consume_stock`, `create_recipe`) takes an optional `id`
  and returns the new record's ID. Without an `id` it generates one; a
  retry passes the returned ID back, and the tool reports the API's
  `409 already-exists` for that ID as success, so a retry never
  duplicates. `create_recipe` creates missing ingredients by name first, so
  a retry finds them by name and doesn't create them again.
- **The smoke test checks the MCP endpoint.** `tests/smoke/` gains
  API-only checks (Playwright's `request` fixture, no browser): the
  discovery document, and a `POST /mcp` with no token answered `401` with
  the `WWW-Authenticate` challenge. So every `make deploy-test` runs them.
  The smoke test today is skipped without `.env.smoke`; these checks need
  no credentials, so `make test-smoke` always runs them, and runs the
  signed-in spec only when `.env.smoke` exists (the signed-in spec reads
  its credentials when it loads, so the make target filters to the MCP
  spec without them).
- **The cost ceiling is enforced, not just alarmed.** Reserved concurrency
  caps simultaneous calls, not volume (~100 ms calls through four slots ≈
  millions a day, each with its replayed API charges), so the handler takes
  one conditional increment against a per-day counter in a tiny `meal-planner-<env>-mcp-quota`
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

- [x] **1. Cognito OAuth surface.** In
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
- [x] **2. MCP Lambda module.** `terraform/module/mcp/` (`main.tf`,
      `variables.tf`, `outputs.tf`): function (`nodejs26.x`, arm64, 512 MB,
      10 s, `reserved_concurrency = 4`, placeholder zip + `ignore_changes`),
      the HTTP API in front of it (`$default` stage, a `$default` route to
      a Lambda-proxy integration, the invoke permission), role with
      logs-only policy plus `dynamodb:UpdateItem` on the quota table
      (`meal-planner-<env>-mcp-quota`)
      (the conditional increment; no `ConditionCheckItem`, which a
      condition on an update doesn't need — the same least privilege
      phase 9 gave the holidays Lambda), log group (14-day retention), the
      quota table itself (on-demand, one item per UTC day), env vars
      from the meal-planner module; instantiated as `module "mcp"` in
      `lambdas.tf`, function name added to the `lambda_function_names`
      output in `outputs.tf` (beside `holidays`, `users`, `catalogue`). In
      the `Makefile`, the environments' `.stamp` rule gains the new
      module's `*.tf` files, so editing it replans test and prod.
  - Tests first: module test (`terraform/module/mcp/tests/`, which
    `make test-terraform` finds by itself) asserting runtime, arch,
    memory, timeout, reserved concurrency, the HTTP API
    route/stage/permission, env vars, the quota table and its IAM (only
    `UpdateItem`, only on that table), and the placeholder-zip lifecycle;
    the meal-planner module's `lambdas.tftest.hcl` asserts the `mcp` key
    in `lambda_function_names`.
- [x] **3. CloudFront origin and behaviours.** The `mcp` origin (the HTTP
      API's execute-api host) and the ordered behaviours in
      `terraform/module/meal-planner/cdn.tf`: `/mcp*` with the `/api/*`
      locals (no cache, Authorization forwarded), `/.well-known/*` cached
      with a long TTL and invalidated on deploy.
  - Tests first: the distribution test asserts the origin and both
    behaviours' policies and methods, and the well-known behaviour's cache
    TTL.
- [x] **4. Test and build wiring.** `backend/mcp/src/` picked up by the
      Vitest node project (`vite.config.ts` include), `tsconfig.json` and
      `eslint.config.js`; Makefile rules to esbuild
      `backend/mcp/src/index.ts` into `dist/lambdas/mcp/index.mjs` and zip it
      to `dist/archives/mcp.zip`; `mcp` added to `LAMBDAS`. The existing
      `dist/lambdas/%/bootstrap` and `dist/archives/%.zip` pattern rules
      build Go, so `mcp` needs explicit rules that take precedence over
      them; `deploy-lambda/mcp` then works unchanged.
  - Tests first: the transport tests in task 5 are written before the
    handler and only run once this wiring lands; `make build` produces the
    zip; `make validate` and `make test` stay green.
- [x] **5. Transport core.** `backend/mcp/src/{protocol,handler}.ts`: HTTP
      API payload → a `413` for bodies over 64 KB, routing, JSON-RPC parse,
      `initialize` (version negotiation, capabilities, serverInfo), `ping`,
      `tools/list`, `tools/call` dispatch, `202` for notifications, `405`
      for `GET /mcp`. Authentication failures are `401` with
      `WWW-Authenticate: Bearer resource_metadata="<site
      origin>/.well-known/oauth-protected-resource"` — the challenge the
      MCP spec requires, and the only way a client facing `/mcp` finds
      discovery that lives at the origin root. The daily-quota check (one
      conditional increment on the day's quota-table item, `429` past the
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
- [x] **6. Discovery document.** `backend/mcp/src/discovery.ts`: the constant
      protected-resource metadata — `resource` is the MCP endpoint URL
      (`MCP_RESOURCE`), which compliant clients then send as Cognito's
      `resource` parameter — pointing at the Cognito issuer.
  - Tests first: the exact document shape (`resource`, `authorization_servers`
    with the issuer); other well-known paths → `404`.
- [x] **7. JWT validation.** `backend/mcp/src/auth.ts`: `jose` with a
      module-cached remote JWKS; `iss`, `exp`, `token_use = access`, and
      `aud` equal to `MCP_RESOURCE`; the `sub` passed to the tools.
  - Tests first (locally generated keys): a valid access token passes and
    yields its `sub`; expired, wrong issuer, `token_use = id`, a wrong
    audience and a missing audience each reject with `401`, every `401`
    carrying the `WWW-Authenticate` challenge; garbage too; and rejection
    happens before any quota write.
- [x] **8. `list_holidays` and the first replay.** `backend/mcp/src/tools.ts`
      with the tool registry, and a minimal API replay
      (`GET {API_BASE_URL}/holidays`) rendering id, name and dates.
  - Tests first: fields mapped compactly; the Authorization header is sent;
    `401`/`403`/`404`/`5xx` become tool errors with human text.
- [x] **8b. MCP smoke checks.** A new `tests/smoke/mcp.test.ts`, using
      Playwright's `request` fixture against the test site (no browser,
      no credentials, one project so it runs once): `GET
      /.well-known/oauth-protected-resource` returns the document with
      the `/mcp` `resource` and the issuer, and a `POST /mcp` with no
      token returns `401` with `WWW-Authenticate` naming the
      `resource_metadata` URL. In the `Makefile`, `test-smoke` always runs
      this spec, and runs the signed-in spec too only when `.env.smoke`
      exists (its message on skipping now says only the signed-in pass
      was skipped).
  - Tests first: the spec is the test; it fails against test until task 9
    deploys the endpoint. Without `.env.smoke`, `make test-smoke` runs the
    MCP spec alone and doesn't load `smoke.test.ts`.
- [x] **9. Deploy to test.** The agent runs `make deploy-test`, which ends
      with `make test-smoke`: the app's signed-in pass must still pass, and
      task 8b's MCP checks now pass against the real endpoint.
- [x] **10. Verify with a real client (human).** Connect Claude Code to the
       test environment — `claude mcp add --transport http meal-planner-test
       <site>/mcp --client-id <predefined-client-id> --callback-port <port>`
       — sign in with real credentials through the hosted UI, and ask
       "list my holidays": real data comes back through the whole chain,
       including the still-unproven API authorizer accepting an access
       token. If that last link fails, task 10b is the fix; anything else
       failing, stop and ask the human before PR MCP.2.
- [x] **10b. Authorizer contingency** (only if task 10 showed access tokens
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
- [x] **11. Docs.** MCP.md's delivery-order section links here; markdownlint
       and cSpell pass.
- [x] **12. PR and review.** Open the PR; Codex loop.

## PR MCP.2: Read tools

- [x] **13. Engine inputs extracted.** `engineFacts()`/`engineCatalogue()`
       move to `src/lib/engine/inputs.ts` (pure; generated types only);
       `src/lib/stores/plan.svelte.ts` imports them.
  - Tests first: the mapping strips `members` and passes attendees, meals,
    trips and stock changes through (the `engineFacts` cases move from
    `plan.svelte.test.ts` to `inputs.test.ts`); the store's and the
    components' existing tests pass unchanged.
- [x] **14. API client split, and the replay client.** First,
       `createApiClient` with its request logic and error mapping moves
       from `src/lib/api/client.ts` to a module with no Amplify import
       (e.g. `src/lib/api/core.ts`; `ApiError`, `NetworkError` and the
       path/body types go with it). `client.ts` keeps the app's `api`,
       wrapping it with the Amplify ID-token source and re-exporting what
       the app imports, so no other app file changes. Then
       `backend/mcp/src/api.ts` wraps the same core with the caller's
       bearer token, `API_BASE_URL` and a timeout via `AbortController`,
       and `list_holidays` moves onto it from task 8's minimal replay.
  - Tests first: `client.test.ts`'s cases move with the code to the core's
    test and pass unchanged; a test that the core module imports nothing
    from `#lib/auth`; the app's existing tests pass unchanged. For the
    replay (stubbed `fetch`): the bearer header, happy paths, timeout,
    network failure message, each status mapping (`409`
    `version-conflict` keeps `current`; `409` `already-exists` is told
    apart).
- [x] **14b. Shared plan views moved.** `meal-label.ts` and
       `shopping-list.ts`, with their tests, move from
       `src/lib/components/` to `src/lib/plan/` (a `README.md` there says
       what it holds, as `src/lib/model/` and `src/lib/stores/` have);
       `finish-summary.ts`, `trip-rows.ts` and the components import them
       from there. Text stays in `en.ts`.
  - Tests first: the moved tests pass unchanged at their new paths; the
    components' tests pass unchanged; `make test`'s lint and typecheck
    find no stale imports.
- [x] **15. Read tools and instructions.** The registry grows `get_meals`,
       `get_trips`, `get_shopping_list`, `get_shortfalls`, `get_stock`
       (uses `stockAt`, optional `at`), `search_catalogue`; each read
       fetches holiday + catalogue once, in parallel, and runs `plan()`,
       labelling meals and grouping lists with task 14b's `src/lib/plan/`;
       the `instructions` text lands.
  - Tests first, on engine `factsBuilder` fixtures
    (`src/lib/engine/test/facts-builder.ts`): a trip's list grouped by
    shop section in order, quantities with units, same-named ingredients
    adjacent, each line with its list quantity and what's been recorded
    (an extra purchase shows as recorded with nothing listed; on a done
    trip, a line with nothing bought shows as not bought); shortfall
    lines naming the meal by its label (a nameless meal by its recipe or
    slot) and day, and the ingredient; stock at an explicit time and at
    "now"; meals with
    their labels, recipe names and attendee counts, in planner order;
    trips with sections and status (`planned` or `done`), a past planned
    trip flagged as not finished; catalogue search through
    `searchRecipes`/`searchIngredients` in `src/lib/catalogue/search.ts`
    (the pickers' Fuse.js matcher, already pure), hidden items left out
    as the pickers do; an unknown holiday yields "no such holiday", not a
    stack trace.
- [x] **16. Alarms.** `terraform/module/mcp/alarms.tf`: daily `Invocations`
       threshold, `Throttles` above zero, SNS topic.
  - Tests first: module test asserting the metrics, thresholds and topic.
- [x] **17. Verify in test (human).** The agent runs `make deploy-test` and
       `make seed-test`; the human asks the MCP client about the sample
       holiday — "what's on Big shop's list?", "any shortfalls?", "what's
       for dinner on day two?" — and the numbers and meal labels match the
       app, including its nameless meals and Big shop's recorded
       purchases.
- [x] **18. PR and review.** Open the PR; Codex loop.

## PR MCP.3: Write tools

- [x] **19. Write plumbing.** IDs from the `uuid` package's `v7`, as the
       app's sheets generate them (already a dependency; nothing to
       extract), the shared create step (an optional `id` argument, else a
       new one; `409 already-exists` for that ID reported as success; the
       ID returned either way), argument validation (quantities finite and
       positive, names non-empty, a passed `id` a UUID), and error
       rendering that keeps `409` detail.
  - Tests first: generated IDs are UUIDv7; a passed `id` is used as is;
    `already-exists` on create returns success with the ID, while
    `version-conflict` and other errors don't; validation table for
    quantities, names and IDs.
- [x] **20. Stock write tools.** `record_purchase`, `add_stock`,
       `consume_stock`, each one `PUT
       /holidays/{holidayId}/stock-changes/{id}` (DESIGN §2.2, §5.2).
       `record_purchase` takes a trip and sends a `PurchaseInput` —
       `kind: purchase`, `tripId`, no `at` or `note`, since a purchase
       happens at its trip's time — and works on a planned or done trip.
       `add_stock`/`consume_stock` send a `ManualStockChangeInput` with
       kind `add`/`remove`, an `at` and an optional note. Each takes an
       optional `id` and returns the stock change's ID. None of them
       finishes a trip; `finish_trip` is out of scope.
  - Tests first: payload shapes (generated id, `version` `0` — the create
    sentinel — and the kind; a purchase with `tripId` and no `at` or
    `note`; a manual change with `at` defaulting to now in the holiday's
    zone); the returned ID; membership `403` (`not-a-member`), a
    validation `400` and an unknown holiday render as tool errors; a retry
    passing the returned `id` sends the same ID, gets
    `409 already-exists`, and reports success without a second write.
- [x] **21. Recipe tools.** `create_recipe` / `update_recipe` via
       `PUT /catalogue/recipes/{id}`; ingredients passed by name that don't
       exist are created first via `PUT /catalogue/ingredients/{id}`;
       `create_recipe` takes an optional `id` and returns the recipe's ID;
       `update_recipe` reads, applies, and writes under its version.
  - Tests first: create with existing ingredient IDs; create that adds a new
    ingredient first; a retry with the returned `id` reports success on
    `409 already-exists` and, finding the new ingredient by name, doesn't
    create it again; update happy path; a `version-conflict` `409` returns
    the retry message and does not auto-retry; a recipe with no servings or
    empty name is rejected before any write.
- [x] **22. Verify in test (human).** The agent deploys; the human tells
       the MCP client to record a purchase on Big shop and to add a recipe,
       and checks both in the app — the purchase shows as got on Big
       shop's list — including a conflict: edit the recipe
       in the app between the client's read and write, and see the clear
       retry message.
  - Done by the agent through its own MCP connection to test: a purchase
    on Big shop showed as got; "MCP test toast" was created from existing
    ingredients by name, with none duplicated; two updates kept each
    other's changes. A live conflict can't be timed through one client,
    so the conflict message is covered by `recipes.test.ts` and
    `writes.test.ts`.
- [x] **23. Docs and ticks.** MCP.md updated if anything diverged; this
       plan's boxes ticked.
- [x] **24. PR and review.** Open the PR; Codex loop.
