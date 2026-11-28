# Phase 7: Shopping trips and lists 📱

**Goal:** plan shopping trips and see what each needs to buy, from the third
slice of the planning engine: trips as events, each trip's window, and the
list quantities that keep every window from running short.

You can:

- add shopping trips with a time and the shop sections they cover (for
  example, a corner shop that only does Bakery and Dairy)
- open a trip on your phone and see its shopping list:
  - grouped by section
  - same-named ingredients side by side
  - quantities net of stock you'll have
- see trips as markers on the planner
- see shortfalls only where no trip can cover the need
- from a shortfall, use **Add a trip before this**

Trips are always `planned` this phase, and are assumed to buy their list.
Recording purchases, finishing a trip and the `trip-not-finished` warning come
in phase 8.

Source: [IMPLEMENTATION_PLAN.md](IMPLEMENTATION_PLAN.md), phase 7. Design
references: DESIGN §2.1 (`SHOP_SECTIONS`), §2.2 (`ShoppingTrip`), §2.3, §3.1
(`ShoppingListLine`, `StockEntry`), §3.4, §3.5 (covering trip, `planned`; the
worked example), §3.6, §4 (trip items), §5.1–5.3, §6 (IAM), §7.2, §7.3, §7.4
(planner grid, shopping mode, stock history, overview), §7.6, §10 (engine
tests).

This phase is stacked on phases 5 and 6. It's rebased onto `main` once they
merge.

## Decisions

- **Trip status this phase:** the API accepts only `planned`.
  - `TripInput.status` is an enum of `planned` alone in `openapi.yaml`, so
    API Gateway rejects `done` with a `400`. The stored `ShoppingTrip.status`
    stays `planned | done`, as DESIGN has it.
  - The Lambda checks again and returns `400 validation` ("status must be
    planned"). Phase 8 widens the enum.
  - The UI always sends `planned`.
- **Validation** in the Lambda, matching the schema: `name` 1–100 characters
  and valid UTF-8, `at` a real `LocalDateTime`, `sections` 1–9 entries, each a
  `ShopSection` and none repeated, `status` as above, and `version` ≥ 0. A
  trip covering no sections is rejected: it would never be part of any
  ingredient's walk. Sections are stored in the order sent; the UI sends them
  in `SHOP_SECTIONS` order.
- **Routes:** `PUT /holidays/{holidayId}/trips/{id}`, a static `DELETE` on the
  same resource, and `trips` accepted by the generic `{kind}` delete, as for
  meals and stock changes. Deleting a trip is unconditional; the UI confirms
  first.
- **IAM:** none to change (§6).
- **`HolidayFacts.trips`** becomes a typed `ShoppingTrip[]` in the API and in
  Go. The engine takes `ShoppingTrip` from the generated types, and its
  hand-written copy goes. `engineFacts()` passes trips through, and its
  compile-time check for untyped trips is removed.
- **Purchases and `done` in the engine:** this slice handles covering trips
  as `planned` only. A trip whose status is `done` (which the API can't
  create yet) is treated as planned, and purchases are still ignored, so every
  `recordedQuantity` is 0. Tests pin both, so phase 8 changes them on purpose.
  Extra purchases (trips that don't cover a section) also wait for phase 8.
- **Engine details** that DESIGN leaves open:
  - **Which ingredients a trip touches:** a trip is an event only for
    ingredients that already have another event (a manual change or a
    mealtime) and whose shop section it covers. An ingredient with no need
    and no stock gets no timeline just because a trip could buy it.
  - **Ties:** two trips at the same time covering the same ingredient sort by
    trip ID (§3.4). The first one's window is empty, so it lists nothing;
    the second lists the need.
  - **The list quantity** is `max(0, peak − balance)`, and anything at or
    under `EPSILON` counts as 0.
  - **Shopping list lines** are emitted only when `listQuantity` is over
    `EPSILON` (recorded is always 0 this phase). Lines are in ingredient
    order (name, unit, ID).
  - **Every trip has a `shoppingLists` entry**, empty when it has nothing to
    buy, so the trip page can tell "nothing to buy" from "no such trip".
  - **Timeline entries for trips** are added only when the trip contributes
    (`delta` over `EPSILON`), with `source` `{ type: 'trip', tripId,
    assumed: true }`. A covering trip with nothing to buy leaves no entry, so
    the history isn't padded with every trip. Manual and mealtime entries
    keep phase 6's rule of always having an entry.
  - **Past planned trips** are still assumed to buy their list (§2.3):
    passing a trip's time changes nothing until it's finished in phase 8.
  - **`outside-holiday-dates`** is given once per trip dated before
    `startDate` or after `endDate`, with `tripId`. The trip still counts.
  - **`trip-not-finished`** isn't given until phase 8. A test pins this.
  - A trip with a section no ingredient uses is simply never an event.
- **No property test yet.** §10's fast-check property is in phase 9.
- **Trip sheet:** the native `<dialog>` from phase 6's stock-change sheet is
  extracted into a shared `Sheet.svelte` (bottom sheet below 48rem, centred
  above; focus trap, Escape, focus return, 44 px targets). Both sheets use
  it, and the stock-change sheet's tests guard the extraction.
  - **Fields:** name; date and time; a checkbox per shop section in
    `SHOP_SECTIONS` order, all ticked for a new trip, with *All* and *None*
    shortcuts.
  - **Defaults for a new trip:** the name "Shopping trip", and the next whole
    hour after now, taken when the sheet opens.
  - **Checks:** a name is required, and at least one section ("Choose at
    least one section"). Save is one `PUT` through `mutate()`, labelled in
    toasts by the trip's name.
  - **Edit** sends the version it was opened at, so a stale save conflicts.
    **Delete** confirms first ("Delete Big shop?").
- **Trips list** (`/holidays/[holidayId]/trips`), for phone and desktop:
  - Trips in time order, then name, then ID. Each row shows the name, the day
    and time ("Sat 2 Jan 10:00"), the sections ("All sections", or "Bakery,
    Dairy"), and the list's size ("4 items"; "1 item"; "Nothing to buy").
  - The row's name links to the trip page; an **Edit** button opens the
    sheet. An **Add trip** button sits at the top.
  - A *Now* marker sits between past and upcoming trips, as on the stock
    history.
  - `?new=<LocalDateTime>` opens the create sheet at that time, and
    `?edit=<tripId>` opens a trip's sheet; an unknown ID is ignored. The
    parameter is removed from the URL once the sheet opens, so a reload
    doesn't reopen it.
  - With no trips, the list says so and offers **Add trip**.
- **Trip page** (`/holidays/[holidayId]/trips/[tripId]`), phone-first and
  read-only this phase:
  - **Header:** the trip's name, day and time, and covered sections, with an
    *Edit trip* link to `?edit=` on the trips list.
  - **List:** lines from `plan.shoppingLists`, grouped under a heading per
    shop section in `SHOP_SECTIONS` order, and within a section by name, then
    unit, then ID, so same-named ingredients are side by side.
  - **Each line** shows the name and the list quantity with its unit, in the
    display format (§1), as a plain list item. **Got it** comes in phase 8.
  - With no lines it says "Nothing to buy on this trip". An unknown trip ID
    shows "Can't find this trip", with a link back to the trips list.
- **Planner trip markers:** DESIGN's "markers between rows at their time"
  doesn't fit a grid whose rows are whole days and whose slot columns aren't
  in time order. Instead:
  - each day's row header lists that day's trips in time order, under the
    date, as links to the trip page: "10:00 Big shop", with an `aria-hidden`
    basket glyph
  - the phone list layout shows the same markers at the top of each day
  - trips dated outside the holiday join the existing "outside the dates"
    list, next to meals
  - DESIGN §7.4 is updated to match.
- **Stock history:** a trip entry shows the trip's name and *planned*
  ("Big shop (planned)"), and links to the trip page. A trip that no longer
  exists can't have an entry, since the walk only sees existing trips.
- **Add a trip before this:** on each upcoming shortfall card on Overview
  (not on past cards). It links to the trips list with `?new=` set to the
  mealtime's date, 2 hours earlier, but no earlier than 00:00 that day. The
  sheet opens with the defaults above and that time; saving stays on the
  trips list, and the plan re-derives at once.
- **Overview, next trips:** an *Upcoming trips* section lists the next three
  trips at or after now, each with its name (linking to the trip page), day
  and time, and list size, then an *All trips* link. With none it says "No
  upcoming trips" and links to the trips list. The placeholder text becomes
  "The next 48 hours will show here." until phase 8.
- **Warning links** for the warnings this phase adds:
  `outside-holiday-dates` with a `tripId` links to the trip's sheet
  (`?edit=`).
- **Navigation:** Trips is enabled, and the holiday layout marks it current on
  both trip routes.
- **Seed:** `make seed-test` adds two trips to the sample holiday: "Big shop"
  on day 1 at 10:00 covering every section, and "Corner dairy" on day 4 at
  09:00 covering Bakery and Dairy. The first dinner (day 0) keeps its
  shortfalls, so **Add a trip before this** can be shown; Big shop's list
  stops at Corner dairy for bread and dairy, but not for anything else.

## PR 7.1: Trips API and engine lists

- [x] **1. Trip model and validation.** `ShoppingTrip`, `TripStatus` and
      `TripInput` in `backend/internal/model`, `TypeTrip` (`trip`) and
      `TripPrefix` (`TRIP#`), typed `HolidayFacts.Trips`, and
      `validate.TripInput`.
  - Tests first: table-driven checks for a valid trip; `status` `planned`
    passes, and `done` and unknown fail; a name of 0, 1, 100 and 101
    characters, and invalid UTF-8; bad and impossible `at`; no sections, all
    nine, an unknown section, and a repeated one; negative version; JSON
    round trip, with sections kept in order.
- [x] **2. Trip routes.** `PUT` and both `DELETE`s in
      `backend/cmd/holidays/handler.go`; `trips` in the generic delete's
      kinds; `LoadHoliday` returns trips.
  - Tests first, with the fake store: create, update, conflict with
    `current`, `already-exists`, membership `403`/`404`, validation `400`s
    (including `done`), delete on both routes, the generic delete's error
    naming the new kind; a store test, against DynamoDB Local, that a loaded
    holiday includes its trips.
- [x] **3. OpenAPI and the plan adapter.** `ShoppingTrip`, `TripStatus`,
      `TripInput`, the routes and typed `HolidayFacts.trips` in
      `terraform/module/meal-planner/openapi.yaml`; `make api-types`;
      `ShoppingTrip` from the generated types in `src/lib/engine/types.ts`;
      `engineFacts()` in `src/lib/stores/plan.svelte.ts` passes trips, and the
      untyped-trips check goes.
  - Tests first: the route test requires the new routes; a schema test that
    the imported `TripInput` has `status` limited to `planned` and `sections`
    of `ShopSection`; `engineFacts()` passes trips through.
- [x] **4. Builder and trip events.** `factsBuilder()` gains `trip()` (name,
      `at`, sections defaulting to all, status defaulting to `planned`);
      `src/lib/engine/events.ts` adds covering-trip events at rank 1.
  - Tests first: a trip is an event for an ingredient in a covered section
    that has another event, and not for one in an uncovered section or one
    with no other event; a trip at 18:30 comes after a manual change and
    before a mealtime at 18:30; trips at one time sort by ID; purchases still
    give no events (pins phase 8).
- [x] **5. Windows and list quantities.** In `src/lib/engine/walk.ts`: each
      planned covering trip's window to the next covering trip, the peak
      net outflow, `listQuantity`, the contribution to the balance, the
      `trip` timeline entry, and `plan.shoppingLists` with an entry per trip.
  - Tests first:
    - the brief's beans example: 1 can in stock, needs of 3 and 2 cans, a
      Pantry trip on 1 Jan 10:00 and the next on 3 Jan, gives a list of 4
      and no shortfall
    - a window stops at the next trip covering the section, but not at one
      that doesn't: Frozen peas needed on 2 Jan and 4 Jan stay on the 1 Jan
      trip when a 3 Jan "No freezer" trip covers everything but Frozen
    - a second covering trip splits the list between the two
    - a manual add inside the window reduces the list; a manual remove
      increases it
    - a stock surplus gives no line, and differences under `EPSILON` give
      none
    - a mealtime before the first covering trip still has a shortfall, and
      one after it doesn't
    - an ingredient no trip covers keeps its shortfall
    - a trip and a mealtime at the same time: the trip supplies it
    - two trips at the same time: the first by ID lists nothing
    - a past planned trip is still assumed to buy its list
    - a `done` trip is treated as planned (pins phase 8)
    - last-minute changes: a mealtime added before a trip changes its list;
      one moved past the next trip shifts the need to that trip
    - every trip has a list, empty when there's nothing to buy; lines are in
      ingredient order
    - timeline entries for contributing trips, with `assumed: true`, and
      none for a trip with nothing to buy
- [x] **6. Trip warnings.** `outside-holiday-dates` with `tripId`, in the
      existing order; no `trip-not-finished`.
  - Tests first: a trip the day after `endDate` warns and still counts; one
    inside the dates doesn't; a past planned trip gives no
    `trip-not-finished` (pins phase 8); output order is deterministic.
- [x] **7. Deploy to test.** The agent runs `make deploy-test`; then the trip
      routes return `401` without a token.
- [x] **8. PR and review.** Open the PR; Codex loop.

## PR 7.2: Trips UI

- [ ] **9. `mutate()` trips.** The `trips` kind in
      `src/lib/stores/holiday.svelte.ts`, on the `trips` paths, with `trips`
      in the i18n item names; the mock API in `tests/e2e/mock-api.ts` handles
      trip `PUT` and `DELETE`.
  - Tests first: create, update with `expectedVersion`, delete and conflict
    through `mutate()`; the plan re-derives with the optimistic trip and its
    list.
- [ ] **10. Shared sheet.** `src/lib/components/Sheet.svelte`, extracted from
      `StockChangeSheet.svelte`, which then uses it.
  - Tests first: `Sheet` component tests for `showModal()`, Escape, focus
    return and the title; the existing `StockChangeSheet` tests pass
    unchanged.
- [ ] **11. Trip sheet.** `src/lib/components/TripSheet.svelte` and a pure
      `trip-draft.ts`: the fields, *All* and *None*, the defaults, the checks,
      save and delete.
  - Tests first: draft tests for the next whole hour from a given now (and
    from exactly on the hour), a `?new=` time overriding it, the empty-name
    and no-section errors, sections sent in `SHOP_SECTIONS` order and
    `status` `planned`; component tests for all sections ticked by default,
    *None* then one section, edit sending the opened version, and the delete
    confirm.
- [ ] **12. Trips list.** `/holidays/[holidayId]/trips` with a pure
      `trip-rows.ts`: the rows, the *Now* marker, **Add trip**, `?new=` and
      `?edit=`, and the empty state; Trips enabled in `HolidayNav.svelte`,
      and the layout's `current` for both trip routes.
  - Tests first: row order and text (sections "All sections" or named, list
    size with "1 item" and "Nothing to buy"); the *Now* marker's place;
    `?new=` and `?edit=` open the sheet, an unknown ID is ignored, and the
    parameter is cleared; the nav test for an enabled Trips link.
- [ ] **13. Trip page.** `/holidays/[holidayId]/trips/[tripId]` with a pure
      `shopping-list.ts` grouping lines by section: the header, the grouped
      list, the empty and not-found states.
  - Tests first: lines grouped in `SHOP_SECTIONS` order, empty sections left
    out; "Cereal · box" and "Cereal · kg" side by side; quantities in the
    display format with units; the header's sections; "Nothing to buy on
    this trip"; "Can't find this trip".
- [ ] **14. Planner trip markers.** `planner-grid.ts` gives each day its trips
      and adds outside trips to `outside`; `PlannerGrid.svelte` shows them in
      the row headers and the phone list.
  - Tests first: trips on their day in time order; a trip outside the dates
    is listed as outside; the marker's link and accessible name; the phone
    layout shows it too.
- [ ] **15. Stock history trip entries.** `StockHistory.svelte` names the
      trip and links to its page.
  - Tests first: "Big shop (planned)" with its link, its change and the
    balance after.
- [ ] **16. Add a trip before this.** A pure helper for the prefilled time and
      the action on upcoming cards in `ShortfallList.svelte`.
  - Tests first: 18:30 gives 16:30 the same day; 01:00 gives 00:00 the same
    day; the link's `?new=`; no action on past cards.
- [ ] **17. Overview upcoming trips and warning links.** An
      `UpcomingTrips.svelte` section on the Overview page, replacing the trips
      part of the placeholder; `WarningList.svelte` links a trip's
      `outside-holiday-dates`.
  - Tests first: the next three trips at or after now, in order, with links
    and list sizes; a trip at exactly now is upcoming; the empty state; the
    warning's text and `?edit=` link.
- [ ] **18. DESIGN.md.** §5.2 gains the trip checks and the `planned`-only
      status; §7.2 the trips list's `?new=` and `?edit=`; §7.4 the planner's
      trip markers in the row headers, the read-only trip page, history trip
      entries, and Overview's upcoming trips; §3.1 or §3.5 notes that trips
      with nothing to buy leave no timeline entry, and that only ingredients
      with another event get trip events.
  - Tests first: none (docs); markdownlint and cSpell pass.
- [ ] **19. E2E.** With the mocked API, at a Pixel 7 viewport:
  - with 1 can of Beans in stock and dinners needing 3 and 2 cans, Overview
    shows a shortfall card; **Add a trip before this** opens the sheet
    prefilled 2 hours before the first dinner; saving it removes the card and
    drops the badge
  - the trip page lists "Beans 4 can" under Pantry
  - adding a second trip between the two dinners splits the list: 2 cans on
    the first, 2 on the second
  - a trip covering only Bakery and Dairy doesn't take Frozen items off the
    first trip's list
  - the planner shows both trips as markers that open their trip pages
    (desktop)
  - axe on the trips list, the open trip sheet, the trip page and Overview,
    at Pixel 7 and desktop, and on the planner with markers at desktop
- [ ] **20. Seed.** `make seed-test` adds the two trips above, in
      `scripts/seed-test.jq`, with enough random digits for their IDs.
- [ ] **21. Verify in test (human).** The agent runs `make deploy-test` and
      `make seed-test`; the human checks the "You can" list on a phone.
- [ ] **22. PR and review.** Open the PR; Codex loop.
