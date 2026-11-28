# Phase 8: Shopping mode 📱

**Goal:** shop a trip on your phone, put what you buy into stock, and finish
the trip, from the final slice of the planning engine: recorded purchases,
`done` trips, extra purchases and the `trip-not-finished` warning.

You can:

- tap **Got it** on a list line, adjust the quantity, and have it go into stock
- add things that weren't on the list
- fix or undo a line you ticked by mistake
- shop the same trip as a friend without clashing
- tap **Finish trip** and see what wasn't bought, and which shortfalls that
  causes
- reopen a finished trip
- get a reminder about trips whose time has passed but haven't been finished

At the end of this phase, everything in the brief works. The fast-check
property test and the other hardening items stay in phase 9.

Source: [IMPLEMENTATION_PLAN.md](IMPLEMENTATION_PLAN.md), phase 8. Design
references: DESIGN §1 (IDs, `EPSILON`), §2.2 (`ShoppingTrip`, `StockChange`,
`Purchase`), §2.3 ("happened" is explicit, no cascading deletes), §3.1
(`ShoppingListLine`, `StockEntry`), §3.2 (`purchase.tripId`), §3.4 (extra
purchases), §3.5 (extra purchase, covering trip `done` and `planned`, the
corner-dairy example), §3.6 (`trip-not-finished`), §4 (stock change items),
§5.1–5.3 (the already-exists retry rule), §7.3 (`mutate()`), §7.4 (shopping
mode, stock, overview), §7.6, §10 (engine and component tests).

This phase is stacked on phase 7.2. It's rebased onto `main` once that merges.

## Decisions

These follow DESIGN, or settle what it leaves open. Where the recommended
answer to an [open question](#open-questions-for-the-human) is assumed, the
decision says so; the plan changes if the human answers differently.

- **Purchases on the wire** (assumes question 1): `openapi.yaml` gains
  `ManualStockChange` and `Purchase`, and `StockChange` becomes a `oneOf` of
  the two. `StockChangeInput` does the same with `ManualStockChangeInput` and
  `PurchaseInput`. The two `kind` enums don't overlap (`add`/`remove`, and
  `purchase`), so exactly one branch matches, with no `discriminator`.
  - `PurchaseInput` is `{ kind: 'purchase', tripId, ingredientId, quantity,
    version }`, all required. A purchase has no `at` and no `note` (§2.2).
  - The engine's hand-written `Purchase` goes; it takes both types from the
    generated ones, as it does trips.
  - The Terraform `nullable` rewrite must leave the `oneOf` schemas alone; a
    `terraform test` pins that.
- **Go model:** one `StockChange` struct, as now, with `TripID`
  (`tripId,omitempty`) added and `At` made `omitempty`, since Go has no tagged
  unions. `StockChangeKinds` becomes `add`, `remove` and `purchase`.
- **Validation** in the Lambda, by kind:
  - `add` and `remove`: as now (a real `at`, an optional note), and no
    `tripId` ("tripId is only for purchases").
  - `purchase`: `tripId` and `ingredientId` UUIDs, a finite `quantity` over
    0, and no `at` or `note` ("a purchase takes its trip's time"). Whether
    the trip exists isn't checked (§5.2): the engine ignores orphans.
  - **Fixed on update:** `kind` as now, and for a purchase `tripId` too
    (assumes question 2), through `store.Put`'s fixed attributes: `400
    validation` ("a purchase's trip can't be changed").
- **Trip status:** `TripInput.status` takes `planned` or `done`, in the
  schema and the Lambda. Finishing and reopening are ordinary trip `PUT`s
  with the version the page shows, so a stale one conflicts as any edit does.
- **IAM:** none to change (§6). Purchases are `STOCK#` items like any stock
  change.
- **Engine, events** (§3.4):
  - Purchases are summed per trip and ingredient before the walk. A purchase
    whose trip doesn't exist is ignored (§3.2), with no warning of its own.
  - A purchase whose ingredient is missing from the catalogue is skipped, with
    `missing-ingredient` and its `stockChangeId` (§3.2's "same as above").
    Soft-deleted ingredients are used normally.
  - A recorded purchase gives its ingredient an event, so an ingredient that
    is only bought (and never needed) gets a timeline and covering trips.
  - A covering trip's event carries its `recorded` quantity. A trip that
    doesn't cover the section but has purchases of the ingredient is an
    **extra purchase** event at rank 1, sorted with trips by ID.
- **Engine, walk** (§3.5):
  - **Planned covering trip:** the window and `listQuantity` as in phase 7,
    with an extra purchase inside the window reducing the outflow by what was
    recorded (and not ending the window). It contributes `max(listQuantity,
    recorded)`.
  - **Done covering trip:** `listQuantity` is still computed from the balance,
    for the line, but only `recorded` moves stock.
  - **Extra purchase:** adds exactly `recorded`, whether the trip is planned
    or done.
  - **Lines:** emitted when either quantity is over `EPSILON`; an extra
    purchase's line is `{ listQuantity: 0, recordedQuantity }`. One line per
    ingredient per trip, in ingredient order.
  - **Timeline entries:** one per trip event that moves stock (over
    `EPSILON`), as in phase 7. `assumed` is true only for a planned covering
    trip whose contribution is more than what was recorded; extra purchases
    and `done` trips are never assumed (assumes question 3).
- **`trip-not-finished`:** once per trip that is `planned` and at < now,
  whether or not anything is recorded. It doesn't change how the trip is
  walked (§2.3). It's in the existing warning order, after the others' codes
  as `compareWarnings` already has it.
- **Writes and retries:** purchases go through `mutate()` as `stockChanges`
  with client-made UUIDv7 IDs. A retried create that meets `already-exists`
  is saved when the stored purchase matches (§5.3, `MutationQueue`), so a
  flaky network can't record a purchase twice.
  - `Fields<'stockChanges'>` becomes a distributive `Omit` over the union,
    so a purchase's fields need `tripId` and can't take `at`.
- **Concurrent shoppers:** each **Got it** creates its own purchase item, so
  two people ticking different lines never write the same item and never
  conflict. Two people ticking the same line both count; the line shows the
  sum and either can fix it (question 4). Editing one purchase from two
  phones, or finishing a trip a friend has just finished, gets the usual
  `409` toast with **Refresh holiday**. Refresh-to-see stays the model
  (brief, non-goals): the trip page shows others' ticks after a focus
  refetch or **Refresh**, and **Finish trip** refetches first (question 6).
- **Trip page, shopping mode** (`/trips/[tripId]`, phone-first, 44 px
  targets, works from the loaded store):
  - **Header:** as now, plus **Finish trip** (planned) or **Reopen trip**
    (done), and a *Finished* status for a done trip.
  - **Unrecorded line:** the name, "4 can", and a large **Got it** button
    named "Got it: Beans".
  - **Recorded line:** a tick (`aria-hidden`) and "Got 4 can"; "Got 2 of 4
    can" when short of the list; "Got 1 can, not on the list" for a line with
    no list quantity. Tapping it opens the line's sheet (question 4).
  - **Pending write:** a small spinner on the line, with `aria-busy`, and its
    **Got it** disabled until the write settles, so a double tap can't make
    two purchases.
  - **Done trip:** read-only (assumes question 5). Each line shows what was
    planned and what was got; a line with nothing recorded says "Not
    bought".
- **Got it sheet** (`PurchaseSheet.svelte`, on `Sheet.svelte`):
  - The quantity is prefilled with `listQuantity − recordedQuantity`, in the
    display format, with the unit beside it, and **−** and **+** buttons that
    step by 1. **−** is disabled at 1 or less, so the quantity stays > 0;
    other amounts are typed.
  - **Save** is one `PUT` of a new purchase (version 0). Toasts name the
    ingredient.
  - Editing a purchase sends the version the sheet was opened at, and
    **Remove** deletes it without a confirm, since it's easy to redo.
- **Add something else:** a button under the list opens the sheet with the
  shared ingredient picker first, then the quantity (prefilled 1). Any
  ingredient can be picked; one the trip doesn't cover becomes an extra
  purchase, and one already on the list adds to that line.
- **Finish trip** (assumes question 6):
  - When every line is bought in full, it's one `PUT` with `status: 'done'`.
  - Otherwise a sheet, "Finish Big shop?", lists each line still short
    ("Beans: 2 can not bought") and the upcoming shortfall cards that
    finishing would create, from a pure `finish-summary.ts` that plans the
    facts with the trip `done` and compares the two plans. It says "3 items
    not bought; this creates 2 shortfalls", then **Finish trip** and
    **Keep shopping**.
  - A trip can be finished before its time.
  - **Reopen trip** is one `PUT` with `status: 'planned'`, without a confirm.
- **Trip sheet keeps the status:** `trip-draft.ts` sends the trip's stored
  status when editing (and `planned` for a new trip), so editing a finished
  trip's name or time doesn't reopen it.
- **Deleting a trip with purchases:** the confirm says so ("Delete Big shop?
  Its 3 recorded purchases will stop counting."). Nothing cascades (§2.3).
- **Purchases elsewhere in the UI:** `?change=` on the stock routes ignores a
  purchase's ID, as it does an unknown one, since the stock-change sheet is
  for manual changes. Stock history shows purchases only through their
  trip's entry, as now.
- **Unfinished trips** (assumes question 7):
  - **Warning:** `trip-not-finished` in the warnings list reads "Big shop's
    time has passed. Finish it, or move it if it hasn't happened." and links
    to the trip page. It counts toward the alerts badge, like every warning.
  - **Banner:** on both stock routes, while any `trip-not-finished` warning
    exists: "Stock includes what Big shop is planned to buy. Finish it to
    count only what was bought.", naming each trip with a link to its page.
- **Overview, next 48 hours** (assumes question 8): replaces the
  placeholder. A pure `next-48-hours.ts` lists mealtimes and trips at or after
  now and before the same wall-clock time two days on, in event order (a trip
  before a mealtime at the same time). A mealtime row shows the time, the
  meal's name (linking to its editor), the recipe or *No recipe yet*, the
  servings and the shortfall mark from the planner; a trip row shows the
  time, the name (linking to the trip page), and the list size. With none, it
  says "Nothing in the next 48 hours". *Upcoming trips* stays.
- **Seed** (assumes question 9): `make seed-test` records purchases on Big
  shop, which stays `planned`: two lines got in full, one got short, and one
  extra purchase from outside the list. The transaction stays under 100
  items.

## PR 8.1: Purchases API and engine purchases

- [x] **1. Purchase model and validation.** `StockChangePurchase`,
      `TripID` and an `omitempty` `At` on `StockChange` and
      `StockChangeInput` in `backend/internal/model`; `validate.StockChangeInput`
      by kind; `validate.TripInput` accepting `done`.
  - Tests first: table-driven checks for a valid purchase; a purchase with an
    `at`, a note, no `tripId` or a bad one; a manual change with a `tripId`;
    quantity 0, negative and non-finite; `status` `planned` and `done` pass,
    unknown fails; JSON round trips of a purchase (no `at`, no `note`) and of
    a manual change (no `tripId`).
- [x] **2. Purchase routes.** `putStockChange` in
      `backend/cmd/holidays/handler.go` stores purchases, with `kind` and
      `tripId` fixed on update; `putTrip` stores `done`.
  - Tests first, with the fake store: create, update and delete a purchase;
    changing a purchase's `tripId` or kind is `400`; a manual change can't
    become a purchase; a stale purchase update is `409` with `current`;
    finishing and reopening a trip; a store test, against DynamoDB Local,
    that a purchase round-trips and a loaded holiday includes it, and that a
    changed `tripId` fails the condition as a fixed attribute.
- [ ] **3. OpenAPI and the engine's types.** `ManualStockChange`, `Purchase`,
      the `oneOf` `StockChange`, the inputs and `TripInput.status` in
      `terraform/module/meal-planner/openapi.yaml`; `make api-types`;
      `src/lib/engine/types.ts` takes `Purchase` from the generated types;
      `Fields` in `src/lib/stores/holiday.svelte.ts` distributes over the
      union.
  - Tests first: the schema test that `StockChangeInput` is the union, with a
    purchase needing `tripId` and taking no `at`, and that `TripInput.status`
    takes `done`; a `terraform test` in
    `terraform/module/meal-planner/tests/` that the imported model keeps both
    `oneOf` branches; a type test that a purchase's `Fields` rejects `at`.
- [ ] **4. Builder and purchase events.** `factsBuilder()` gains
      `purchase()` (trip, ingredient, quantity); `src/lib/engine/events.ts`
      sums purchases per trip and ingredient, carries `recorded` on covering
      trip events, and adds extra purchase events.
  - Tests first: a purchase gives its ingredient events, with its covering
    trips; two purchases on one trip are summed; a purchase on a trip that
    doesn't cover the section is an extra purchase at rank 1, sorted with
    trips by ID; a purchase of a deleted trip gives nothing; one of a missing
    ingredient gives nothing; one of a soft-deleted ingredient counts.
    Phase 7's "purchases give no events" test is replaced.
- [ ] **5. Recorded purchases in the walk.** `src/lib/engine/walk.ts` and
      `src/lib/engine/plan.ts`: planned trips contribute `max(list,
      recorded)`, done trips only `recorded`, extra purchases exactly
      `recorded`; lines with `recordedQuantity`; `assumed` on timeline
      entries.
  - Tests first:
    - planned: recorded above the list counts at once; recorded below it is
      still assumed made up, with no shortfall
    - done: only recorded counts; an item not bought gives a shortfall before
      the next covering trip, and the line keeps its list quantity
    - extra purchases: the §3.5 corner-dairy example gives P1 a list of 9 and
      no shortfall, whether C is planned or done; nothing beyond the recorded
      quantity is assumed; the line is `{ 0, recorded }`
    - an extra purchase doesn't end an earlier trip's window
    - a done trip with nothing recorded and nothing needed has no line and no
      entry
    - `assumed`: true for a planned trip buying more than recorded, false
      once recorded covers the list, for a done trip and for an extra
      purchase
    - phase 7's "a `done` trip is treated as planned" test is replaced
- [ ] **6. Purchase warnings.** `trip-not-finished`, and `missing-ingredient`
      for a purchase, in `src/lib/engine/plan.ts`.
  - Tests first: a planned trip at < now warns, with or without purchases;
    one at exactly now doesn't; a done past trip doesn't; a purchase of a
    missing ingredient warns with its `stockChangeId`; a purchase of a deleted
    trip doesn't warn; output order is deterministic. Phase 7's
    "no `trip-not-finished`" test is replaced.
- [ ] **7. Deploy to test.** The agent runs `make deploy-test`; then the
      stock-change and trip routes still return `401` without a token.
- [ ] **8. PR and review.** Open the PR; Codex loop.

## PR 8.2: Shopping mode UI

- [ ] **9. `mutate()` purchases and trip status.** Purchases through the
      `stockChanges` kind, and trips with `status: 'done'`;
      `tests/e2e/mock-api.ts` stores purchases (with `kind` and `tripId`
      fixed) and done trips.
  - Tests first: create a purchase, and the plan re-derives with its
    recorded quantity; a create retried after a network error meets
    `already-exists`, matches, and is saved once; edit with
    `expectedVersion`; delete; finish and reopen a trip; a stale finish
    conflicts.
- [ ] **10. Trip sheet status and delete.** `trip-draft.ts` keeps the stored
      status; `TripSheet.svelte`'s delete confirm counts the trip's
      purchases.
  - Tests first: editing a done trip sends `done`; a new trip sends
    `planned`; the confirm with 0, 1 and 3 purchases ("1 recorded purchase").
- [ ] **11. Purchases on the stock routes.** `StockNow.svelte` and
      `StockHistory.svelte` ignore a purchase's ID in `?change=`, and narrow
      stock changes to manual ones wherever they read `at` or `note`.
  - Tests first: `?change=` with a purchase's ID opens nothing and clears the
    parameter; a manual change's ID still opens its sheet.
- [ ] **12. Shopping list rows.** `shopping-list.ts` gains each row's
      recorded state, its text ("Got 4 can", "Got 2 of 4 can", "Got 1 can,
      not on the list", "Not bought" on a done trip) and the row's purchases.
  - Tests first: each state and its text; a row's purchases in creation
    order; an extra purchase's row in its own section; quantities in the
    display format.
- [ ] **13. Got it sheet.** `src/lib/components/PurchaseSheet.svelte` and a
      pure `purchase-draft.ts`: the prefill, **−** and **+**, save, edit and
      remove.
  - Tests first: draft tests for the prefill (`listQuantity −
    recordedQuantity`, and 1 for something else), stepping, **−** disabled
    at 1 or less, a zero or empty quantity rejected, the `PUT` body (kind
    `purchase`, the trip, no `at`); component tests for save, editing with
    the opened version, and remove.
- [ ] **14. Trip page shopping mode.** `TripPage.svelte`: **Got it** on each
      unrecorded line, recorded lines opening the sheet, the per-line spinner
      and disabled **Got it** while a write is pending, and the read-only
      done trip.
  - Tests first: **Got it** opens the sheet prefilled; saving shows the tick
    and "Got 4 can"; a pending write shows the spinner, `aria-busy`, and a
    disabled button, and a second tap sends nothing; a recorded line opens
    its purchases; a done trip has no **Got it** and shows "Not bought";
    every target is at least 44 px.
- [ ] **15. Add something else.** The button and the picker step in
      `PurchaseSheet.svelte`.
  - Tests first: picking an uncovered ingredient records an extra purchase
    and its line appears; picking one on the list adds to its line; the
    picker's keyboard flow.
- [ ] **16. Finish and reopen.** `finish-summary.ts`, the summary sheet, and
      **Finish trip** and **Reopen trip** in `TripPage.svelte`; the holiday is
      refetched before the summary.
  - Tests first: summary tests for no lines short (finish at once), "3 items
    not bought; this creates 2 shortfalls", "1 item", a short line that
    creates no shortfall, and shortfalls counted per mealtime card; component
    tests for the refetch before the sheet, **Keep shopping** sending
    nothing, finish sending `done` with the shown version, and reopen.
- [ ] **17. Unfinished trips.** `WarningList.svelte` text and link for
      `trip-not-finished`; an `UnfinishedTripsBanner.svelte` on both stock
      routes.
  - Tests first: the warning's text and trip-page link; the banner with one
    and with two trips, each linked; no banner without the warning.
- [ ] **18. Next 48 hours.** A pure `next-48-hours.ts` and
      `Next48Hours.svelte` on the Overview page, replacing the placeholder.
  - Tests first: items from now to the same time two days on, the end
    excluded and now included; a trip before a mealtime at the same time;
    Dinner A and Dinner B in the planner's order; the rows' text, links and
    shortfall mark; across a month end; the empty state.
- [ ] **19. DESIGN.md.** §2.2 and §5.1 gain the purchase shape and the
      `oneOf`; §5.2 replaces the phase-gated kind and status lines with the
      purchase checks and fixed `tripId`; §3.1 or §3.5 the `assumed` rule;
      §7.2 the trip page; §7.4 shopping mode (line states, multiple purchases,
      the done trip, the summary's count and refetch, the status-keeping trip
      sheet), the stock banner and the next 48 hours; whatever the open
      questions settle differently from DESIGN.
  - Tests first: none (docs); markdownlint and cSpell pass.
- [ ] **20. E2E.** With the mocked API, at a Pixel 7 viewport:
  - shop a trip: **Got it** on two lines (one with the quantity lowered), add
    something else, finish with one item not bought, and see the summary,
    then the shortfall card on Overview and the badge go up
  - reopen the trip, and the shortfall goes again
  - fix a mistake: edit a recorded quantity, then remove a purchase
  - two browser contexts on one `MockApi` tick different lines of the same
    trip; after a refresh each sees both, with no conflict toast
  - a past unfinished trip shows the warning on Overview and the banner on
    Stock, and finishing it clears both
  - the next 48 hours lists a trip and a mealtime in order
  - axe on the trip page (planned and done), the open Got it sheet, the
    finish summary, Stock with the banner, and Overview, at Pixel 7 and
    desktop
- [ ] **21. Seed.** `scripts/seed-test.jq` records the purchases above on
      Big shop, with IDs after the trips'.
- [ ] **22. Verify in test (human).** The agent runs `make deploy-test` and
      `make seed-test`; the human checks the "You can" list on a phone, with
      a friend's phone or a second browser for the shared trip, and moves a
      trip into the past for the reminder.
- [ ] **23. PR and review.** Open the PR; Codex loop.

## Open questions for the human

1. **How should a purchase look on the wire?** DESIGN §2.2 has a union
   (`ManualStockChange | Purchase`), but the schema has one flat
   `StockChange` with a required `at`. **Recommended:** a `oneOf` of two
   schemas with non-overlapping `kind` enums, so the generated types are the
   union the engine already uses. The other way is one flat schema with an
   optional `at` and `tripId`, checked by kind in the Lambda, which is
   simpler for API Gateway but loses the typed union. If API Gateway's import
   rejects the `oneOf`, I'd stop and ask rather than switch.
2. **Can a purchase move to another trip?** DESIGN fixes only `kind`.
   **Recommended:** fix `tripId` too. The UI never moves one, and a purchase
   recorded on the wrong trip is removed and recorded again.
3. **What does `assumed` mean on a trip's timeline entry?** §3.1 says
   "assumed = planned trip", but an extra purchase, or a planned trip that has
   recorded its whole list, assumes nothing. **Recommended:** `assumed` only
   when a planned covering trip contributes more than was recorded, so
   history shows "Big shop (planned)" only while something is still assumed.
4. **How does a line with several purchases behave?** Two shoppers ticking
   the same line, or one shopper adding more, makes several purchases of one
   ingredient; DESIGN says tapping a line "edits or removes the purchase".
   **Recommended:** the line shows their sum, and tapping it opens a sheet
   listing each purchase (its quantity and who recorded it), each editable or
   removable, plus **Got more**. Nothing merges, so two phones never write
   the same item.
5. **Can a finished trip's purchases be changed?** DESIGN is silent.
   **Recommended:** no; a done trip's page is read-only, and **Reopen trip**
   lets you fix it. This keeps "finished" meaning "what we bought is final".
6. **What does the finish summary count, and is it fresh?** "3 items not
   bought; this creates 2 shortfalls" could count shortfall lines or
   mealtimes. **Recommended:** items are lines recorded short of their list;
   shortfalls are new upcoming shortfall cards (one per mealtime, like the
   badge), from planning with the trip done. The page refetches the holiday
   before showing it, so a friend's purchases count. With nothing short, it
   finishes without the summary.
7. **Where do "prompts for unfinished trips" go on Overview?**
   **Recommended:** in the warnings list, where `trip-not-finished` already
   lives and the badge counts it, worded as a prompt with a link to the trip
   page, rather than a second block that repeats it. The stock banner shows
   on both stock routes, not only `/stock`.
8. **What's in the next 48 hours?** **Recommended:** mealtimes and trips at
   or after now and before the same wall-clock time two days later, with no
   past items. Past unfinished trips are covered by question 7. *Upcoming
   trips* stays as its own section.
9. **How does the seed show the reminder?** The sample holiday starts 14
   days ahead, so no seeded trip is ever past. **Recommended:** seed
   purchases on the planned Big shop only, and the human moves a trip into
   the past to check the reminder. The other way is a seeded trip dated
   yesterday, which also gives an `outside-holiday-dates` warning.
