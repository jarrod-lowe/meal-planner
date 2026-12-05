# MCP tools: the rest of the member plane

**Goal:** give the MCP server the edits and reads that planning the
Christmas 2026 holiday found missing ([TODOs.md](../design/TODOs.md)):
change meals, mealtimes, trips and attendees; create and delete them;
correct stock; tidy the catalogue; and read a holiday more cheaply. Each
tool stays a thin skin over the REST API the app already uses.

You can, through an MCP client:

- clear a meal's name, change its slot, or put a recipe on it
- move a planned shopping trip, rename it, or change its shop sections
- change who's eating at one mealtime
- list a holiday's attendees, and change one's name, dietary needs or away
  dates
- add and remove meals, mealtimes and shopping trips
- read every trip's shopping list in one call
- find, correct and remove a stock change or purchase recorded by mistake
- add an ingredient, hide or show again a recipe or ingredient, and see
  where one is used
- read part of a holiday's meals, compactly

Source: [MCP.md](../design/MCP.md) "Tools" (phase 3, "the rest of the member
plane") and [TODOs.md](../design/TODOs.md), whose priority order is
`update_meal`, `update_trip`, `update_mealtime`, then everything else. It
follows [PHASE_MCP.md](PHASE_MCP.md) (PRs MCP.1–MCP.3, merged). DESIGN.md
§2.2–2.3 (stored facts, modelling decisions), §5 (API) and §7.4 (meal
editor, trip sheet) are the reference for what each tool replays.

The four PRs run in order, one at a time through Codex. MCP.4 is on
`mcp-tools` (which carries the TODOs.md edits); each later PR branches from
an up-to-date `main` as `mcp-tools-<n>`.

## Decisions and open questions

The human accepted every recommendation on 2026-12-05; the checklist below
assumes them.

1. **A meal's mealtimes must keep the meal editor's shape.** The API stores
   any list of mealtimes, but the app's meal editor
   (`seed()` in `MealEditor.svelte`, `severalDays`/`regenerate` in
   `src/lib/model/mealtimes.ts`) opens a meal with more than one mealtime
   as *Several days*: one mealtime per date, on every date from the first
   to the last, all at the first mealtime's time. Saving any edit in the app
   then rewrites the meal to that shape: a gap day is filled, a second
   mealtime on one date is dropped, and every time is reset to the first's.
   So TODOs' `update_mealtime` "time", and `create_mealtime` or
   `delete_mealtime` anywhere in a series, would make meals the app later
   silently changes.
   - **Recommended:** the tools keep the editor's shape and refuse
     otherwise, saying why. `update_meal` gains `time`, which moves every
     mealtime (the editor's one time field). `update_mealtime` changes who's
     eating, and its `at` only for a meal with one mealtime.
     `create_mealtime` adds the day before the first or after the last,
     with the editor's attendees (the nearest day's, less who's away), and
     `delete_mealtime` removes the first or last day. `create_meal` takes
     the editor's fields, `date`, optional `to` and optional `time`
     (default: the slot's time, `SLOT_DEFAULT_TIMES`), rather than a list
     of mealtimes. Skipping a day mid-series means two meals, as in the app.
   - **Alternative:** teach the meal editor to keep irregular meals as they
     are (a UI and DESIGN §7.4 change, and its own PR before MCP.5). Only
     worth it if the family wants irregular series in the app too.
2. **Deletes are permanent.** Holiday items are hard-deleted, and the API's
   delete is unconditional (no version). MCP.md's risk table says every
   change is "undoable in the app", and that isn't true of a deleted meal
   or trip. **Recommended:** offer `delete_meal`, `delete_mealtime` and
   `delete_trip` as TODOs asks, marked `destructiveHint`, each answering
   with what it deleted (fields enough to create it again), and correct
   the risk row. Hiding a recipe or ingredient isn't deleting (it's soft,
   and reversible), so MCP.md's non-goal "deleting holidays or catalogue
   items" is reworded to say catalogue items are only hidden, as the app
   does.
3. **Done trips and trips with purchases.** The app lets the shopper edit a
   finished trip (the trip sheet keeps its status) and delete a trip with
   purchases (the confirm says how many stop counting). TODOs refuses both.
   **Recommended:** follow TODOs: `update_trip` and `delete_trip` refuse a
   done trip, and `delete_trip` refuses a trip with recorded purchases,
   pointing at the app. Moving a done trip would move when its purchases
   happened (DESIGN §2.3).
4. **Attendees don't match TODOs' wording.**
   - "The dates they're there": the model stores **away dates**, ranges
     when an attendee isn't there, inside the holiday's dates.
     **Recommended:** `list_attendees` gives each attendee's `awayDates`,
     and `update_attendee` sets, adds or removes away date ranges.
   - "Members (who can plan) are flagged": members are users, with no link
     to attendees (PROJECT_BRIEF "Attendee"). **Recommended:**
     `list_attendees` also lists the holiday's members by name (from
     `GET /users`), separately, with no flag on attendees.
   - "Unless asked to": existing mealtimes never change with away dates
     (DESIGN §2.3), and `get_meals` already flags away eaters.
     **Recommended:** no option on `update_attendee`; the model uses
     `update_mealtime` for the mealtimes it flags.
5. **Stock corrections need IDs, and one tool covers both kinds.** No
   tool shows a stock change's ID except the create that made it, so a
   mistake recorded in the app can't be named. Purchases and manual
   changes share one endpoint. **Recommended:** a new read,
   `get_stock_changes` (the Stock page's history: each change's ID, kind,
   ingredient, quantity, time or trip, and note, filterable by ingredient
   or trip); one `delete_stock_change` for both kinds (no separate
   `delete_purchase`); and `update_stock_change` to correct a quantity
   (and a manual change's time or note) under its version. The API keeps a
   change's kind and a purchase's trip fixed.
6. **Verifying new tools needs a fresh MCP connection.** The server is
   stateless and never announces `listChanged`, so the agent's own session
   keeps the tool list it fetched at connect, and can't call tools deployed
   since. **Recommended:** after `make deploy-test`, the agent verifies in a
   fresh headless session (`claude -p` with the `meal-planner-test` server,
   which connects anew on the stored OAuth token), and asks the human to
   reconnect (`/mcp`) only if that fails.

## Decisions

Settled by the investigation; none needs backend work.

- **No REST, Go, DynamoDB or OpenAPI changes.** Every tool replays an
  existing operation: `PUT`/`DELETE /holidays/{holidayId}/meals/{id}`,
  `.../trips/{id}`, `.../attendees/{id}` and `.../stock-changes/{id}`;
  `PUT /catalogue/ingredients/{id}` and `/catalogue/recipes/{id}`;
  `DELETE /catalogue/{kind}/{id}` (hide); `GET /holidays`,
  `GET /holidays/{holidayId}`, `GET /catalogue` and `GET /users`.
  Mealtimes are embedded in their meal (DESIGN §2.2), so every mealtime
  tool is a read of the holiday and a version-conditioned `PUT` of the
  whole meal. Hidden is the existing `deleted` flag. One stale line is
  fixed in passing: `putTrip`'s description in `openapi.yaml` still says
  only planned trips can be written, but the Lambda accepts `done` since
  phase 8.
- **Edits read, then write under the version.** As `update_ingredient`
  does: read the holiday (or catalogue), check and merge, `PUT` with the
  version read. A `409 version-conflict` is "someone else changed it,
  nothing was saved: call it again", with no silent retry. Everything not
  passed stays as stored, and an edit with nothing to change is refused.
- **References are checked before writing**, since the API doesn't check
  them (DESIGN §5.2): a recipe must be in the catalogue and not hidden
  (the pickers leave hidden ones out; a meal may keep the hidden recipe it
  has); attendee IDs must be the holiday's; a trip or meal ID must be the
  holiday's. Errors name the read that lists the right IDs.
- **The app's rules, from the app's code.** Attendees are sent in the
  holiday's order (`mealFields` in `meal-draft.ts`); a new mealtime's
  default eaters are everyone less who's away that date (`leaveOutAway`),
  which is what TODOs' "everyone on the holiday at that time" means, and a
  day added to a series copies its nearest day (`regenerate`); a trip's
  sections go in `SHOP_SECTIONS` order and default to all (`tripFields`,
  `newTripDraft`); a meal name is trimmed, and `null` or `""` clears it.
- **Creates are safe to retry**, as in MCP.3: an optional `id`,
  `createOnce`, and a match on what was sent. A new meal's mealtime IDs are
  `derivedId(mealId, date)`, so a retry sends the same meal. Adding a
  mealtime is an update of its meal, so `create_mealtime`'s `id` is
  matched against the meal's mealtimes: the same date and attendees is
  success.
- **Answers match the reads.** A meal comes back as `get_meals` shows it,
  and a trip as `get_trips` does, from renderers shared with those reads.
- **Hiding is a patch, not new tools.** `update_recipe` and
  `update_ingredient` gain `hidden: true | false`, so there are no
  `hide_*`/`unhide_*` tools. A hide is written as their usual versioned
  `PUT` with `deleted: true`, and showing again as `deleted: false`, as the
  app's *Show again* does.
- **`where_used`** for an ingredient is the catalogue's recipes with their
  quantities; for a recipe, the meals using it in the caller's holidays
  (`GET /holidays`, then each holiday), as the recipe editor's "Used in"
  list (`recipeUsage` in `src/lib/catalogue/usage.ts`) does for loaded
  holidays. The caller only sees holidays they're a member of.
- **`get_meals` filters:** `from`/`to` (holiday-local dates, inclusive)
  keep only the mealtimes in range, and meals with none are left out;
  `slot` keeps one slot; `compact` drops each mealtime's attendee list and
  keeps `eating`, `dietNotes` and the names of away eaters.
- **Docs per PR:** MCP.md's Tools section and table, the server
  `instructions` in `backend/mcp/src/instructions.ts`, and TODOs.md (each
  PR removes what it delivered; the last leaves "Nothing is
  outstanding."). DESIGN.md changes only if question 1's alternative is
  chosen.
- **Each PR ends the same way:** `make test` green; the agent runs
  `make deploy-test` (and `make seed-test` where a fresh sample holiday is
  needed) and calls the new tools through `meal-planner-test` itself,
  checking the results with the read tools; docs; then the PR and the
  Codex loop. No human step.

## PR MCP.4: The priority edits

`list_attendees` moves up from MCP.6: `get_meals` only names the attendees
already eating, so `update_mealtime` can't add anyone else without it.

- [x] **1. Shared views and the holiday loader.** Move `get_meals`'s
      per-meal rendering and `get_trips`'s per-trip rendering out of
      `reads.ts` into `backend/mcp/src/views.ts` (`mealView`, `tripView`),
      and `stock.ts`'s `onHoliday` (400/403/404 → "no such holiday") into
      `writes.ts`, beside an `updating` helper that maps
      `version-conflict` to the "someone else changed it … call it again"
      failure for a named record.
  - Tests first: `reads.test.ts`'s `get_meals` and `get_trips` cases pass
    unchanged; `views.test.ts` covers one meal and one trip directly;
    `writes.test.ts` covers `updating`'s message and that other errors
    pass through.
  - Files: `backend/mcp/src/{views,reads,stock,writes}.ts` and tests.
- [x] **2. `list_attendees`.** Each attendee's ID, name, dietary needs and
      away dates, in the holiday's order, and the holiday's dates; the
      members by name, separately (`GET /users`, matched by `sub`).
  - Tests first: order and fields; an attendee stored without away dates
    or needs shows none; members listed by name, and a member with no
    user record by `people.members.unknown`, as the People page does;
    an unknown holiday is "no such holiday".
  - Files: `backend/mcp/src/attendees.ts` and test; `tools.ts`.
- [x] **3. `update_meal`.** A patch of `name` (string, or `null` to
      clear), `slot`, `recipeId` (or `null` to remove) and `time` (`HH:mm`,
      moving every mealtime, per question 1), by `holidayId` and `mealId`.
      Answers with the meal as `get_meals` shows it.
  - Tests first: each field alone, sent with the stored rest and version;
    `null` name and `""` both send `""`; a whitespace-only name, an unknown
    slot, a bad time, an unknown or hidden recipe (the meal's own hidden
    recipe is fine), an unknown meal and an empty patch are refused before
    any write; `version-conflict` gives the call-again message and no
    retry; a `400` passes its reason on.
  - Files: `backend/mcp/src/meals.ts` and test; `tools.ts`.
- [x] **4. `update_trip`.** A patch of `name`, `at` and `sections`, by
      `holidayId` and `tripId`; status stays `planned`. Answers with the
      trip as `get_trips` shows it, including its new item count.
  - Tests first: each field alone; sections sent in `SHOP_SECTIONS` order;
    an empty or unknown section list, a bad `at`, an empty patch, an
    unknown trip and a done trip are refused before any write; the
    version conflict and `400` as in task 3.
  - Files: `backend/mcp/src/trips.ts` and test; `tools.ts`;
    `terraform/module/meal-planner/openapi.yaml` (the stale `putTrip`
    description).
- [x] **5. `update_mealtime`.** By `holidayId`, `mealId` and
      `mealtimeId`: `attendeeIds` to set, or `addAttendeeIds` /
      `removeAttendeeIds`; and `at`, only for a meal with one mealtime.
      Answers with the meal as `get_meals` shows it.
  - Tests first: set, add and remove, sent in the holiday's attendee
    order with no repeats; removing everyone is allowed (the app's *No
    one*); set with add or remove together is refused; an unknown
    attendee, mealtime or meal is refused, naming `list_attendees` or
    `get_meals`; `at` on a series is refused, pointing at `update_meal`'s
    `time`; other mealtimes are sent unchanged; the version conflict.
  - Files: `backend/mcp/src/meals.ts` and test.
- [x] **6. Verify in test.** The agent deploys, then on the sample holiday:
      clears a meal's name, puts a recipe on a dinner, moves a series'
      time, moves a planned trip a day earlier and sees its list change,
      and takes one attendee out of one mealtime, checking each with
      `get_meals`, `get_trips` and `get_shopping_list`; and checks a done
      trip is refused.
- [x] **7. Docs.** MCP.md: the Tools table and a section for these tools,
      the phase 3 paragraph and open question replaced by a link to this
      plan, the risk row and non-goal (question 2); `instructions.ts`;
      TODOs.md's `update_meal`, `update_trip`, `update_mealtime` and
      `list_attendees` removed. markdownlint and cSpell pass.
- [ ] **8. PR and review.** Open the PR; Codex loop.

## PR MCP.5: Creating and deleting meals, mealtimes and trips

- [x] **9. `create_meal`.** `slot`, optional `name` and `recipeId`, `date`,
      optional `to` (a series, at most 100 days) and `time` (default: the
      slot's), and optional `attendeeIds` (default: everyone), less who's
      away each day; optional `id`. Answers with the meal as `get_meals`
      shows it.
  - Tests first: one day and a series, with derived mealtime IDs and
    `version` `0`; default time and attendees, with away attendees left out
    per day; `to` before `date` or over 100 days, an unknown recipe or
    attendee refused before writing; a retry with the same `id` matches and
    reports success, a different meal under that `id` is refused; an
    unanswered write names the `id`.
  - Files: `backend/mcp/src/meals.ts` and test; `tools.ts`.
- [x] **10. `delete_meal`.** By `holidayId` and `mealId`; answers with the
      deleted meal's fields.
  - Tests first: `DELETE` sent after the meal is found; an unknown meal is
    refused with nothing sent; annotations mark it destructive.
  - Files: `backend/mcp/src/meals.ts` and test.
- [x] **11. `create_mealtime` and `delete_mealtime`.** Add the day before
      the first or after the last mealtime, at the meal's time, with
      attendees as `regenerate` gives a new day (or `attendeeIds`); remove
      the first or last day. Each a versioned meal `PUT`.
  - Tests first: both ends, with `regenerate`'s attendees; a date already
    in the meal, or not adjacent, refused; removing a middle day refused,
    naming the split; removing the last mealtime refused, pointing at
    `delete_meal`; a retried create with the same `id` is success; the
    version conflict.
  - Files: `backend/mcp/src/meals.ts` and test.
- [x] **12. `create_trip` and `delete_trip`.** Create: `name`, `at`,
      optional `sections` (default: all) and `id`, as a planned trip.
      Delete: refused for a done trip or one with recorded purchases;
      answers with the deleted trip's fields.
  - Tests first: payload and default sections; retry match and mismatch;
    delete refusals with nothing sent; a delete with no purchases sends
    `DELETE`.
  - Files: `backend/mcp/src/trips.ts` and test; `tools.ts`.
- [x] **13. `get_holiday_shopping`.** Every trip by time (`compareTrips`),
      each with `get_trips`'s fields and `get_shopping_list`'s sections, from
      one load of the holiday and catalogue.
  - Tests first: two trips' lists match `get_shopping_list`'s for each; a
    trip with an empty list is included with no sections.
  - Files: `backend/mcp/src/reads.ts` and test; `tools.ts`.
- [x] **14. Verify in test.** Create a series and a one-day meal, extend
      and shorten the series, delete a meal; create, move and delete a
      trip; read the whole holiday's shopping; refusals for a done trip and
      a middle day.
- [x] **15. Docs.** MCP.md, `instructions.ts`, TODOs.md (the meal and trip
      items, `get_holiday_shopping`).
- [ ] **16. PR and review.** Open the PR; Codex loop.

## PR MCP.6: Stock corrections and attendees

- [x] **17. `get_stock_changes`.** A holiday's manual changes and
      purchases by time (a purchase at its trip's): ID, kind, ingredient
      (ID and name), quantity with unit, `at` or trip, note; optional
      `ingredientId` and `tripId` filters.
  - Tests first: order, both kinds' fields, each filter, an orphan
    purchase (deleted trip) shown with its trip as unknown.
  - Files: `backend/mcp/src/stock.ts` and test; `tools.ts`.
- [x] **18. `update_stock_change`.** By ID: `quantity`, and for a manual
      change `at` and `note`; versioned `PUT` with the kind (and a
      purchase's trip) unchanged.
  - Tests first: a purchase's quantity; a manual change's quantity, time
    and note (`""` clears it); `at` or `note` on a purchase refused; an
    unknown ID refused; the version conflict.
  - Files: `backend/mcp/src/stock.ts` and test.
- [x] **19. `delete_stock_change`.** By ID, either kind; answers with what
      it deleted.
  - Tests first: an unknown ID refused with nothing sent; `DELETE` sent
    otherwise.
  - Files: `backend/mcp/src/stock.ts` and test.
- [x] **20. `update_attendee`.** A patch of `name`, `dietaryNeeds` (set),
      and `awayDates` to set, or ranges to add or remove (`addAwayDates` /
      `removeAwayDates` from `src/lib/model/away.ts`); mealtimes unchanged.
  - Tests first: each field, sent with the stored rest; an unknown need, a
    range with `to` before `from`, more than 50 ranges, an unknown attendee
    or an empty patch refused before writing; the version conflict.
  - Files: `backend/mcp/src/attendees.ts` and test; `tools.ts`.
- [x] **21. Verify in test.** Record, correct and delete a purchase and a
      manual change, checking `get_stock` and the shopping list; give an
      attendee away dates and see `get_meals` flag them.
- [x] **22. Docs.** MCP.md, `instructions.ts`, TODOs.md (stock and people).
- [ ] **23. PR and review.** Open the PR; Codex loop.

## PR MCP.7: Catalogue and lighter reads

- [x] **24. `create_ingredient`.** `name`, `unit`, `shopSection`, optional
      `id`; refused, naming it, when `findDuplicate` finds that name and
      unit (hidden or not).
  - Tests first: payload with `version` `0` and `deleted: false`; the
    duplicate refusal; retry match and mismatch.
  - Files: `backend/mcp/src/ingredients.ts` and test; `tools.ts`.
- [x] **25. `hidden` on `update_recipe` and `update_ingredient`.** `true`
      hides, `false` shows again; alone it's a change. On the human's decision,
      `search_catalogue` also gained `includeHidden`, to find a hidden
      item's ID to show it again.
  - Tests first: each tool sends `deleted` as asked with the stored rest;
    `hidden` alone is accepted; other patches still keep the stored flag.
  - Files: `backend/mcp/src/{recipes,ingredients}.ts` and tests.
- [x] **26. `where_used`.** `ingredientId` or `recipeId`: the recipes
      using an ingredient, with quantities; the meals using a recipe in
      each of the caller's holidays, by label and dates.
  - Tests first: both kinds; hidden recipes flagged; a holiday the API
    refuses is skipped; neither or both IDs refused.
  - Files: `backend/mcp/src/usage.ts` and test; `tools.ts`.
- [x] **27. `get_meals` filters.** `from`, `to`, `slot` and `compact`.
  - Tests first: range edges inclusive, meals with no mealtime in range
    left out, slot filter, compact's fields, bad dates or slot refused.
  - Files: `backend/mcp/src/reads.ts` and test.
- [ ] **28. Verify in test.** Create and hide an ingredient and show it
      again, find where a recipe is used, read one day's dinners compactly.
- [ ] **29. Docs.** MCP.md, `instructions.ts`, TODOs.md left with "Nothing
      is outstanding."
- [ ] **30. PR and review.** Open the PR; Codex loop.
