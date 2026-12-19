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

Non-goals: deleting holidays or catalogue items (a recipe or ingredient
can be hidden and shown again, as the app does, but never deleted), a
second auth model, real-time anything.

## Summary

One extra Lambda — Node.js, not Go — bundles the existing planning engine and
speaks MCP directly, in **stateless JSON mode**, at `/mcp` on the app's own
domain behind the existing CloudFront. Nothing is held open: every MCP
request is one short Lambda invocation, and an idle month costs nothing.

```plain
  An MCP client (Claude Code is the proven one; ChatGPT when its UI arrives)
    │
    │ 1. OAuth 2.0 authorization code + PKCE against a pre-created client
    ▼
  Cognito user pool (the app's own pool; dynamic registration stays OFF)
    │
    │ 2. JSON-RPC over HTTPS (streamable HTTP, stateless JSON),
    │    access token as the JWT bearer token
    ▼
  CloudFront (the app's own distribution)
    /mcp* and /.well-known/* behaviours → an HTTP API
    │
    │ 3. validate the JWT, run the tool
    ▼
  Lambda "mcp" (Node.js, behind the HTTP API): bundles src/lib/engine,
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
  than serving the OAuth flow browser-based clients need, and it has no native custom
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

- **Location:** `backend/mcp/src/`, inside the root package rather than a
  package of its own: the root `package.json`, `tsconfig.json`, ESLint and
  Vitest's node project cover it. esbuild bundles `index.ts` into a single
  `index.mjs` (no runtime `node_modules` in the zip). It imports
  `src/lib/engine` directly; the engine's existing purity rule keeps that
  safe, and the existing lint already enforces it.
- **Runtime:** `nodejs26.x`, the newest Node runtime Lambda offers and the
  version `.nvmrc` and `package.json`'s `engines` pin; arm64 to match the
  Go Lambdas; handler `index.handler`.
- **Event:** the HTTP API's payload format 2.0 (`rawPath`,
  `requestContext.http.method`, lower-cased headers). The handler does its
  own routing: `/mcp` and `/.well-known/oauth-protected-resource`, anything
  else `404`.
- **Configuration:** environment variables `API_BASE_URL` (the REST API's
  `api` stage URL), `USER_POOL_ISSUER`, `MCP_RESOURCE` (the endpoint URL),
  `HOURLY_CALL_QUOTA` (default 500) and `DATA_TABLE_NAME`, all set by
  Terraform.
- **Transport:** streamable HTTP, stateless JSON. `initialize` negotiates the
  protocol version: echo the client's if it's one we support (`2025-06-18`
  through `2026-07-28`), else `2025-06-18`. `POST /mcp` returns JSON;
  `GET /mcp` returns `405`; a notification, or a JSON-RPC response from the
  client, gets `202` with an empty body. Batches are refused with `-32600`,
  and bodies over 64 KB get `413`. No `Mcp-Session-Id` is issued, so no
  server-side session state.
- **Data access:** the app's own REST API, called with the caller's token
  (sent as-is, with no `Bearer`, as the SPA sends it) through the app's own
  API client (its request and error mapping split from the SPA's Amplify
  token source; PR MCP.1's `list_holidays` uses a minimal replay in
  `replay.ts` until then) —
  `GET /api/holidays/{id}` and `GET /api/catalogue` are exactly the engine's
  inputs — then `plan(facts, catalogue, now)` in the holiday's time zone.
  Membership, validation and version conditions stay in the Go Lambdas, the
  single source of truth; the MCP Lambda's only AWS permission is a
  conditional write on its own hourly quota counter (below).
- **Authorisation per call:** the Lambda validates the JWT (below) to
  identify the caller; membership and equal-rights rules are then whatever
  the REST API already enforces for that token. MCP adds no roles and no
  second permission model.
- **Errors** are MCP tool errors with human-readable text, so the client can
  relay them ("that holiday doesn't exist" rather than a bare `403`).

## Tools

Phase 1 is read-only: the tools down to `get_recipe` below. The rest are
phase 3's, and phase 2's writes follow the table. Names use the domain
terms exactly.

| Tool                   | Returns                                                                |
| ---------------------- | ---------------------------------------------------------------------- |
| `list_holidays`        | The caller's holidays: ID, name, dates, time zone                      |
| `get_meals`            | A holiday's meals and mealtimes, labelled, with who eats at each       |
| `get_trips`            | A holiday's shopping trips: time, shop sections, planned or done       |
| `get_shopping_list`    | One trip's list by shop section: listed, recorded, not getting         |
| `get_shortfalls`       | Shortfalls by mealtime and ingredient; stale uses; goes off unused     |
| `get_stock`            | Projected stock per ingredient at a time (default: now), with batches  |
| `search_catalogue`     | Recipes and ingredients by fuzzy name; recipes by suitability or tag   |
| `get_recipe`           | One recipe: name, servings, notes, tags, and its lines with units      |
| `list_attendees`       | Attendees: ID, name, initials, diet, note, away dates; members         |
| `update_meal`          | A meal's new name, slot, recipe or time, as `get_meals` shows it       |
| `update_mealtime`      | Who's eating or cooking at one mealtime, as `get_meals` shows the meal |
| `update_trip`          | A planned trip's new name, time or sections, as `get_trips` shows it   |
| `create_meal`          | A new meal on one day or a run of days, as `get_meals` shows it        |
| `delete_meal`          | Deletes a meal and its mealtimes; answers with what it deleted         |
| `create_mealtime`      | A day added at a meal's start or end, as `get_meals` shows the meal    |
| `delete_mealtime`      | A meal's first or last day removed; answers with what it removed       |
| `create_trip`          | A new planned trip, as `get_trips` shows it                            |
| `delete_trip`          | Deletes a planned trip with no purchases; answers with what it deleted |
| `get_holiday_shopping` | Every trip's list, by time, as `get_shopping_list` shows each          |
| `get_stock_changes`    | A holiday's stock changes, purchases and not getting marks, with IDs   |
| `update_stock_change`  | A stock change's corrected quantity, time or note, as listed           |
| `delete_stock_change`  | Deletes a stock change, purchase or mark; answers with what it deleted |
| `update_attendee`      | An attendee's new name, initials, dietary needs, note or away dates    |
| `create_ingredient`    | A new ingredient in the shared catalogue: name, unit, section, keeps   |
| `where_used`           | The recipes using an ingredient, or the meals using a recipe           |

All tools are stateless and take a `holidayId` (except the first and the
catalogue ones), so the client's workflow is: `list_holidays`, then ask
about one holiday. The
server's MCP `instructions` field summarises the domain model
(holiday/meal/mealtime/trip/stock, dietary needs and suitability as notes,
not warnings, a mealtime's cooks and help yourself as only labels, and
keep times as advice only) so
the model doesn't have to guess. It also says that
recipe notes, person notes and stock change notes may use the app's small
markdown subset (`- [ ]` tick-boxes, bulleted and numbered lists, italic,
bold and inline code; DESIGN §7.1, *Notes' markdown*), and that anything
else shows as typed. The tools read and write notes as the plain strings
stored. Tick-boxes are ticked only in the app's cooking view, on the device
showing it: tools never see or change ticks.

The tools say what the app says. A meal's name is optional, so a meal is
shown by its label — its name, else its recipe's, else its slot — from the
app's own `mealLabel`/`mealLabelOn`, and meals come in the planner's order.
Those helpers, the shopping list's grouping, the stock view's rows
(`stockRows`) and the trips' order (`compareTrips`) live in `src/lib/plan/`,
which the app and the server both import, so `get_stock` and `get_trips`
match the Stock and Trips pages; their text stays in `en.ts`. At a given
time, `get_stock` flags each ingredient's next shortfall from that time on,
as the Stock page does from now. Each `get_meals` mealtime gives how many
are eating and who: each attendee's ID and name, in the holiday's attendee
order as the meal editor lists them, with `away: true` on anyone eating on a
day they're away (`isAwayOn`), as the meal editor flags them. Both use
`eaters` from `src/lib/model/meals.ts`, so a deleted attendee left on a
mealtime is in neither. Each eater with dietary needs carries
`dietaryNeeds`, and a mealtime with diet notes carries `dietNotes`: for
each eater, in attendee order, and each of their needs that the recipe marks
`unsuitable` or `adaptable`, the attendee's ID and name, the need and the
suitability. A need the recipe suits or hasn't set gives no note, and a
meal without a recipe has none. They come from DESIGN §2.3's `dietNotes`
in `src/lib/model/diet.ts`, as the meal editor lists them, and they're
notes, not warnings. A mealtime with cooks (DESIGN §2.3) carries `cooks`:
each cook's ID and name, in attendee order (`cooksOf`), with `away: true`
on one away that day, as `attendees` does; it's left out when there are
none, or only deleted ones. A cook need not be eating, so `cooks` and
`attendees` are separate lists and `eating` doesn't count cooks. A
mealtime marked help yourself carries `helpYourself: true`, left out when
false. Both are only labels.
A tool answers in compact JSON, with quantities in the app's display format
and their units ("625 g"); tool descriptions and the `instructions` text are
protocol text for the model, kept in `backend/mcp/src/`, not `en.ts`.
A trip is `planned` until the shopper finishes it, and a planned trip whose
time has passed is flagged as the engine's `trip-not-finished` warning
flags it. A shopping list line carries both what the plan lists and what's
been recorded against the trip, so a done trip shows planned against
bought, and an extra purchase shows with nothing listed. Each line has a
state: `unrecorded`, `got`, `short`, `extra`, `notBought` (nothing bought
on a done trip) or `notGetting` (marked not getting on that trip, DESIGN
§2.3, with less than listed got). Any marked line carries
`notGetting: true`, whatever its state, and still shows what was listed
and recorded. Finishing a trip and marking a line not getting are out of
scope: there's no `finish_trip` tool and no tool that sets a mark, and the
shopper does both in the app.

Phase 2 adds the first writes, each tool riding the corresponding REST API
operation so validation and version conditions are the Go Lambdas', not a
reimplementation:

- `record_purchase` — a purchase on a trip, planned or done, written as a
  stock-change **create** (client-generated UUIDv7, `version` `0` — DESIGN
  §5.1's create sentinel — so `attribute_not_exists` applies). A purchase
  is `{ kind: purchase, tripId, ingredientId, quantity }` with no time of
  its own: it happens at its trip's time. Before writing, it reads the
  holiday and the catalogue together, and refuses a `tripId` that isn't one
  of the holiday's trips (in `get_shopping_list`'s words) or an
  `ingredientId` the catalogue doesn't have, writing nothing. The API itself
  doesn't check references (DESIGN §5.2): the engine ignores orphans, and
  the app's offline queue can send a purchase before its trip, so the MCP
  tool checks them instead, since a model's made-up ID would otherwise save
  an orphan that's reported as created
- `add_stock` / `consume_stock` — manual stock changes (kind `add` or
  `remove`, with an `at` and an optional note), created as above. Before
  writing, each reads the catalogue and refuses an `ingredientId` it
  doesn't have, as `record_purchase` does, since the engine skips a change
  to an unknown ingredient. `at` defaults to now in the holiday's time
  zone, which takes a read of the holiday alongside the catalogue's
- `create_recipe` / `update_recipe` — catalogue writes. A create is a `PUT`
  that creates missing ingredients by name first; an update is
  read-then-write under the version condition, and a `409` comes back to
  the model as "someone else changed this recipe — re-read it and retry",
  with no silent retry. An update is a patch: the name, servings and notes
  it's given replace the stored ones, each ingredient it's given sets that
  line's quantity (adding the line if it's new), `removeIngredientIds`
  drops lines, and everything else stays as stored
- A recipe's ingredients are given by ID, or by name. A name matches a
  visible ingredient (ignoring case and spacing), as the pickers do, with
  an optional unit to tell same-named ones apart; a name that matches
  several is refused with their IDs. A name with a unit that matches
  nothing is created (shop section `other` unless given), and a name
  without a unit that matches nothing is refused. Every argument and
  every name is checked before the first write
- `update_ingredient` — a patch of an ingredient's name, unit or shop
  section, found by ID (`search_catalogue` finds it), read and written
  under its version like `update_recipe`, with the same "someone else
  changed it, nothing was saved, call it again" answer to a `409
  version-conflict`. Giving none of the three, nor `hidden`, is refused.
  Like the ingredients page's edit, it may change a hidden ingredient, and
  leaves it hidden or not as it was unless given `hidden` (below). A new
  unit is allowed, as the app allows it, but nothing is converted: the
  quantities that recipes, stock changes and purchases already have keep
  their numbers in the new unit, and the tool's description says so. Where
  the app warns that the new name and unit (ignoring case and surrounding
  spaces) are another ingredient's, hidden or not, and offers to save
  anyway, the tool refuses and names that ingredient's ID, since the API
  would save the duplicate. Only a new name or unit is checked, so a
  section change to one of an existing duplicate pair goes ahead. It
  answers with the ingredient's ID, name, unit, shop section label and
  whether it's hidden, and its keep time (`keepsDays`) when it has one.
  It also takes `keepsDays` (*Keep times*, below): a number sets it,
  `null` clears it, and leaving it out keeps the stored one. The API's
  `PUT` replaces the whole ingredient, so the tool sends the stored
  `keepsDays` back with any other patch

Every create is safe to retry: each create tool takes an optional `id` and
returns the new record's ID. A retry passes that ID back; the API answers
`409 already-exists` rather than writing twice. As DESIGN §5.3 says, the
tool then reads the stored record and compares it with what it sent: if it
matches, the create succeeded, with that ID; if not, the ID was reused, and
the tool error names the ID and says it already holds a different record.
A match is the fields the tool sent, quantities and servings within the
engine's `EPSILON`: a purchase's kind, trip, ingredient and quantity; a
manual change's kind, ingredient, quantity, `at` and note (an empty note
and no note alike, as the API stores them); a recipe's name, servings,
notes and lines, in any order (not whether it's hidden, since hiding it
doesn't make it another recipe); a new ingredient's name, unit and shop
section; a meal's name, slot, recipe and mealtimes by ID, each with its
time and attendees, in any order; and a trip's name, time, status and
sections, in any order. A manual change retried without `at` resolves a
new now, which may have moved on, so its match ignores `at`: the stored
time is the original call's, and the tool answers with it. A retried `create_recipe`
finds the ingredients it created by name, so it doesn't create them again.
A retry can also overlap the call it retries, both reading the catalogue
before either creates a missing ingredient, so a new ingredient's ID isn't
random: it's a UUIDv7 with the recipe ID's timestamp bits and the rest from
a SHA-256 of the recipe ID and the ingredient's normalised name and unit.
Both calls then create the same ingredient, the second's `409
already-exists` matches, and both save the same recipe, so only a
genuinely different record gets the "different record" error. A create
without `id` gets a new recipe ID, so its ingredients are new too.
`update_recipe` derives them the same way from the recipe ID and the
version it read: overlapping updates create one ingredient, the loser gets
the version conflict, and calling it again finds that ingredient by name.
When a create's outcome is unknown — the API couldn't be reached, timed out
or answered `5xx` — the tool error names the ID to retry with, and a manual
change's error also names the `at` it resolved.

A write's other errors keep what the model needs to act: a `409
version-conflict` says someone else changed the record and nothing was
saved; any other `409` says the change conflicts with what's stored, with
the API's message; a `400 validation` passes the Lambda's reason on, so the
model can fix its arguments; and a `403` or `404` on a holiday is "no such
holiday", as the reads say.

`get_recipe` reads one recipe for `update_recipe` to patch: its name,
servings, notes and lines, each with the ingredient's ID, name, quantity,
unit and shop section. As in the recipe editor, a hidden recipe or
ingredient still shows, flagged `hidden`. `update_recipe` answers with the
recipe as saved, in the same shape.

`get_recipe`, `create_recipe` and `update_recipe` also carry the recipe's
suitability for each dietary need (`suits`, `adaptable` or `unsuitable`; a
need left out is not set). The tools check it before any write: an unknown
need or suitability is refused, naming the ones allowed. `update_recipe`
patches it like the other fields: the needs it's given replace the stored
ones, `null` makes a need not set again, and the rest stay as stored (the
API requires the whole `suitability` on every recipe `PUT`, so it always
sends the merged one). An empty `suitability` alone is nothing to change.
A retried `create_recipe` compares the stored suitability too.

They carry the recipe's `tags` as well: free text such as "BBQ" or "Quick",
in the order saved (DESIGN §2.2). `create_recipe` and `update_recipe` take
an optional `tags`, a list that replaces the recipe's tags as a whole, as
`notes` does; `create_recipe` without one saves `[]`, and `update_recipe`
without one sends the stored tags back, while `tags` alone is a change.
Before any write, the tools clean the list with the app's `cleanTags`
(DESIGN §7.1) against the tags in use on every recipe, hidden ones
included: each is trimmed, blanks and repeats ignoring case are dropped,
and a tag matching one in use ignoring case takes its spelling. More than
10 tags, one over 30 characters, or a non-list is refused. A retried
`create_recipe` compares the stored tags too.

Phase 3 opens the rest of the member plane, each tool again a thin skin
over an API operation the app already uses, with no REST changes. Its
scope, order and decisions are [MCP_TOOLS.md](../plans/MCP_TOOLS.md). The
server still never offers **deleting a holiday**, the one unrecoverable
action, unless the human later decides otherwise. Its first tools are the
edits planning a real holiday found missing:

- `list_attendees` — a holiday's ID, name and dates; its attendees in the
  holiday's order, each with their ID, name, dietary needs, away dates
  (the ranges, `from` and `to` inclusive, they aren't there), custom
  `initials`, left out when the app shows automatic ones (DESIGN §2.3), and
  person `note`, left out when they have none (DESIGN §2.3); and its
  members by name, from `GET /users`, separately, since members and
  attendees aren't linked (PROJECT_BRIEF "Attendee"). A member with no user
  record is named as the People page names them. It's where
  `update_mealtime` finds attendee IDs, since `get_meals` names only the
  attendees already eating
- `update_meal` — a patch of a meal's `name` (trimmed; `null` or `""`
  clears it, so the meal goes by its label), `slot`, `recipeId` (`null`
  removes the recipe) and `time` (`HH:mm`)
- `update_mealtime` — who's eating at one mealtime, as `attendeeIds` to set
  (`[]` is no one, the app's *No one*) or `addAttendeeIds` and
  `removeAttendeeIds` to change it, not both; and `at`, for a meal with one
  mealtime only. `cookIds` sets who's cooking (`[]` is no one) and
  `helpYourself` sets or clears help yourself; each is independent of the
  other and of who's eating, and stays as stored when not passed, so either
  alone is a change. `cookIds` must be the holiday's attendees, checked
  before any write as eaters are; a cook ID given twice is refused ("give
  each cook once"), while repeated eater IDs are merged. The meal's other
  mealtimes are sent as they are
- `update_trip` — a patch of a planned trip's `name`, `at` and `sections`
  (at least one). It stays planned, and answers with the trip as
  `get_trips` shows it, from the plan run again with the trip as saved, so
  its item count is the new list's

A meal's mealtimes keep the meal editor's shape: a meal over several days
has one mealtime a day, every day from the first to the last, all at the
same time, and saving any edit in the app rewrites a meal to that shape.
So the tools only make meals the app keeps as they are: `update_meal`'s
`time` moves every mealtime to that time on its own day, as the editor's
one time field does, and `update_mealtime` refuses `at` on a meal with
more than one mealtime, pointing at `update_meal`. Mealtimes are embedded
in their meal (DESIGN §2.2), so `update_mealtime`, like `update_meal`, is
a read of the holiday and a `PUT` of the whole meal, sent as the meal
editor sends it (`mealFields`: attendees and cooks in the holiday's order,
no repeats). Both answer with the meal as `get_meals` shows it, from the
same renderer. Every tool that rewrites a meal's mealtimes (`update_meal`,
`update_mealtime`, `create_mealtime`, `delete_mealtime`) carries the other
mealtimes' `cookIds` and `helpYourself` through, and `create_meal` makes
mealtimes with no cooks and not help yourself.

The edits work as `update_ingredient` does: read the holiday (and the
catalogue), check every argument and reference, merge the patch into what's
stored, and `PUT` under the version read; what isn't passed stays as
stored, and an edit with nothing to change is refused. The API doesn't
check references (DESIGN §5.2), so the tools do before writing, naming the
read that lists the right IDs: the meal, mealtime or trip must be the
holiday's, and attendees must be its attendees (`list_attendees`). A new
recipe must be in the catalogue and not hidden, as the pickers offer them,
though a meal keeps the hidden recipe it has. A trip's sections go in the
shop's order, as the trip sheet saves them (`tripFields`). A done trip is
refused: the shopper edits it in the app, and moving it would move when its
purchases happened (DESIGN §2.3). A `409 version-conflict` is the usual
"someone else changed it, nothing was saved: call it again", with no
silent retry.

Then come the creates and deletes, and one read that saves a call per trip:

- `create_meal` — the meal editor's fields: `slot`, an optional `name` and
  `recipeId`, a `date`, an optional `to` for one mealtime a day from `date`
  to `to` (at most 100 days, the editor's limit), and an optional `time`
  (`HH:mm`, default the slot's, `SLOT_DEFAULT_TIMES`) for every mealtime.
  Who's eating is `attendeeIds`, or everyone, less who's away each day
  (`leaveOutAway`). Its mealtime IDs are derived from the meal's, so a
  retry sends the same meal. It answers with the meal as `get_meals` shows
  it
- `create_mealtime` — a day added to a meal, on the day before its first or
  after its last, at the meal's time. Who's eating is `attendeeIds`, or as
  the editor fills a new day (`regenerate`: the nearest day's eaters, less
  who's away). Optional `cookIds` (default no one, checked as
  `update_mealtime` checks them) and `helpYourself` (default `false`) set
  the new day's cooks and help yourself; unlike the editor's new day, it
  doesn't copy help yourself from a neighbour. A date the meal already has,
  or one not next to it, is refused, pointing at `update_mealtime` or
  `create_meal`. It answers with the meal as `get_meals` shows it
- `delete_mealtime` — a meal's first or last mealtime removed. A day in the
  middle is refused, saying to make it two meals; a meal's only mealtime is
  refused, pointing at `delete_meal`. It answers with the removed
  mealtime's time and attendees, and the meal as `get_meals` shows it
- `delete_meal` — a meal and all its mealtimes. It answers with the deleted
  meal's label, name, slot, recipe and each mealtime's time and attendees,
  enough to make it again with `create_meal`
- `create_trip` — a planned trip: `name`, `at` and optional `sections`
  (default: all), saved as the trip sheet saves it (`tripFields`). It
  answers with the trip as `get_trips` shows it, from the plan run again
  with the new trip, so its item count is its new list's
- `delete_trip` — a planned trip with no purchases recorded on it. A done
  trip is refused, as `update_trip` refuses it, and so is a trip with
  purchases, which would stop counting: the shopper deletes either in the
  app. It answers with the deleted trip's name, time and sections, enough
  to make it again with `create_trip`. Its list moves to the other trips,
  as the plan decides
- `get_holiday_shopping` — every trip by time (`compareTrips`), each as
  `get_trips` shows it with its list as `get_shopping_list` shows it, from
  one read of the holiday and catalogue. A trip with nothing on its list
  has no sections

The meal tools keep the editor's shape, as the edits do. A mealtime is part
of its meal, so `create_mealtime` and `delete_mealtime` are a `PUT` of the
whole meal under the version read, and answer a `409 version-conflict` as
the edits do. `create_meal` and `create_trip` are creates with `version`
`0`. Every create takes an optional `id` and is safe to retry, as
above; a retried `create_mealtime` finds its mealtime on the meal by that
ID, with the same time, attendees, cooks and help yourself, and refuses one
that differs. The deletes
send a `DELETE` only after the read that finds the record, so nothing is
sent for an unknown meal or a refused trip. The API's delete has no version
and holiday items are deleted for good, so each delete is marked
`destructiveHint` and its description says it can't be undone.

Then come the corrections: stock changes recorded by mistake, and the
attendee edits the People page makes:

- `get_stock_changes` — a holiday's manual stock changes, purchases and
  `notGetting` marks, by the time they count (a purchase or mark at its
  trip's), manual changes before purchases at the same time, as the engine
  orders them. Each has its ID, kind, ingredient (ID and name), quantity
  and unit; a manual change its `at` and note, if it has one; a purchase
  its trip's ID, name and time. A mark is its own kind, with its trip and
  no quantity. A purchase or mark whose trip was deleted has `trip` and
  `at` `null`, and doesn't count. Optional `ingredientId` and `tripId`
  filters narrow it to one ingredient's changes or one trip's purchases
  and marks. It's where the next two tools find stock change IDs
- `update_stock_change` — a patch of a stock change's `quantity`, and for a
  manual change its `at` and `note` (`""` clears it). Its kind, ingredient
  and a purchase's trip can't change: delete it and record it again. A
  purchase counts at its trip's time and has no note, so `at` or `note` on
  one is refused, pointing at `update_trip`. It's a `PUT` under the version
  read, and answers with the change as `get_stock_changes` shows it. A
  mark has nothing to correct: delete it instead
- `delete_stock_change` — a manual change, a purchase or a mark, on a done
  trip or a planned one. It answers with the deleted change as
  `get_stock_changes` shows it, enough to make a manual change or purchase
  again with `add_stock`, `consume_stock` or `record_purchase`; a mark is
  made again in the app. Two marks for the same trip and ingredient mean
  one, so undoing a mark deletes each of them
- `update_attendee` — a patch of an attendee's `name`, `initials`,
  `dietaryNeeds` (replacing theirs; `[]` for none), `note` and away dates.
  `note` is a string, trimmed, at most 500 characters (counted as the API
  counts them, in characters), line breaks kept: `""` clears it, leaving it
  out keeps theirs, and `note` alone is a change. A note that isn't a
  string, or is too long, is refused before writing. Like dietary needs,
  it's only a note: it never changes servings, shopping lists or
  shortfalls.
  `initials` is a string, trimmed; `null` or `""` clears it, back to
  automatic initials, and leaving it out keeps theirs. Invalid initials are
  refused with the API's validation message, and nothing is saved. For away
  dates, give `awayDates` to replace them all, or `addAwayDates` and
  `removeAwayDates` to change some, not both, merged as the People page
  merges them (`addAwayDates` / `removeAwayDates` from
  `src/lib/model/away.ts`). A range to remove must be one they have, as
  `list_attendees` shows it, and at most 50 ranges are kept. An unknown
  need, a range with `to` before `from`, an unknown attendee or an empty
  patch is refused before writing. It's a `PUT` under the version read, and
  answers with the attendee as `list_attendees` shows them. Existing
  mealtimes are unchanged, as in the app: an answer that changed away dates
  says so, since `get_meals` flags anyone eating on a day they're away and
  `update_mealtime` changes who's eating

Each checks its ID against the holiday it reads first, naming the read
that lists the right IDs, so nothing is sent for an unknown stock change
or attendee. The updates answer a `409 version-conflict` as the other
edits do, and `delete_stock_change`, like the other deletes, is marked
`destructiveHint` and says it can't be undone.

Last come the catalogue tidy-ups and a lighter read of the meals:

- `create_ingredient` — an ingredient on its own, as the ingredients page
  adds one: `name`, `unit` and `shopSection`, all required, and an
  optional `keepsDays` (*Keep times*, below). A name and unit
  another ingredient already has (ignoring case and surrounding spaces),
  hidden or not, is refused, naming that ingredient's ID, as
  `update_ingredient` refuses one. It's a create with `version` `0` and an
  optional `id`, safe to retry as above, and answers with the ingredient as
  `update_ingredient` does
- `hidden` on `update_recipe` and `update_ingredient` — `true` hides the
  item, as the app's Hide does, and `false` shows it again; alone, it's a
  change. A catalogue item is never deleted, only hidden (DESIGN §5.1), so
  hiding is how one is retired: it leaves `search_catalogue` and the
  pickers, and stays wherever it's already used. `get_recipe`, `where_used`
  and the ingredient answers flag it `hidden`, and a meal with a hidden
  recipe has `recipeHidden: true`. `search_catalogue` leaves hidden items
  out unless given `includeHidden: true` (default `false`), which adds them
  flagged `hidden: true` (visible ones are unchanged), so a client can find
  a hidden item's ID to show it again
- `where_used` — what uses a catalogue item, given an `ingredientId` or a
  `recipeId`, not both. For an ingredient: the catalogue's recipes using it,
  by name, each with its ID, servings, quantity of it for those servings,
  unit and whether it's hidden. For a recipe: each of the caller's holidays
  with meals using it, by start date, each meal with its ID, label, slot and
  dates, found as the recipe editor's "Used in" list finds them
  (`recipeUsage`). A holiday the API refuses (`403` or `404`) is left out.
  It reads `GET /catalogue`, and for a recipe `GET /holidays` and each
  holiday, so it's read-only. It's the check before hiding an item or
  changing an ingredient's unit
- `get_meals` filters — optional `from` and `to` (`YYYY-MM-DD`, inclusive)
  keep only the mealtimes on those days, leaving out a meal with none left,
  and `slot` keeps that slot's meals. `compact: true` leaves out each
  mealtime's `attendees`, keeping `eating`, `dietNotes` and `helpYourself`,
  keeps `cooks` as names only, and adds `away`: the names of anyone eating
  on a day they're away. A `to` before `from`, a
  malformed date or an unknown slot is refused before anything is read.
  Without them, `get_meals` answers as before
- `search_catalogue` by suitability — `query` is optional; leaving it out
  is the same as `""`, listing everything by name. An optional
  `suitability`, such as `{ "vegetarian": ["suits", "adaptable"] }`, keeps
  the recipes whose suitability for each dietary need named is one of those
  listed, from `suits`, `adaptable`, `unsuitable` and `notSet` (the need left
  out of the recipe's `suitability`); a recipe must match every need named,
  and a need not named doesn't filter. An unknown need or value, an empty
  list or a non-object is refused, naming the allowed values. It's the
  recipes list's filter, through the same `searchRecipes` (DESIGN §7.1), so
  the query ranks or sorts first, then the filter, then `limit`. Given a
  filter, the answer has recipes only, with no `ingredients` key. Recipe
  results carry their `suitability`, as `get_recipe` shows it. `limit`
  keeps its default (10) and maximum (50); when more recipes match than
  the limit, the answer has `moreRecipes: true`, and otherwise leaves it out
- `search_catalogue` by tag — the query matches recipes' tags as well as
  their names, a tag match ranking below an equally good name match. An
  optional `tags`, a list such as `["Breakfast", "Quick"]`, keeps the
  recipes with every tag listed, compared exactly but ignoring case; it
  combines with `suitability`, and as with it the answer then has recipes
  only. A non-list or a non-string tag is refused. Recipe results carry
  their `tags`, and every answer has `recipeTags`: the tags in use, sorted,
  without repeats ignoring case, from the recipes not hidden (and hidden
  ones too with `includeHidden`), as the recipes list's tag chips show them

### Keep times

An ingredient's keep time, `keepsDays` (DESIGN §2.2, §3.8), is how many
days it keeps after it's bought: a whole number from 0 to 365, absent when
it keeps (docs/plans/INGREDIENT_LIFETIMES.md). The tools read and write
it, and show what the engine's freshness advice says, in the domain's
words: stock added on a date is *good through* that date plus its keep
time and *off from* the day after, each addition is a *batch*, and stock
is used oldest first. Freshness is advice only and never changes shopping
lists, stock or shortfalls, and the tool descriptions and the
`instructions` text say so.

- `create_ingredient` takes an optional `keepsDays`; `update_ingredient`
  takes one too, where `null` clears it and leaving it out keeps the
  stored one. A fraction, a number outside 0 to 365 or a non-number is
  refused before anything is read (as is `null` on a create), saying
  "keepsDays must be a whole number of days from 0 to 365". A create's
  retry compares `keepsDays` as well, so an ID holding the same ingredient
  with another keep time is a different record. Both answer with
  `keepsDays` in the ingredient when it has one
- `search_catalogue`'s ingredients and `get_recipe`'s lines carry
  `keepsDays` after the shop section when the ingredient has one, and
  leave it out otherwise
- `get_stock` keeps its fields, and an ingredient with batches left at the
  time asked for (default: now) adds `batches`, oldest first: each one's
  `added` time, the `quantity` left then, its `goodThrough` date, and
  `mayBeOff`, true when its off-from date is on or before that time's
  date. It's `remainingAt` from `src/lib/plan/freshness.ts`, as the Stock
  page splits a row by when it may go off, so a batch used up by then, or
  added later, is left out. An ingredient without a keep time has no
  `batches`
- `get_shortfalls` keeps `shortfalls` as it was and adds two sibling
  lists. `staleUses` is the engine's stale uses (`plan.staleUses`) still to
  come: each upcoming mealtime taking stock from a batch on or after its
  off-from date, with the meal's label, `mealId`, `mealtimeId`, `at`, the
  ingredient, the `quantity` that may be off, `offFrom`, and `text`, the
  cooking view's days-left wording ("May have gone off 1 day ago") on the
  mealtime's date. Past ones are left out, as the alerts badge leaves them
  out. `goesOffUnused` is the engine's `plan.goesOff` from today on: each
  batch with stock still left at the end of its good through date, within
  the holiday's dates, with the ingredient, the `quantity`, when it was
  `added`, and `goodThrough`. Both are empty when nothing applies

A meal's recipe is shown by name, so the meal view (`views.ts`, used by
`get_meals` and the meal writes) adds `recipeHidden: true` when that recipe
is hidden, and nothing otherwise.

## Authentication and authorisation

1. The MCP client fetches `GET /.well-known/oauth-protected-resource` —
   discovery lives at the **origin root** (RFC 9728), which is why the app's
   CloudFront gains a `/.well-known/*` behaviour. The Lambda serves it as a
   constant whose `authorization_servers` is the pool's issuer; Cognito
   serves no RFC 8414 metadata of its own, and the spike showed clients
   (Claude Code) follow that to the issuer's OIDC
   `/.well-known/openid-configuration` happily. Its `scopes_supported` is
   just `openid`, the only scope the MCP app client allows: without it,
   Claude on the web requested every scope the OIDC configuration lists,
   and Cognito refused before showing its sign-in page.
2. Clients authenticate against **pre-created app clients** — no dynamic
   client registration. There is one, shared by every MCP client; each
   environment's Terraform output `mcp_client_id` gives its ID. Claude Code
   connects with `claude mcp add --transport http <site>/mcp --client-id
   <mcp_client_id> --callback-port 33418`. **Dynamic registration stays
   off**: a security review found open DCR creates a phishing-to-token
   path (anyone registers a client with a redirect URI they control; one
   victim click mints tokens), and containing it needs registration
   auditing we'd rather not run. If a consumer client ever demands DCR
   (claude.ai's web connector, ChatGPT's UI), turning it on with that
   containment is the documented fallback. The SPA's `web` client is untouched.
3. The user signs in through the Cognito hosted UI (managed login, on a
   Cognito prefix domain named after the environment's resource prefix)
   with authorization code + PKCE; admin-created users only, as today.
4. Every MCP request bears the access token as a JWT. The Lambda validates
   signature against the pool's JWKS, plus `iss`, `exp`, `token_use =
   access`, and — as the MCP spec requires — the intended audience: the
   server's resource identifier, `https://<site-domain>/mcp`. Spec-following
   clients send Cognito's `resource` parameter (RFC 8707), which sets the
   access token's `aud` to exactly that URL; the spike confirmed Claude Code
   sends it and the returned token carried the right `aud`. A token whose
   `aud` isn't the resource is rejected (a client that doesn't send
   `resource` gets no `aud` at all, and is rejected too — every client we
   configure is told to send it). The same token is replayed to the REST API
   on every data access — same domain, one issuer and one operator. The
   API's Lambda authorizer (below) accepts an access token only from the MCP
   client and only for this audience, so MCP widens nothing. Requests
   without a token, or with an invalid one, get `401` with a
   `WWW-Authenticate` challenge naming the discovery document's URL: the
   header the MCP spec requires, and the only way a client facing `/mcp`
   finds metadata that lives at the origin root.

The REST API's authorizer had to change for this. Its original Cognito
user-pool authorizer was declared scope-less, which AWS documents as ID-token
authorization — the SPA's mode — while access-token authorization needs
OAuth scopes on the method, and ID tokens carry none. The first real
`list_holidays` call (task 10) confirmed it: the replay's access token got
`401`. The fix ([PHASE_MCP.md](../plans/PHASE_MCP.md) task 10b) is a Go
Lambda TOKEN authorizer, `backend/cmd/authorizer`, which verifies either
Cognito token type against the pool's JWKS (RS256, `iss`, `exp`):

- an **ID token** (`token_use = id`) whose `aud` is the SPA's `web`
  client;
- an **access token** (`token_use = access`) whose `client_id` is the MCP
  client and whose `aud` includes the MCP resource,
  `https://<site-domain>/mcp`.

Everything else, the `web` client's access tokens included, gets `401`. The
result is cached per `Authorization` header for 5 minutes, with a policy
covering the whole stage. API Gateway forbids objects in Lambda-authorizer
context, so it passes **scalar** keys (`sub`, `name`, `email`, `tokenUse`,
`clientId`), and `backend/internal/auth`'s `CallerFromRequest` reads either
these or the old nested `claims` map. An access token has no `name` or
`email`, so an MCP caller's name falls back to the sub. The SPA is
untouched. Declaring a custom scope instead would have pushed the SPA onto
the OAuth code flow — a rewrite out of proportion to the problem. See
DESIGN.md §5, "Authorizer".

### The Cognito checklist (each item spike-proven, 2026-11-29)

The pool needs all of this, or the OAuth flow fails in ways that don't name
the real cause:

- a **schema attribute** (`email`) at pool creation — an empty schema makes
  the login page fail with "Invalid request";
- `SupportedIdentityProviders: ["COGNITO"]` on each OAuth client — the
  API default (none) fails the same way;
- **managed-login branding per client** (`UseCognitoProvidedValues`) —
  without it the hosted UI shows "Login pages unavailable";
- a **resource server whose identifier is the MCP endpoint URL** — with
  `resource` in play and no matching resource server, the token exchange
  fails with an opaque `invalid_grant`;
- loopback redirect URIs **with an explicit port**
  (`http://localhost:<port>/callback`) — the portless form is accepted by
  the authorize endpoint but rejected by the login page. The client allows
  port 33418 (so `--callback-port 33418`), ChatGPT's redirect,
  `https://chatgpt.com/connector_platform_oauth_redirect`, and Claude's web
  connector redirect, `https://claude.ai/api/mcp/auth_callback`. In
  Claude's connector settings, choose the OAuth client ID option with the
  `mcp_client_id` output and no secret;
- complete configs on every update — **Cognito's update APIs reset every
  omitted field** (an update sending only callbacks silently wipes the
  client's OAuth grants).

No CORS setup is needed: MCP calls are server-to-server, and the OAuth popup
lands on Cognito's own pages.

## Cost and abuse controls

| Control              | Setting                                                                  |
| -------------------- | ------------------------------------------------------------------------ |
| Transport            | Stateless JSON; no SSE, no sessions — nothing is ever held open          |
| Lambda timeout       | 10 s (a plan of a 30-day holiday takes milliseconds)                     |
| Lambda memory        | 512 MB, tuned down once measured                                         |
| Reserved concurrency | 4 — caps simultaneous calls; excess gets `429` (a breaker, not a budget) |
| Hourly quota         | 500 signed-in calls/hour, counted in the data table; `429` past it       |
| Unauthenticated      | JWT-rejected before DynamoDB or any API replay; ~$1 per million          |
| Request body cap     | 64 KB → `413`; JSON-RPC envelopes are tiny                               |
| Alarms               | An hour of invocations above the quota; any throttle; one SNS topic      |

The throttle alarm stands for reserved-concurrency saturation. The alarms'
SNS topic has no subscriber yet, by choice, so for now they show only in the
CloudWatch console; notifications come later. The topic is unencrypted (an
accepted Trivy exception), since CloudWatch can't publish under the
AWS-managed SNS key. No budget alarm is built yet.

Scale for intuition: a very chatty agent making 1,000 calls a day for a month
is ~30k MCP calls; each is one Node invocation plus one or two replayed API
calls — cents in total. But reserved concurrency caps *simultaneity*, not
volume: at ~100 ms a call, four slots still admit millions of calls a day,
each carrying its replayed API charges — tens of dollars a day in the worst
case, not a timeout-scaled figure. So the server enforces its own budget:
one global counter per UTC hour, incremented conditionally by each request,
returning `429` past the quota. The counter is an item in the app's data
table (single-table design; [DESIGN.md](DESIGN.md) §4): `PK = MCP_QUOTA`,
`SK = HOUR#<YYYY-MM-DDTHH>` for the UTC hour, `type = mcpQuota`, with the
count in `calls`. The Lambda reads the table's name from `DATA_TABLE_NAME`
and the limit from `HOURLY_CALL_QUOTA` (default 500), and a single
`UpdateItem` adds one to `calls` on condition that they are under the limit.
The same update sets `expiresAt`, if it isn't set yet, to the end of the hour
plus two days in epoch seconds; the table's TTL on `expiresAt` deletes old
counters, and no other item carries it. Beside writing its own logs, that
`UpdateItem` is the only permission the role grants: on the data table, with
a `dynamodb:LeadingKeys` condition limiting it to the `MCP_QUOTA` partition,
so it can't touch holidays or the catalogue. Every signed-in `POST /mcp`
takes one, notifications included. Past the limit the answer is `429` with a
JSON-RPC error (code `-32000`) saying the limit resets at the top of the next
UTC hour, and a `Retry-After` header giving the seconds until then. At 500
calls an hour, the ceiling is 12,000 calls a day: a few cents of Lambda and
API traffic. Alarms watch; the quota stops. No component bills for time
rather than requests.

Unauthenticated traffic can't reach anything expensive: CloudFront and one
short Lambda invocation that fails JWT validation — no DynamoDB, no API
replay, no Cognito — and validation runs **before** the quota increment, so
a stranger can't spend the family's quota either. Rejections cost about $1
per million, so a deliberate 24/7 flood, bounded by four concurrent
invocations, lands in the tens of dollars a day at the very worst, and the
invocation alarm fires within the hour. Large request bodies are the one
nonlinear vector, closed by the 64 KB cap. If a flood ever materialises
for real, a WAF rate-based rule on the behaviours (~$5/month) is the
escalation, not built now.

## Infrastructure and deployment

- **Terraform:** a small `terraform/module/mcp/` beside the meal-planner
  module, instantiated from that module's `lambdas.tf` (so each environment
  gets one, and `cdn.tf` can reach its host): the Lambda, an **API Gateway
  HTTP API** in front of it (a `$default` route to a Lambda-proxy
  integration with payload format 2.0, on an auto-deployed `$default` stage,
  which has no path prefix, so `/mcp` reaches the function as `/mcp`), its
  log group (JSON logs, 14-day retention) and alarms; the
  function joins the `lambda_function_names` output, so
  `deploy-lambda/mcp` finds it. The meal-planner module sets the function's
  environment from its own REST API stage, user pool and site URL.
- **CloudFront:** an `mcp` origin (the HTTP API's execute-api host,
  HTTPS-only) and two behaviours on the app's existing distribution:
  - `/mcp*` (no slash, so `/mcp` itself matches), with the same
    `CachingDisabled` and `AllViewerExceptHostHeader` policies `/api/*`
    uses, all methods allowed;
  - `/.well-known/*`, `GET` and `HEAD` only, with its own cache policy: a
    one-year default and maximum TTL (minimum 0, so the origin could ask
    for less), keyed on the path alone — no headers, cookies or query
    strings. The document only changes with infrastructure, and
    `make push-ui`'s `/*` invalidation clears it on every deploy.

  Both use the site's security response headers.
- **Cognito**, from the checklist above: the hosted-UI domain
  (`managed_login_version = 2`), the client's managed-login branding, the
  resource server, and the pre-created `meal-planner-<env>-mcp` client
  (public, code + PKCE, scope `openid`, one-hour access and ID tokens,
  30-day refresh). Its ID is the environment output `mcp_client_id`. No new
  domain, certificate or DNS. Terraform is run only via Make targets, as
  ever.
- **Why an HTTP API, not a function URL:** in this account, function URLs
  return `Forbidden` for every unsigned request even with `AuthType NONE`
  (recreated the config, same result; root cause unexplained). The HTTP API
  is the spike-proven path. Like the app's existing REST API, its
  execute-api endpoint is technically public and directly reachable —
  nothing in the discovery document or any response names it, and a caller
  who finds it still faces JWT validation, the body cap and the quota. A
  flood aimed at the execute-api URL bypasses CloudFront, and HTTP APIs
  cannot carry a WAF — but the bounded-cost analysis is unchanged: reserved
  concurrency caps the function, rejections cost a couple of dollars per
  million, and the invocation alarm still fires. This is exactly the
  posture of the app's existing REST API, whose execute-api endpoint is
  equally public. The escalation, if direct-origin floods ever actually
  happen, is the same fix for both APIs: a REST API stage with the default
  endpoint disabled (CloudFront-only) behind a WAF web ACL. An edge WAF on
  the distribution remains the mitigation for floods arriving through
  CloudFront.
- **Make:** `mcp` joins `LAMBDAS`, with explicit rules (which take
  precedence over the Go pattern rules) that esbuild
  `backend/mcp/src/index.ts` into `dist/lambdas/mcp/index.mjs` and zip it
  reproducibly to `dist/archives/mcp.zip`. So `make build-lambdas`,
  `deploy-lambda/mcp` and `make deploy-lambdas ENV=` carry it unchanged.
  The environments' plan and init stamps also watch
  `terraform/module/mcp/*.tf`.
- **GitHub Actions:** the prod deploy workflow sets up pnpm and Node
  **before** deploying the Lambdas, since building the MCP zip needs
  esbuild.
- **Tests:** the handler is TypeScript, so its unit tests (transport,
  validation, tools, API replay) run in Vitest alongside the engine's, and
  `terraform/module/mcp/tests/` joins `make test-terraform`.
  `make deploy-test` ends with the smoke test (`make test-smoke`), which
  gains API-only MCP checks in `tests/smoke/mcp.test.ts`: the discovery
  document (its `resource` and the Cognito issuer, whose OIDC configuration
  must exist), and a `401` with the `WWW-Authenticate` challenge for a
  request without a token. They run as the smoke config's browser-free `mcp`
  project and need no credentials, so `make test-smoke` runs them on every
  deploy, even without `.env.smoke`, and runs the signed-in pass only when
  that file exists. `make test` stays the gate.

## Delivery order

[PHASE_MCP.md](../plans/PHASE_MCP.md) is the plan. It is not a numbered
phase, and it follows phases 8 and 9, which have merged: its three PRs are
purely additive and run in order, and none waits on anything outside the
plan. PR MCP.3's write tools use phase 8's recorded purchases, which are in
place.

The spike (2026-11-29, a throwaway pool + Lambda + HTTP API in the same
account, since destroyed) already settled the gate: OAuth end to end
against real Cognito, with a **predefined client and no DCR**, using
Claude Code. `resource` was sent, `aud` came back as the MCP URL, and the
Cognito checklist above was earned the hard way. What the spike did *not*
test is the app's own API side: the first `list_holidays` call against the
real endpoint showed its Cognito authorizer refusing access tokens, and the
Lambda authorizer above replaced it.

1. **Server:** HTTP API, Lambda, read tools, auth, CloudFront behaviours,
   cost controls; verified in test with Claude Code against the real pool.
2. **Writes:** stock tools and recipe create/edit.
3. **More:** the rest of the member plane, planned in
   [MCP_TOOLS.md](../plans/MCP_TOOLS.md); ChatGPT joins whenever its apps
   UI reaches the family's accounts (OpenAI documents predefined clients,
   so it should need no design change).

## Risks

| Risk                                                             | Handling                                                                                                                               |
| ---------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------- |
| A scope-less Cognito authorizer rejects access tokens            | Happened; a Lambda JWT authorizer taking either token type replaced it, SPA untouched                                                  |
| Consumer clients (claude.ai web, ChatGPT's UI) may insist on DCR | Predefined clients are what we build for; if a consumer client ever matters, DCR plus registration auditing is the documented fallback |
| ChatGPT's apps UI hasn't reached the family's account            | Nothing blocks on it: Claude Code is the proven client, and OpenAI documents predefined clients                                        |
| Node Lambda in a Go repo                                         | One package, one Make target, one zip; esbuild keeps it self-contained                                                                 |
| A model makes a bad write                                        | Version conditions; reads first; edits can be undone in the app, deletes can't: they're marked destructive and answer with what went   |

## Open questions

None. Phase 3's scope and order, and the questions it raised, are settled
in [MCP_TOOLS.md](../plans/MCP_TOOLS.md).

Decided along the way: reads first, then writes; `/mcp` on the app's own
domain, not a dedicated subdomain; OAuth stays (a static-header shortcut
was considered and declined); predefined clients with DCR off —
spike-proven with Claude Code; the endpoint is an HTTP API, because
function URLs 403 in this account.
