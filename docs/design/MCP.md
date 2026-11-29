# MCP

Expose the meal planner to AI clients — ChatGPT, Claude, anything that speaks
MCP — so that "what's on the corner-shop trip's list?" can be asked from
mid-aisle, and later answered with "ok, mark the beans as bought".

## Goal

- A user connects an MCP client to their existing meal-planner account.
- The client can ask about their holidays: shopping lists, shortfalls, the
  meal plan, projected stock.
- Later, the client can act: record trip purchases and stock changes, create
  and edit recipes, and eventually more of what a member can do.
- Cost sits near zero while idle, and a runaway client cannot run up a bill.

Non-goals: deleting holidays or catalogue items, a second auth model,
real-time anything.

## Summary

One extra Lambda — Node.js, not Go — bundles the existing planning engine and
speaks MCP directly, in **stateless JSON mode**, at `/mcp` on the app's own
domain behind the existing CloudFront. Nothing is held open: every MCP
request is one short Lambda invocation, and an idle month costs nothing.

```plain
  ChatGPT / Claude (MCP client)
    │
    │ 1. OAuth 2.0 authorization code + PKCE (browser popup)
    ▼
  Cognito user pool (the app's own pool; dynamic client registration)
    │
    │ 2. JSON-RPC over HTTPS (streamable HTTP, stateless JSON),
    │    access token as the JWT bearer token
    ▼
  CloudFront (the app's own distribution)
    /mcp* and /.well-known/* behaviours → the Lambda's function URL
    │
    │ 3. validate the JWT, run the tool
    ▼
  Lambda "mcp" (Node.js, function URL): bundles src/lib/engine,
    serves the MCP tools
    │
    │ 4. the caller's token, replayed against the app's own REST API
    ▼
  REST API /api/* (Go Lambdas: membership, versions) → DynamoDB
```

The SPA keeps `/*`, the REST API keeps `/api/*`, and every existing resource
behaves exactly as before; MCP arrives as two new CloudFront behaviours and a
Lambda that *consumes* the API rather than replacing any of it. The engine
stays where it is — this is the "run `src/lib/engine` in a Node.js Lambda"
future option that [ARCHITECTURE.md](ARCHITECTURE.md) already keeps open.

## Why this shape

- **The valuable tools are derived.** The facts in DynamoDB don't include a
  shopping list; the engine computes it. An AI client given raw CRUD tools
  would have to re-derive trip windows and scaled quantities itself, and would
  get them wrong. So the server runs the engine — unchanged, since it is pure
  TypeScript with no imports from Svelte, the DOM or the API client.
- **Stateless JSON kills the cost risk.** The MCP streamable HTTP transport
  lets a server answer every `POST` with a plain JSON response and decline the
  optional server-sent-events stream with `405`. So the Lambda is never pinned
  open babysitting a connection: no sessions, no SSE, one invocation per
  request, on-demand billing throughout. The "holds lots of runtimes open for
  a long time" failure mode belongs to designs we are explicitly not choosing.
- **Auth is Cognito, as in the app.** The MCP endpoint is just another OAuth
  client of the existing pool. Every tool call carries the user's access
  token, and every data access replays that token against the REST API, so
  the Go Lambdas stay the single enforcer of membership and versions.

### Alternatives considered

- **Bedrock AgentCore Gateway, AWS's standard MCP host.** A managed MCP control
  plane (Sydney is supported) that turns targets into tools and manages
  sessions; billed per invocation only ($0.005 per 1,000), with no idle or
  session fee, so cost is not the problem. We would still write the tool code
  (its Lambda targets are our handlers), it only validates inbound JWTs rather
  than running the OAuth flow ChatGPT needs, and it has no native custom
  domain (workaround: Lambda@Edge). Revisit if we later want Bedrock agents,
  tool federation, or semantic tool search across many servers.
- **API Gateway's MCP proxy over the existing REST API** (REST stage as an
  AgentCore Gateway target). Blocked outright: per the API Gateway developer
  guide, a stage fronted this way cannot use a Cognito user pool or Lambda
  authorizer — and our API is private behind exactly that.
- **A stateful streamable HTTP server (SSE) on Lambda.** Holds one invocation
  open per client for the life of the session. This is the runaway-cost design
  the brief warns about; rejected.
- **A container (App Runner/Fargate).** Always-on cost for a bursty, tiny
  workload; rejected.

## The MCP server

- **Location:** `backend/mcp/`, its own package (esbuild-bundled, no runtime
  `node_modules` in the zip). It imports `src/lib/engine` directly; the
  engine's existing purity rule keeps that safe, and the existing lint already
  enforces it.
- **Runtime:** newest Node runtime Lambda offers at implementation time, arm64
  to match the Go Lambdas.
- **Transport:** streamable HTTP, protocol revision `2025-06-18` (what current
  clients speak; newer revisions exist and can be adopted when clients need
  them). `POST /mcp` returns JSON; `GET /mcp` returns `405`; notifications get
  `202`. No `Mcp-Session-Id` is issued, so no server-side session state.
- **Data access:** the app's own REST API, called with the caller's token —
  `GET /api/holidays/{id}` and `GET /api/catalogue` are exactly the engine's
  inputs — then `plan(facts, catalogue, now)` in the holiday's time zone.
  Membership, validation and version conditions stay in the Go Lambdas, the
  single source of truth; the MCP Lambda's only AWS permission is a
  conditional write on its own daily quota counter (below).
- **Authorisation per call:** the Lambda validates the JWT (below) to
  identify the caller; membership and equal-rights rules are then whatever
  the REST API already enforces for that token. MCP adds no roles and no
  second permission model.
- **Errors** are MCP tool errors with human-readable text, so the client can
  relay them ("that holiday doesn't exist" rather than a bare `403`).

## Tools

Phase 1 is read-only. Names use the domain terms exactly.

| Tool                | Returns                                                              |
| ------------------- | -------------------------------------------------------------------- |
| `list_holidays`     | The caller's holidays: ID, name, dates, time zone                    |
| `get_meals`         | A holiday's meals and mealtimes, with recipe names and attendees     |
| `get_trips`         | A holiday's shopping trips: time, shop sections covered, status      |
| `get_shopping_list` | One trip's engine-derived list, grouped by shop section              |
| `get_shortfalls`    | The holiday's shortfalls, each linked to its mealtime and ingredient |
| `get_stock`         | Projected stock per ingredient, at a time (default: now)             |
| `search_catalogue`  | Recipes and ingredients by fuzzy name match, as the UI pickers do    |

All tools are stateless and take a `holidayId` (except the first and last), so
the client's workflow is: `list_holidays`, then ask about one holiday. The
server's MCP `instructions` field summarises the domain model
(holiday/meal/mealtime/trip/stock) so the model doesn't have to guess.

Phase 2 adds the first writes, each tool riding the corresponding REST API
operation so validation and version conditions are the Go Lambdas', not a
reimplementation:

- `record_purchase` — a purchase on a trip, written as a stock-change
  **create** (client-generated UUIDv7, `version` `0` — DESIGN §5.1's create
  sentinel — so `attribute_not_exists` applies), idempotent and never a `409`
- `add_stock` / `consume_stock` — manual stock changes, as above
- `create_recipe` / `update_recipe` — catalogue writes. A create is an
  idempotent `PUT`; an update is read-then-write under the version
  condition, and a `409` comes back to the model as "someone else changed
  this recipe — fetch it and retry"

Phase 3 opens the rest of the member plane — meals and mealtimes, shopping
trips, attendees, creating holidays, eventually membership — each tool again
a thin skin over one API operation. Its exact scope is the open question
below. The server still never offers **deleting a holiday**, the one
unrecoverable action, unless the human later decides otherwise.

## Authentication and authorisation

1. The MCP client fetches `GET /.well-known/oauth-protected-resource` —
   discovery lives at the **origin root** (RFC 9728), which is why the app's
   CloudFront gains a `/.well-known/*` behaviour. The Lambda serves it as a
   constant pointing at the Cognito hosted-UI domain's OAuth
   authorization-server metadata.
2. ChatGPT registers itself via **dynamic client registration** (RFC 7591),
   which Cognito added in November 2026; Claude and friends can use
   pre-created app clients. The SPA's app client is untouched; the pool gains
   the new redirect/callback URLs.
3. The user signs in through the normal Cognito hosted UI
   (authorization code + PKCE; admin-created users only, as today).
4. Every MCP request bears the access token as a JWT. The Lambda validates
   signature against the pool's JWKS, plus `iss`, `exp`, `token_use =
   access`, and — as the MCP spec requires — the intended audience: the
   server's resource identifier, `https://<site-domain>/mcp`. Clients that
   follow the discovery document send Cognito's `resource` parameter
   (RFC 8707), which sets the access token's `aud` to exactly that URL,
   independently of any client ID — so dynamic client registration doesn't
   weaken audience checking. A token whose `aud` isn't the resource is
   rejected, and the spike confirms ChatGPT really sends `resource`. The
   same token is replayed to the REST API on every data access — same
   domain, one issuer and one operator, and the API already accepts pool
   tokens without audience binding (the SPA's ID tokens), so MCP widens
   nothing. Requests without a token, or with an invalid one, get `401`
   with a `WWW-Authenticate` challenge naming the discovery document's
   URL: the
   header the MCP spec requires, and the only way a client facing `/mcp`
   finds metadata that lives at the origin root.

One wrinkle the spike must settle: the API's Cognito authorizer is declared
scope-less, which AWS documents as ID-token authorization — the SPA's mode —
while access-token authorization needs OAuth scopes on the method, and ID
tokens carry none. If the spike shows access tokens rejected, the fix is a
small Lambda JWT authorizer on the REST API that accepts either Cognito
token type, with **scalar** context keys (`sub`, `name`) — API Gateway
forbids objects in Lambda-authorizer context, so the nested `claims` map
can't be reproduced and `backend/internal/auth`'s `CallerFromRequest`
learns to read either shape — leaving the SPA untouched. Declaring a
custom scope instead would push the SPA onto the OAuth code flow — a
rewrite out of proportion to the problem.

No CORS setup is needed: MCP calls are server-to-server, and the OAuth popup
lands on Cognito's own pages.

## Cost and abuse controls

| Control              | Setting                                                                  |
| -------------------- | ------------------------------------------------------------------------ |
| Transport            | Stateless JSON; no SSE, no sessions — nothing is ever held open          |
| Lambda timeout       | 10 s (a plan of a 30-day holiday takes milliseconds)                     |
| Lambda memory        | 512 MB, tuned down once measured                                         |
| Reserved concurrency | 4 — caps simultaneous calls; excess gets `429` (a breaker, not a budget) |
| Daily quota          | ~2,000 signed-in calls/day, enforced by a counter table; `429` past it   |
| Unauthenticated      | JWT-rejected before DynamoDB or any API replay; ~$1 per million          |
| Request body cap     | 64 KB → `413`; JSON-RPC envelopes are tiny                               |
| Alarms               | Daily invocation count; reserved-concurrency saturation; budget          |

Scale for intuition: a very chatty agent making 1,000 calls a day for a month
is ~30k MCP calls; each is one Node invocation plus one or two replayed API
calls — cents in total. But reserved concurrency caps *simultaneity*, not
volume: at ~100 ms a call, four slots still admit millions of calls a day,
each carrying its replayed API charges — tens of dollars a day in the worst
case, not a timeout-scaled figure. So the server enforces its own budget:
one conditional increment per request against a per-day counter in a tiny
DynamoDB table, returning `429` past the quota. At a 2,000/day quota the
absolute ceiling is about a cent of Lambda and API traffic. Alarms watch;
the quota stops. No component bills for time rather than requests.

Unauthenticated traffic can't reach anything expensive: CloudFront and one
short Lambda invocation that fails JWT validation — no DynamoDB, no API
replay, no Cognito — and validation runs **before** the quota increment, so
a stranger can't spend the family's quota either. Rejections cost about $1
per million, so a deliberate 24/7 flood, bounded by four concurrent
invocations, lands in the tens of dollars a day at the very worst, and the
invocation alarm fires that day. Large request bodies are the one
nonlinear vector, closed by the 64 KB cap. If a flood ever materialises
for real, a WAF rate-based rule on the behaviours (~$5/month) is the
escalation, not built now.

## Infrastructure and deployment

- **Terraform:** a small `terraform/module/mcp/` beside the meal-planner
  module, instantiated per environment: the Lambda, its function URL and
  log group; two behaviours on the app's existing CloudFront
  distribution — `/mcp*` with the same no-cache, Authorization-forwarding
  policy `/api/*` uses, and `/.well-known/*` cached with a long TTL and
  invalidated on deploy (the document only changes with infrastructure);
  the Cognito hosted-UI domain — `managed_login_version = 2`, which Cognito
  requires while dynamic client registration is on — and the pool's DCR
  setting (open registration, scopes `openid`); and the extra callback
  URLs. No new domain, certificate or DNS. Terraform is run only via Make
  targets, as ever.
- **No origin access control on the function URL.** It was considered and
  rejected: Lambda-URL OAC requires `AWS_IAM`, and CloudFront's docs require
  callers to supply a SigV4 payload hash (`x-amz-content-sha256`) on every
  `POST` — which MCP clients don't send — while the no-override mode
  validates the viewer's Authorization header as a SigV4 signature, which a
  Cognito bearer token is not. The URL stays public but unguessable
  (nothing in the discovery document or any response names it); a caller
  who finds it still faces JWT validation, the body cap and the quota. Edge
  WAF is the escalation if direct-to-URL traffic ever shows up.
- **Make:** a target to esbuild and zip the MCP Lambda, folded into
  `make deploy-lambdas ENV=` so existing deploy flows carry it.
- **Tests:** the handler is TypeScript, so its unit tests (transport,
  validation, tools, API replay) run in Vitest alongside the engine's, plus a
  Playwright-free smoke script for the test environment. `make test` stays the
  gate.

## Delivery order

[PHASE_MCP.md](../plans/PHASE_MCP.md) is the plan. It is not a numbered
phase: PRs MCP.1 and MCP.2 are purely additive and can start any time; PR
MCP.3 is stacked after phase 8, whose recorded purchases its write tools use.

1. **Spike (decision gate):** stand up a hello-world MCP endpoint in the test
   environment and connect **ChatGPT** to it through Cognito OAuth + dynamic
   client registration; while there, confirm the REST API's Cognito
   authorizer accepts **access** tokens (a scope-less authorizer may take ID
   tokens only — see the wrinkle above). ChatGPT working end to end is the
   definition of done for this feature, so if it can't be made to work, stop
   and reconsider with the human before building the rest.
2. **Server:** Lambda, read tools, auth, CloudFront behaviours, cost
   controls.
3. **Writes:** stock tools and recipe create/edit.
4. **More:** the rest of the member plane, scoped with the human when
   planning phase 3.

## Risks

| Risk                                                     | Handling                                                                                                    |
| -------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------- |
| Cognito dynamic client registration is 10 days old       | Spike first; check Terraform provider support; fall back to a shim or static clients                        |
| ChatGPT's OAuth flow is finicky (community reports)      | It gates the spike, before anything else is built; escalate early rather than detour                        |
| A scope-less Cognito authorizer may reject access tokens | The spike proves it; the fix is a Lambda JWT authorizer taking either token type, SPA untouched             |
| Node Lambda in a Go repo                                 | One package, one Make target, one zip; esbuild keeps it self-contained                                      |
| A model makes a bad write                                | Writes ride the API's version conditions; reads come first; every change is visible and undoable in the app |

## Open questions

- What exactly lands in phase 3's "more" — meals and mealtimes, trips,
  attendees, holiday creation, membership — and in what order?

Decided along the way: reads first, then writes; `/mcp` on the app's own
domain, not a dedicated subdomain; ChatGPT is the client that must work
(Claude gets checked opportunistically).
