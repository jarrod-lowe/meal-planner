# Ingredient lifetimes

**Goal:** record how long an ingredient keeps, and say when stock may have
gone off or should be used soon, without blocking or changing anything the
plan already works out. It replaces the "Ingredient lifetimes" TODO, with the
advisory design (option A) from the
[proposal](https://claude.ai/artifact/Q3uwh4r9k1sQdQJUdit4P7). Good through
dates and fresh windows stay in TODOs.md.

You can:

- give an ingredient a keep time in the ingredient form ("Keeps for 3 days
  after buying"), or leave it blank for things that keep
- open the stock page and see an ingredient's stock split by when it may go
  off, with a *May be off* pill and a **Throw out** button for stale stock
- open a planned trip and see when part of a line would go off before it's
  used ("3 head is for Wed–Fri, past its 3 days")
- buy ahead and see whether a later trip's share would go off, and from when
  it would be fresh ("Fresh if bought Tue 29 or later"); the **Got it**
  sheet's picks say how much would go off
- open a cooking view and see "May have gone off 2 days ago" on lines using
  stale stock, *Use soon* with "May go off in 2 days" on lines using stock
  with 3 days or less left, and a *Use soon* list of other stock near its
  date
- see a *Going off* section on the Overview, with a suggested window for a
  shopping trip that keeps the food fresh and an **Add a trip** button, and
  a note of stock that goes off unused
- see upcoming mealtimes that use stale stock count toward the alerts badge
- set and read keep times, batches and stale uses through the MCP tools

This is not a numbered phase in
[IMPLEMENTATION_PLAN.md](IMPLEMENTATION_PLAN.md). It's three PRs, one at a
time, on the branches `ingredient-lifetimes`, `ingredient-lifetimes-shop-cook`
and `ingredient-lifetimes-overview`, each from `main` after the last merges.

## Decisions

- **Advice only.** Freshness never changes shopping lists, balances,
  shortfalls or what a mealtime takes. Stale stock still counts as stock.
- **Keep time:** `Ingredient.keepsDays`, an optional whole number from 0 to
  365. Absent means it keeps. It's on the shared catalogue, so it carries to
  every holiday. No defaults by shop section.
- **Calendar days:** stock added on date D with `keepsDays` N is good through
  the end of D + N, and *off from* D + N + 1. Times of day play no part.
- **Batches:** each addition of an ingredient with a keep time (a manual add,
  a recorded purchase, or a planned trip's contribution) starts a batch. Uses
  and removals take from the oldest batch first (by `at`, then the walk's
  event order). Batches always add up to the existing balance.
  - A planned trip's batch is `assumed` when the trip entry is.
  - Ingredients without a keep time get no batches.
- **Stale use:** a mealtime taking from a batch on or after its off-from
  date. A manual removal from stale stock isn't one: it's usually throwing
  it out.
- **Goes off unused:** a batch with stock left at the end of its good through
  date, when that date is within the holiday's dates.
- **Days left,** from a mealtime's (or now's) date to a batch's off-from date,
  with one helper and strings in `en.ts`:

  | Days left | Text                          | Use soon |
  | --------- | ----------------------------- | -------- |
  | under 0   | May have gone off N days ago  | n/a      |
  | 0         | May have gone off today       | n/a      |
  | 1         | May go off tomorrow           | yes      |
  | 2 to 3    | May go off in N days          | yes      |
  | over 3    | nothing                       | no       |

  "1 day ago" is singular. `USE_SOON_DAYS = 3` is one constant.
- **The cooking view never states the keep time,** only the days left or
  passed. A line taking from several batches shows the oldest's.
- **Alerts badge:** one count per upcoming mealtime with a stale use, like
  shortfall cards. Past stale uses and goes-off-unused don't count.
- **Buy-ahead cue:** for an ingredient with a keep time, a later trip's label
  drops the 7-day "in N days" warning and warns only when that later trip's
  share would be used after this trip's stock is off. Without a keep time,
  the 7-day cue stays.
- **Suggested trip window** for a run of stale uses from one batch: from the
  last stale use's date less `keepsDays` (at 00:00), to the first stale use's
  time. When that's empty, one trip can't keep them all fresh: the card says
  so and suggests a trip before the first one, as *Add a trip before this*
  does. **Add a trip** opens the trips sheet at the window's start (no
  earlier than the next whole hour after now), covering only the
  ingredient's section. `?new=` gains `sections=`.
- **Throw out** opens the existing remove sheet, prefilled with the stale
  quantity, now, and the note "Thrown out: may have gone off". It's an
  ordinary manual removal.

## Checklist

### PR 1: "Record how long ingredients keep"

- [x] **1. Keep time in the API.** `openapi.yaml` gains optional
  `keepsDays` (integer, 0–365) on `Ingredient`; `make api-types`. Go model
  and validation accept and store it; absent stays absent.
  - Tests first: `backend/internal/validate` rejects −1, 366 and 1.5, and
    accepts 0, 365 and absent; `backend/cmd/catalogue/handler_test.go`
    round-trips it and keeps an ingredient without it unchanged.
- [x] **2. Ingredient form.** `IngredientForm.svelte` and
  `ingredient-fields.ts`: a "Keeps for" number field with "days after
  buying" and the hint "Leave blank for things that keep, such as tins or
  pasta." Blank sends no `keepsDays`.
  - Tests first, in `ingredient-fields.test.ts` and
    `IngredientForm.svelte.test.ts`: blank, 0 and 3 save as expected; 1.5 and
    −1 are refused with a message; editing keeps an existing value; leaving
    with a changed value asks first.
  - A PUT without `keepsDays` clears it, so MCP's `update_ingredient`
    (`backend/mcp/src/ingredients.ts`) keeps the stored value until item 17
    lets it be set, with a test in `ingredients.test.ts`.
- [x] **3. Date helper in the engine.** A pure `addDays(date, n)` and
  `daysBetween(a, b)` on `LocalDate` in `src/lib/engine/`, with no date
  library.
  - Tests first: across month ends, the year end and 29 Feb.
- [x] **4. Batch walk.** `src/lib/engine/`: a second pass per ingredient with
  a keep time over the sorted events, giving `plan.batches`
  (`Map<ingredientId, Batch[]>`, each with its source, `at`, `goodThrough`,
  `offFrom`, `quantity`, `assumed` and `takes`), `plan.staleUses` (sorted
  like shortfalls, with `past`) and `plan.goesOff`.
  - Tests first, in a new `src/lib/engine/freshness.test.ts`: oldest first
    across two batches; a stale use's quantity is only the stale part; a
    removal takes the oldest and makes no stale use; a short mealtime takes
    only what's there; a planned trip's batch is assumed and moves with the
    trip; a done trip's batch is only what was recorded; an ingredient with
    no keep time has no batches; goes-off-unused inside and outside the
    holiday's dates.
  - Property test in `properties.test.ts`: after every event, the batches'
    remaining quantities sum to the stock balance.
  - `plan.bench.ts`: half the ingredients with a keep time stay under the
    30 ms target.
- [x] **5. Days-left text.** `src/lib/plan/freshness.ts`:
  `daysLeftText(offFrom, date)` and `isUseSoon`, strings in `en.ts`.
  - Tests first: each row of the table above, and the singular forms.
- [x] **6. Stock page.** `stock-rows.ts` and `StockNow.svelte`: a row splits
  into batches only when their dates differ ("1 l may be off · 2 l good
  through Sun 3 Jan"); stale stock gets the *May be off: 1 l* pill; **Throw
  out** opens `StockChangeSheet.svelte` prefilled.
  - Tests first, in `stock-rows.test.ts` and `StockNow.svelte.test.ts`: one
    batch gives one line; two dates give two parts; the pill's text; Throw
    out's prefilled quantity, time and note; an ingredient with no keep time
    is unchanged.
- [x] **7. Docs.** PROJECT_BRIEF.md: drop the "Expiry or perishability
  tracking" non-goal, and add keep time, batch and good through to
  Ingredient and Stock. DESIGN.md §2, §3 (batch walk and outputs) and §7.4
  (ingredient form, Stock). Seed data: a few keep times in
  `scripts/seed-catalogue.json`. Check markdownlint and cSpell.
- [x] **8. Verify.** `make test`, `make test-e2e`, `make deploy-test`, then
  the stock and ingredient items of "You can" on a phone-sized window, in
  light and dark mode. Open the PR.

### PR 2: "Say what goes off when shopping and cooking"

- [x] **9. Window uses.** `later-needs.ts`: for each later trip's need, the
  dates of the mealtimes in its window, so a label can say whether this
  trip's stock would be off by then and the first date it would be fresh
  ("Fresh if bought Tue 29 or later").
  - Tests first: inside and past the keep time; no keep time keeps the
    7-day cue; across a month end.
- [x] **10. Shopping mode.** `shopping-list.ts` and `TripPage.svelte`: a line
  whose own list has stale uses gets a warning bar and "3 head is for
  Wed–Fri, past its 3 days" in its box; later-need labels use item 9.
  - Tests first, in `shopping-list.test.ts` and `TripPage.svelte.test.ts`:
    the line text for one day and a run of days; a line with no stale use is
    unchanged; a done trip shows none.
- [x] **11. Got it sheet.** `purchase-draft.ts` and `PurchaseSheet.svelte`:
  each pick that would go off says how much and by when ("3 l would be past
  its 4 days by Thu"), from the draft plan's stale uses.
  - Tests first: a pick within the keep time has no warning; one past it
    gives the stale quantity; the text follows a typed amount.
- [x] **12. Cooking view.** `cooking.ts` and `CookingView.svelte`: each line
  gets the days left of the oldest batch it takes from; stale lines get the
  warning bar and "May have gone off 2 days ago"; use-soon lines get *Use
  soon* and "May go off in 2 days". Under the ingredients, a *Use soon* list
  of other ingredients in stock at the mealtime with a batch off within 3
  days, or already off, each with its quantity and text.
  - Tests first, in `cooking.test.ts` and `CookingView.svelte.test.ts`:
    stale, today, tomorrow, 3 days and 4 days; a line from two batches uses
    the oldest; the list leaves out the recipe's own ingredients and those
    with nothing in stock; the keep time is never shown; a line's checkbox
    is named with its freshness text.
- [x] **13. Docs.** DESIGN.md §7.4, *Shopping mode* and *Cooking view*.
- [x] **14. Verify** as item 8, for the shopping and cooking items. Open
  the PR.

### PR 3: "Warn about food going off"

- [x] **15. Overview.** A *Going off* section after *Shortfalls*: one card per
  run of upcoming stale uses from one batch, naming the meals, the quantity
  and the days, with the suggested window and **Add a trip**; then a closed
  "Goes off unused (N)" `<details>`. `TripList` reads `sections=` with
  `?new=`.
  - Tests first: the window for one and several stale uses; the empty-window
    message; the prefilled time and sections; past stale uses left out.
- [x] **16. Alerts badge.** `alerts.ts` counts upcoming mealtimes with stale
  uses.
  - Tests first, in `alerts.test.ts`: one per mealtime; past ones and
    goes-off-unused don't count.
- [x] **17. MCP.** `backend/mcp/src`: `create_ingredient` and
  `update_ingredient` take `keepsDays` (null clears it); `search_catalogue`
  and `get_recipe` show it; `get_stock` gives each ingredient's batches with
  their good through dates; `get_shortfalls` adds stale uses. Server
  instructions explain keep times.
  - Tests first, in the matching `*.test.ts`: each field in and out, and
    clearing.
- [x] **18. Docs.** DESIGN.md §7.4 *Overview*, MCP.md; remove the original
  entry's remains from TODOs.md if any. Check markdownlint and cSpell.
- [x] **19. Verify** as item 8, including the MCP items through the test
  server. Open the PR.
