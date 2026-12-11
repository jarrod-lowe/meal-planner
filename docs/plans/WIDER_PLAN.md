# Wider Plan page

**Goal:** the planner uses the whole window on desktop. Its slot columns get
width where they need it, so a slot with parallel meals (Dinner A and Dinner
B) has room for them. It replaces the "Wider Plan page" TODO.

You can:

- open the plan on a wide screen and see it fill the window beside the
  sidebar, apart from the page padding, while the other holiday pages keep
  their 64rem measure
- see a slot with two meals on one day get about twice the width of a slot
  with one, with each chip at least 10rem wide
- add or delete a parallel meal and see the columns re-balance
- narrow the window until the columns don't fit and scroll the table sideways
  inside its own scroller, with the page itself never wider than the window
- use the phone list of days below 48rem, unchanged

This is not a numbered phase in
[IMPLEMENTATION_PLAN.md](IMPLEMENTATION_PLAN.md). It's one PR on the branch
`wider-plan`.

## Decisions

- **Frame:** from 48rem up (where the table shows), `HolidayFrame`'s `wide`
  frame has no `max-inline-size`: it fills the window, inside the page's usual
  padding. The 90rem / 84rem rule goes. Other holiday pages keep 64rem.
- **Sidebar and other content:** the 12rem nav sidebar stays. The highlight
  picker and the list of meals outside the holiday's dates spread with the
  grid.
- **Column minimums:** the date column stays 6.5rem. A slot's weight is the
  most chips any one day has in that slot's cell, and at least 1 (so a slot
  with no meals still gets one chip's width). Its minimum width is weight ×
  10rem, the chip minimum.
- **Spare width:** shared in proportion to the weights, so parallel chips stay
  about as wide as single chips elsewhere.
- **Overflow:** when the window is narrower than the date column plus the
  minimums, the table keeps its minimum width and scrolls sideways in its
  existing `.table-wrap`. The page doesn't scroll sideways.
- **Changes:** the weights come from the grid, so they re-balance as soon as
  meals change, with no animation.
- **Unchanged:** the phone list of days, the chips' contents, joined bars, and
  the engine.

## Checklist

### PR: "Wider Plan page"

- [x] **1. Slot weights.** `src/lib/components/planner-grid.ts`: a pure
  `slotWeights(grid)` (or a `weights` field on `plannerGrid`'s result) giving
  each slot in `MEAL_SLOTS` the most chips on one day in its cell, at least 1.
  - Tests first (`planner-grid.test.ts`): every slot is 1 with no meals; two
    meals in one dinner cell make dinner 2; a joined bar counts as one chip
    per day; a day where a bar's cell also holds another meal counts 2; only
    days within the holiday's dates count.
- [x] **2. Column widths.** `PlannerGrid.svelte` adds a `<colgroup>`: the
  date column 6.5rem, and each slot column a share of the rest proportional to
  its weight. The table's minimum width is 6.5rem plus the sum of weights ×
  10rem. Keep `table-layout: fixed`.
  - Tests first (`PlannerGrid.svelte.test.ts`): the `col` elements' widths and
    the table's minimum width follow the weights, and change when a parallel
    meal is added.
- [x] **3. Full-width frame.** `HolidayFrame.svelte`: the `wide` frame drops
  its cap from 48rem up; remove the 90rem rule.
  - Tests first (`tests/e2e/planner-layout.test.ts`): at 1920×1080 the planner
    table is wider than 84rem and the frame's right edge sits within the
    page padding of the window's; another holiday page stays 64rem wide; with
    two dinners on one day, the dinner column is about twice as wide as
    lunch; at 1024px wide with enough parallel meals, `.table-wrap` scrolls
    sideways and the document doesn't.
- [x] **4. Docs.**
  - DESIGN.md "Planner grid (`/plan`)": rewrite the **Layout** bullet for the
    full-width frame and the weighted columns. Update the **Parallel meals**
    bullet to say parallel meals widen their column.
  - TODOs.md: remove "Wider Plan page".
  - Check markdownlint and cSpell.
- [ ] **5. Verify.** Run `make test`, `make test-e2e` and `make deploy-test`,
  then check the "You can" list in the test environment on a wide desktop
  window, a narrow desktop window and a phone-sized viewport, in light and
  dark mode. Tune the 10rem chip minimum if chips look cramped or loose. Use
  the test environment's MCP tools to set up parallel meals.
