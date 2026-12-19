# Not getting an item on a shopping trip

**Goal:** while shopping, say that an item, or the rest of one, won't be got
on this trip, and see at once what that leaves short.

You can:

- in the **Got it** sheet, tap **Not getting it** (or **Not getting the
  rest** on a part-got line), having read which meals will be short without
  it
- see the line count as done: **To get** hides it, and **All** shows it at
  the end of its section, muted, as "Not getting" or "Got 1 of 2 loaf · not
  getting the rest"
- tap the line to change your mind with **Get it after all**
- see the shortfalls it causes straight away, on the Overview badge and
  cards: they're the reminder to scale the recipe down
- on another phone sharing the trip, see the same decision after a refresh
- at **Finish trip**, see "not bought" for undecided lines only, a line
  naming what you chose not to get, and every meal left short
- on a done trip, read "Not getting" on the line rather than "Not bought"
- through MCP, see the decision on a trip's shopping list

This is not a numbered phase in
[IMPLEMENTATION_PLAN.md](IMPLEMENTATION_PLAN.md). It's one PR on the branch
`todo-not-getting`. The design is section 5 of the
[options canvas](https://claude.ai/artifact/2bucpr5GRGXogut8N5H9XF), and the
TODO is "Shopping trip: Will not get option".

## Decisions

- **Term:** "not getting", in code `notGetting`. It's added to
  PROJECT_BRIEF.md's terms: a shopper's decision that an ingredient won't be
  got, or got any further, on one trip.
- **Engine:** an ingredient marked not getting on a planned trip counts as on
  a done trip, for that ingredient only: the trip contributes just what was
  recorded, not `max(list, recorded)` (`walk.ts`). Its list quantity is still
  worked out, for the line. On a done trip the mark changes nothing in the
  engine. Shortfalls follow from the existing planning. They stay in this
  trip's window: a later trip's list covers only its own window, so it
  doesn't make them up. (The first draft said a later list would grow; it
  can't.)
- **Shortfalls stay.** The mark never hides the shortfalls it causes.
- **Storage:** a new stock change kind, `notGetting`, with `tripId` and
  `ingredientId` and no quantity, at or note. It's its own record, so
  shoppers sharing a trip never conflict on the trip's version. Its ID is
  random, as other stock changes'. Two marks for the same trip and
  ingredient mean the same as one, and **Get it after all** deletes every one
  of them. Its kind and trip are fixed once stored, as a purchase's are. No
  migration: DynamoDB stores it beside purchases.
- **API:** `openapi.yaml` gets a `NotGetting` and `NotGettingInput` branch in
  the stock change `oneOf`, with its own kind enum, so exactly one branch
  matches. The Go model allows a zero quantity only for this kind, and
  validates it like a purchase otherwise.
- **Stock screens:** it isn't a change in quantity, so the Stock page's
  history and now views leave it out.
- **The Got it sheet** (`PurchaseSheet.svelte`, new mode): under **Got it**
  and a divider, a secondary **Not getting it** button, or **Not getting the
  rest** when some is recorded. Under it, a muted line, tied to the button by
  `aria-describedby`, says what it costs: "Without it, Dinner on Sat 26 Dec
  will be short.", "Without it, 2 meals will be short: …", or "Nothing will
  be short without it." The cost is worked out the way the finish summary
  is: planning with the mark, compared with the current plan. There's no
  confirm step; undo is one tap away.
- **The line:** a `notGetting` row state on a planned trip. It's muted on the
  shaded background used for got lines, with a dash, not a tick. **To get**
  hides it unless it was marked on this page (as kept got lines are), and
  **All** sinks it. Tapping it opens the sheet with "Not getting it on this
  trip." (or "Got 1 of 2 loaf; not getting the rest on this trip.") and
  **Get it after all**. Find by letter treats it as any other line.
- **Finish trip** (`finish-summary.ts`): items short and not marked are "not
  bought", as now. A line "You chose not to get Basmati rice and the rest of
  Sourdough bread." follows. Shortfalls list every meal left short. When
  every short line is marked, the summary still shows, as there are
  shortfalls.
- **Done trip:** a marked line says "Not getting" (or "Got 1 of 2 loaf · not
  getting the rest") instead of "Not bought" or "Got 1 of 2 loaf".
- **MCP:** `get_shopping_list` and `get_holiday_shopping` show the mark on a
  line. `get_stock_changes` lists marks as their own kind, so
  `delete_stock_change` can remove one. There's no new MCP tool to set one:
  like finishing, the shopper decides in the app.

## Checklist

### PR: not getting

- [x] **1. Engine.** The `notGetting` stock change in `src/lib/engine/`
  types, events and `walk.ts`.
  - Tests first: a planned trip with a mark contributes only what was
    recorded (none, or part), so a shortfall appears and a later trip's list
    doesn't make it up; what was bought ahead still counts; a mark on a
    done trip changes nothing; two marks equal one; a mark for another trip or ingredient
    changes nothing.
- [x] **2. API and backend.** `openapi.yaml`, `make api-types`, the Go model
  and validation, the mock API (`tests/e2e/mock-api.ts`) and the seed script
  if it lists kinds.
  - Tests first (Go, Terraform route tests): a `notGetting` change is stored
    and read back; it needs a trip and an ingredient, and takes no quantity,
    at or note; its kind and trip can't change.
- [x] **3. Shopping list and finish summary.** The `notGetting` row state
  and texts in `src/lib/plan/shopping-list.ts` (`arrangeRows` hides and sinks
  it), the cost helper, and `finish-summary.ts`.
  - Tests first: row state and texts on planned and done trips; To get, All
    and kept rows; the cost text for none, one and several meals; the finish
    summary's not bought, "chose not to get" and shortfalls.
- [x] **4. The Got it sheet and the trip page.** `PurchaseSheet.svelte`,
  `TripPage.svelte` and the store's write path: marking, the cost line, the
  muted row, **Get it after all**, and leaving marks out of the stock
  screens. Strings in `en.ts`.
  - Tests first (component tests): the button's text for an unrecorded and a
    part-got line; the cost line and its `aria-describedby`; marking writes
    one change and closes; the row afterwards; undo deletes every mark; To
    get keeps a line marked on this page until a selector changes; a done
    trip's texts; the stock screens leave marks out.
- [x] **5. MCP.** `backend/mcp/src` reads show the mark on a shopping line,
  and `get_stock_changes` lists marks.
  - Tests first, in the MCP package's tests.
- [x] **6. End-to-end.** In `tests/e2e/shopping.test.ts`: mark a line, see
  the cost, the row, the Overview badge, undo; part-got "not getting the
  rest"; finish with a marked line; axe with the sheet open.
- [x] **7. Docs.**
  - PROJECT_BRIEF.md: the term.
  - DESIGN.md: §2.2 data, the engine's done-trip rule, §7.4 shopping mode,
    the finish summary and the MCP section.
  - TODOs.md: remove "Shopping trip: Will not get option".
  - Check markdownlint and cSpell.
- [ ] **8. Verify.** Run `make test`, `make test-e2e` and
  `make deploy-test`, then check the "You can" list in the test environment
  on a phone-sized viewport, in light and dark mode, and through MCP.
