# Phase 6: Stock and shortfalls 📱

**Goal:** record the food you have, and see where the plan runs short, from
the second slice of the planning engine: ordered events, the walk, shortfalls
and the stock timeline.

You can:

- record food you brought or bought outside a planned trip, and record extra
  food used up (on a phone)
- see what's in stock now, and each ingredient's history
- see shortfalls: mealtimes that will run short, and by how much
- see shortfall dots on the planner grid

There are no trips yet, so every planned need shows as a shortfall unless
stock covers it. This makes the screen useful straight away for "what do we
need to bring?".

Source: [IMPLEMENTATION_PLAN.md](IMPLEMENTATION_PLAN.md), phase 6. Design
references: DESIGN §1 (`LocalDateTime`, quantities, `EPSILON`), §2.2
(`StockChange`, `ManualStockChange`), §2.3, §3.1 (`Shortfall`, `StockEntry`,
`stockAt()`), §3.2, §3.4, §3.5 (manual add, manual remove, mealtime), §3.6,
§4 (stock change items), §5.1–5.3, §6 (IAM), §7.2, §7.3, §7.4 (planner grid,
ingredient picker, stock, overview), §7.6, §10 (engine tests).

## Decisions

- **Stock-change kinds this phase:** the API accepts only `add` and `remove`.
  - `StockChangeInput.kind` is an enum of those two in `openapi.yaml`, so API
    Gateway rejects `purchase` with a `400`.
  - The Lambda checks again and returns `400 validation` ("kind must be add or
    remove"). Phase 8 widens the enum and adds `tripId`.
- **Kind is fixed on update** (§5.2): `store.Put` takes an optional list of
  attributes that mustn't change, and adds `#kind = :kind` to an update's
  version condition. When the condition fails and the stored item's version
  is the expected one, the kind differed: `400 validation` ("a stock change's
  kind can't be changed"). Otherwise it's the usual `409 version-conflict`
  with `current`. This needs no extra read, and no IAM change.
- **Validation** in the Lambda, matching the schema: `kind` as above, `at` a
  real `LocalDateTime`, `ingredientId` a UUID, `quantity` finite and > 0,
  `note` optional, valid UTF-8 and at most 10,000 characters (DESIGN's notes
  limit), and `version` ≥ 0. The ingredient isn't checked (§5.2). An empty
  `note` is stored as no note.
- **Routes:** `PUT /holidays/{holidayId}/stock-changes/{id}`, a static
  `DELETE` on the same resource, and `stock-changes` accepted by the generic
  `{kind}` delete, as for meals.
- **IAM:** none to change. The `holidays` Lambda already has `GetItem`,
  `PutItem`, `DeleteItem` and `Query` on the table (§6).
- **`HolidayFacts.stockChanges`** becomes a typed `StockChange[]` in the API
  and in Go. This phase's `StockChange` schema is the manual shape only
  (`kind` `add` or `remove`, `at`, `ingredientId`, `quantity`, optional
  `note`). The engine takes `ManualStockChange` from the generated types and
  keeps its hand-written `Purchase` until phase 8. `trips` stays loosely
  typed until phase 7.
- **The plan store** passes `stockChanges` through to the engine, and still
  passes no trips. Its compile-time check keeps guarding `trips` only.
- **Trips and purchases in the engine:** this slice's walk has two event
  types, manual changes and mealtimes. Trips, and purchases (whose trip can't
  be resolved without them), are ignored until phases 7 and 8. A test pins
  this, so phase 7 changes it on purpose.
- **Engine details** that DESIGN leaves open:
  - `plan.stock` has a timeline for every ingredient that has at least one
    event, including entries whose `delta` is 0 (a removal from empty stock,
    or a mealtime that finds nothing).
  - A mealtime entry's `delta` is minus what it actually took (`available`
    when it runs short). A removal's is minus `taken`.
  - Shortfalls sort by `at`, then ingredient name, then unit, then
    ingredient ID, then the §3.4 mealtime tie-break (meal name, mealtime ID).
  - `past` is `at < now`, so a mealtime at exactly now is upcoming.
  - `stockAt(plan, ingredientId, at)` is the balance after the last entry at
    or before `at`, or 0 when there is none. It's exported from the engine.
  - A stock change whose ingredient doesn't exist is skipped, with
    `missing-ingredient` carrying its `stockChangeId` (§3.2). A soft-deleted
    ingredient is used normally.
  - `outside-holiday-dates` is given once per meal with any mealtime dated
    before `startDate` or after `endDate`, and once per manual stock change
    dated outside them. The change still counts. Trips join in phase 7.
- **No property test yet.** §10's fast-check property is about trips, and the
  plan puts it in phase 9.
- **Stock view** (`/holidays/[holidayId]/stock`), phone-first:
  - **Stock now:** each ingredient with a non-zero `stockAt(now)` or a
    mealtime at or after now, grouped by shop section in `SHOP_SECTIONS`
    order, then by name and unit. Each row shows the name, the balance with
    its unit, and the first upcoming shortfall, if any ("Short 2 can by
    Sun 3 Jan").
  - **Add** and **Remove** buttons at the top open the sheets.
  - Each row links to the ingredient's history.
- **Ingredient history** is its own route,
  `/holidays/[holidayId]/stock/[ingredientId]`, so warnings and shortfall
  cards can link to it and a phone gets a whole screen for it. It isn't in
  §7.2's route table, so DESIGN is updated.
  - It lists `plan.stock` entries in order, each with the time, what it was
    (*Added*, *Removed*, or the meal's name), the change and the balance
    after. A *Now* marker sits between past and upcoming entries.
  - Manual entries are buttons that open the sheet to edit or delete the
    change. Add and Remove here come prefilled with the ingredient.
  - `?change=<id>` on either stock route opens that change's sheet, for
    warning links.
- **Sheets:** a native `<dialog>` opened with `showModal()`, as in
  `ConfirmDialog`. Below 48rem it's anchored to the bottom of the screen at
  full width; wider screens show it centred.
  - It traps focus, closes on Escape and returns focus to the button that
    opened it. Touch targets are at least 44 px.
  - **Fields:** the shared ingredient picker (with create-new), the quantity
    with the unit beside it, a date and a time, and an optional note.
  - **Time** defaults to `now` from the now store, taken when the sheet
    opens. It doesn't keep ticking while the sheet is open.
  - **Remove** shows how much is in stock at the chosen time
    (`stockAt()`), and says so if the quantity is more. It doesn't block the
    save: the engine clamps and warns.
  - **Edit** keeps the kind (the title says *Edit added stock* or
    *Edit removed stock*) and sends the version it was opened at, so a
    stale save conflicts. **Delete** confirms first.
  - **Save** is one `PUT` through `mutate()`, labelled in toasts by the
    ingredient's name.
- **Overview shortfall cards:**
  - One card per mealtime with upcoming shortfalls. Its heading is the meal's
    name, linking to the meal editor. A meal with several mealtimes adds the
    day ("1–5 Jan Lunch, Sun 3 Jan").
  - Each short ingredient is a line: "Short 2 can Beans (need 3, have 1)",
    with a link to its history labelled "Beans stock". Units are shown as
    stored, with no plurals.
  - Cards are in the plan's shortfall order, by the first shortfall of each
    mealtime.
  - Past shortfalls are grouped the same way in a closed
    `<details>` below, "Past shortfalls (4)", left out when there are none.
  - **Add a trip before this** comes in phase 7.
  - With no upcoming shortfalls the section says so.
- **Alerts badge:** on the Overview item of the holiday navigation, in both
  the phone tab bar and the sidebar.
  - The count is the upcoming shortfall cards plus the warnings, so it
    matches what Overview lists. DESIGN §7.2 says "upcoming shortfalls" and
    is reworded to match.
  - The link's accessible name is "Overview, 3 alerts". There's no badge at
    0. A pure `alertCount(plan)` gives the number.
- **Warning links** for the warnings this phase adds:
  - `removed-more-than-stock`: "Removed 2 can more Beans than was in stock",
    linking to the change's sheet (`?change=`).
  - `outside-holiday-dates`: for a meal, a link to the meal editor; for a
    stock change, a link to its sheet.
  - `missing-ingredient` from a stock change: a link to its sheet.
- **Planner dots:** a chip whose mealtime has any shortfall, past or
  upcoming, shows a dot in `--color-danger` with a "!" glyph. The glyph is
  `aria-hidden`, and the chip link's name gains visually hidden text:
  ", short of 2 ingredients" ("1 ingredient").
- **Navigation:** Stock is enabled, and the holiday layout marks it current
  on both stock routes.
- **Seed:** `make seed-test` adds manual stock changes to the sample holiday:
  two adds on the first morning ("Brought from home"), one covering a seeded
  meal's ingredient fully and one only partly, and a remove on day 2 with a
  note. The demo then shows a shortfall that's partly covered and one that's
  gone.

## PR 6.1: Stock changes API and engine walk

- [x] **1. Stock change model and validation.** `StockChange`,
      `StockChangeKind` and `StockChangeInput` in `backend/internal/model`,
      `TypeStockChange` and `StockPrefix`, typed `HolidayFacts.StockChanges`,
      and `validate.StockChangeInput`.
  - Tests first: table-driven checks for each kind (`add`, `remove` pass;
    `purchase` and unknown fail); bad and impossible `at`; bad
    `ingredientId`; quantity 0, negative, NaN and infinite; a note of 10,000
    and 10,001 characters, and invalid UTF-8; negative version; JSON round
    trip with and without a note.
- [x] **2. Fixed kind on update.** `store.Put` with fixed attributes (`kind`)
      in the update condition, mapping a kind mismatch to a distinct error.
      The fake store does the same.
  - Tests first, against DynamoDB Local: an update with the same kind
    succeeds; a different kind at the right version gives the kind error and
    leaves the item; a stale version gives a version conflict with
    `current`; a create isn't affected.
- [x] **3. Stock-change routes.** `PUT` and both `DELETE`s in
      `backend/cmd/holidays/handler.go`; the kind error becomes
      `400 validation`; `LoadHoliday` returns stock changes.
  - Tests first, with the fake store: create, update, conflict,
    `already-exists`, a kind change, membership `403`/`404`, validation
    `400`s (including `purchase`), delete on both routes, the generic
    delete's error naming the new kind; a store test that a loaded holiday
    includes its stock changes.
- [x] **4. OpenAPI and the plan adapter.** `StockChange`, `StockChangeKind`,
      `StockChangeInput`, the routes and typed `HolidayFacts.stockChanges` in
      `terraform/module/meal-planner/openapi.yaml`; `make api-types`;
      `ManualStockChange` from the generated types in
      `src/lib/engine/types.ts`; `engineFacts()` in
      `src/lib/stores/plan.svelte.ts` passes stock changes, and only the trips
      check remains.
  - Tests first: the route test requires the new routes; a schema test that
    the imported `StockChangeInput` has `kind` limited to `add` and
    `remove`, and `note` optional; `engineFacts()` passes stock changes
    through and trips as empty.
- [x] **5. Builder and event ordering.** `factsBuilder()` gains `add()` and
      `remove()`; `src/lib/engine/events.ts` groups events per ingredient and
      sorts them (§3.4).
  - Tests first: events are by `at`; a manual change at 18:30 comes before
    a mealtime at 18:30; manual changes at one time sort by ID; Dinner A and
    Dinner B sort by meal name, then mealtime ID; each ingredient's events
    are separate; trips and purchases in the facts give no events.
- [x] **6. The walk and shortfalls.** `src/lib/engine/walk.ts` and `plan()`:
      manual add, manual remove stopping at zero, mealtime consumption with
      shortfalls and `past`, and the `stock` timeline (§3.5).
  - Tests first: no stock gives a shortfall of the full need; stock covering
    3 + 2 cans gives none and a balance of 0; 1 can for a need of 3 gives
    `available` 1 and `missing` 2, and the balance goes to 0; a later add
    covers a later mealtime only; a remove takes stock away from a later
    meal; a shortfall at exactly now isn't past, one a minute earlier is;
    Dinner A and Dinner B at the same time: the first by name gets the
    stock; differences under `EPSILON` aren't shortfalls; timeline entries,
    deltas and balances, including zero deltas; shortfall sort order;
    soft-deleted ingredients are used.
- [x] **7. `stockAt()`.** In `src/lib/engine/stock.ts`, exported from the
      index.
  - Tests first: 0 before any entry and for an unknown ingredient; the
    balance after an entry at exactly `at`; between entries; after the last.
- [x] **8. Stock warnings.** `removed-more-than-stock` with `excess`,
      `outside-holiday-dates` for meals and stock changes, and
      `missing-ingredient` with `stockChangeId`, in the existing order.
  - Tests first: removing 5 from 2 clamps to 0 with `excess` 3; removing
    from exactly the balance gives no warning; a meal with one mealtime the
    day after `endDate` warns once, and one inside the dates doesn't; a
    stock change before `startDate` warns and still counts; a stock change
    for a missing ingredient is skipped and warns; output order is
    deterministic.
- [ ] **9. Deploy to test.** The agent runs `make deploy-test`; then the
      stock-change routes return `401` without a token.
- [ ] **10. PR and review.** Open the PR; Codex loop.

## PR 6.2: Stock and shortfall UI

- [ ] **11. `mutate()` stock changes.** The `stockChanges` kind in
      `src/lib/stores/holiday.svelte.ts`, on the `stock-changes` paths, with
      `stockChanges` in the i18n item names.
  - Tests first: create, update with `expectedVersion`, delete and conflict
    through `mutate()`; the plan re-derives with the optimistic change.
- [ ] **12. Stock-change sheet.** `src/lib/components/StockChangeSheet.svelte`
      and a pure `stock-change-draft.ts`: the dialog, the fields above, add,
      remove and edit modes, the now default, the Remove hint, save and
      delete.
  - Tests first: draft tests for the default time from a given now,
    quantity checks (empty, 0, negative) and the `PUT` body without an empty
    note; component tests for the focus and Escape behaviour, the unit
    beside the quantity, the Remove hint, edit keeping the kind, and the
    delete confirm.
- [ ] **13. Stock now.** `/holidays/[holidayId]/stock`: the list grouped by
      section, the upcoming shortfall on each row, Add and Remove, and the
      empty state; Stock enabled in `HolidayNav.svelte`, and the layout's
      `current` for both stock routes.
  - Tests first: a pure `stock-rows.ts` picking the ingredients (non-zero
    now, or upcoming use) in section, name and unit order; component tests
    for the rows, a row's shortfall text and the history links; the nav test
    for an enabled Stock link.
- [ ] **14. Ingredient history.**
      `/holidays/[holidayId]/stock/[ingredientId]`: the timeline with the
      *Now* marker, manual entries opening the sheet, prefilled Add and
      Remove, and `?change=` on both stock routes.
  - Tests first: entries in order with their text, change and balance; the
    *Now* marker's place; a manual entry opens the edit sheet; `?change=`
    opens it, and an unknown ID is ignored.
- [ ] **15. Overview shortfall cards.** A pure `shortfall-cards.ts` grouping
      shortfalls by mealtime, and `ShortfallList.svelte` on the Overview
      page, replacing its placeholder text.
  - Tests first: grouping and order; the heading with and without the day;
    the line text and both links; past cards only in the closed
    `<details>`, with its count; the empty state.
- [ ] **16. Warning links.** `WarningList.svelte` shows
      `removed-more-than-stock`, `outside-holiday-dates` and stock-change
      `missing-ingredient`, each with its link.
  - Tests first: each warning's text and link, for a meal and for a stock
    change.
- [ ] **17. Alerts badge.** `alertCount(plan)` and the badge in
      `HolidayNav.svelte`, fed by `HolidayFrame.svelte`.
  - Tests first: the count from cards and warnings; no badge at 0; the
    link's accessible name; it updates when a stock change clears a
    shortfall.
- [ ] **18. Planner dots.** `planner-grid.ts` gives each chip its shortfall
      count, and `PlannerCell.svelte` shows the dot and the hidden text.
  - Tests first: a chip with 2 short ingredients has the dot and
    ", short of 2 ingredients"; one with none has neither; a past shortfall
    still shows; the phone list layout shows it too.
- [ ] **19. DESIGN.md.** §7.2 gains the history route and the badge's count;
      §7.4 Stock and Overview describe the history page, editing changes,
      and the cards grouped by mealtime.
  - Tests first: none (docs); markdownlint and cSpell pass.
- [ ] **20. E2E.** With the mocked API, at a Pixel 7 viewport: Overview shows
      "Short 3 can Beans" for a dinner; add 1 can on Stock and the card shows
      short 2; add 2 more and the card and the planner dot are gone, and the
      badge drops; remove more than is in stock and the warning appears with
      a link that opens the sheet; the history lists every change. Axe on
      Stock, the open sheet, the history and Overview, at Pixel 7 and
      desktop.
- [ ] **21. Seed.** `make seed-test` adds the stock changes above, in
      `scripts/seed-test.jq`.
- [ ] **22. Verify in test (human).** The agent runs `make deploy-test` and
      `make seed-test`; the human checks the "You can" list on a phone.
- [ ] **23. PR and review.** Open the PR; Codex loop.
