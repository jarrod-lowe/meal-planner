# Wider Plan page

**Goal:** on a wide screen the planner uses the whole window. The extra width
goes where it's needed, so a slot with parallel meals (Dinner A and Dinner B)
gets more room. It replaces the "Wider Plan page" TODO.

You can:

- open the plan in a window narrower than 90rem and see it exactly as before:
  a 64rem frame with equal slot columns
- open the plan on a window of 90rem or more and see it fill the window beside
  the sidebar, apart from the page padding, while the other holiday pages keep
  their 64rem measure
- see a slot with two meals on one day get twice the share of the extra width
  that a slot with one gets
- add or delete a parallel meal and see the columns re-balance
- resize the window at any width and never see the table or the page scroll
  sideways
- use the phone list of days below 48rem, unchanged

This is not a numbered phase in
[IMPLEMENTATION_PLAN.md](IMPLEMENTATION_PLAN.md). It's one PR on the branch
`wider-plan`.

## Decisions

- **Frame:** below 90rem, `HolidayFrame` is unchanged: every holiday page,
  the plan included, sits in a 64rem frame. From 90rem up, the `wide` frame
  has no `max-inline-size` (it was 84rem): it fills the window, inside the
  page's usual padding. Other holiday pages keep 64rem.
- **Sidebar and other content:** the 12rem nav sidebar stays. The highlight
  picker and the list of meals outside the holiday's dates spread with the
  grid.
- **Base width:** T0 is the table's width in the old 84rem frame: 84rem less
  the 12rem nav column and the 1rem grid gap, so 71rem. Up to T0, the date
  column is 6.5rem and the five slot columns are equal, as before.
- **Extra width:** past T0, only the extra (the table's width less T0) is
  shared by weight. A slot's weight is the most chips any one day has in that
  slot's cell, and at least 1. Each slot column is (T0 − 6.5rem) / 5 plus
  extra × w / W, where W is the sum of the weights. The widths change
  smoothly with the window, with no jump at any breakpoint.
- **Technique:** `.table-wrap` is a size container, and each `col` has a pure
  length width:
  `calc((min(S, 71rem) - 6.5rem) / 5 + max(0px, S - 71rem) * w / W)`, where S
  is `100cqi - 1px`: its width less the 1px the collapsed outer borders take.
  A column treats a `calc()` mixing a percentage and a length as auto, but
  `cqi` is a length. Checked in Chromium, Firefox and WebKit.
- **No sideways scroll:** the table has no minimum width; its columns and
  borders always sum to its container's width.
- **Changes:** the weights come from the grid, so they re-balance as soon as
  meals change, with no animation.
- **Unchanged:** the phone list of days, the chips' contents, joined bars, and
  the engine.
- **Top bar:** the app header keeps its 64rem centred measure on every page,
  even while the plan fills the window below it.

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
- [x] **5. Verify.** Run `make test`, `make test-e2e` and `make deploy-test`,
  then check the "You can" list in the test environment on a wide desktop
  window, a narrow desktop window and a phone-sized viewport, in light and
  dark mode. Use
  the test environment's MCP tools to set up parallel meals.
- [x] **6. Rework: no sideways scroll; unchanged below the old size; extra
  width weighted.** The first take (items 2 and 3) was rejected: it uncapped
  the frame from 48rem, weighted every width and scrolled the table sideways.
  - `PlannerGrid.svelte`: drop the table's minimum width and the 10rem chip
    minimum; `.table-wrap` becomes a size container and each slot `col` gets
    the length width in **Technique**.
  - `HolidayFrame.svelte`: back to 64rem below 90rem; from 90rem the `wide`
    frame has no cap.
  - Tests first: `PlannerGrid.svelte.test.ts` checks each `col`'s width
    against the formula and that the table has no minimum width;
    `planner-layout.test.ts` checks a 64rem frame and equal slot columns at
    1280px, the formula at 1440px and 2560px, no sideways scroll at 1024px
    and 1920px, and other holiday pages at 64rem. No uncapped viewport has
    equal columns: at 90rem (1440px) the table is already 75rem, past T0.
  - DESIGN.md's **Layout** and **Parallel meals** bullets follow.
