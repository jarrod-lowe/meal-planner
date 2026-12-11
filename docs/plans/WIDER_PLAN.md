# Wide view for the planner

**Goal:** on a computer, anyone can switch the planner to a wide view, where
the grid grows past the normal page width to fit its meals. Each chip's lines
are kept on one line, so a day with parallel meals reads cleanly. It replaces
the "Wider Plan page" TODO, and supersedes draft PR #81, which widened the
page with no toggle.

You can:

- press "Wide view" at the right of the planner's heading and see the grid
  widen to fit its meals, up to the width of the window
- see each chip's name, recipe, eaters and other lines each on one line, with
  parallel meals side by side, each at least its natural width, and a run's
  days lined up as one bar
- scroll the grid sideways when even the whole window isn't wide enough
- press the button again to return to the normal view, which is unchanged
- reload, or open another holiday, and find wide view still on or off as you
  left it on that device
- do all of this with the keyboard

This is not a numbered phase in
[IMPLEMENTATION_PLAN.md](IMPLEMENTATION_PLAN.md). It's one PR on the branch
`wide-plan-toggle`.

## Decisions

- **Control:** one toggle button at the right-hand end of the heading row
  ("Plan" h1) on `/plan`, not in the highlight picker.
  - A native `<button aria-pressed>` with the visible name "Wide view", and a
    title to match.
  - It holds a decorative inline-SVG icon component: arrows pointing outward
    when off, inward when on.
  - At least 44px; strings in `en.ts`; colours from `theme.css`.
  - Shown from 48rem upwards. Below that it's hidden, and the phone layout of
    one card per day is unchanged.
- **Preference:** one localStorage flag per device, shared by every holiday.
  It lives in a small `src/lib/wide-view.ts` module with an injectable
  `Storage`, like `cook-ticks.ts`. If storage is unavailable or the flag is
  unreadable, the view is normal.
- **Frame:** in wide view, `HolidayFrame`'s plan frame drops its 64rem and
  84rem caps. It becomes `inline-size: fit-content` with
  `max-inline-size: 100%`, centred. The 12rem nav stays on the left, and only
  the content grows.
- **Grid:** in wide view, `PlannerGrid`'s table uses `table-layout: auto`.
  The browser sizes each slot column to its widest cell, and the day column
  keeps 6.5rem. Columns don't need to be equal, and there's no per-slot
  weighting. Past the window's width, the existing `.table-wrap` scrolls
  sideways.
- **Chips:** in wide view, `PlannerCell`'s chips use `white-space: nowrap`
  and drop `overflow-wrap: anywhere`. Each line stays on one line, and the
  lines stay stacked. The eater icons stay on one row. Chips use
  `flex: 1 0 auto`: they grow to fill the cell but never shrink below their
  natural width, so a run's days line up as one bar and parallel meals share
  any spare width.
- **Normal view:** unchanged, including the 64rem frame, 84rem from 90rem, the
  equal columns and the wrapping.
- **Unchanged:** the engine, `planner-grid.ts`, every screen outside the
  planner, and the phone layout.
- **Not in scope:** keeping the day column and header in place while
  scrolling sideways. It's added to TODOs.md.

## Checklist

### PR: "Wide view for the planner"

- [x] **1. The preference.** `src/lib/wide-view.ts`: read and write the flag
  through an injectable `Storage`.
  - Tests first (`wide-view.test.ts`): off by default; on after being set,
    and off after being cleared; off when storage throws or holds junk; a
    write that throws doesn't crash.
- [x] **2. The button.** A `WideViewToggle.svelte` component (and a
  `WideViewIcon.svelte` icon) with a bindable `wide`, and its strings in
  `en.ts`.
  - Tests first (`WideViewToggle.svelte.test.ts`): it's named "Wide view";
    `aria-pressed` follows `wide`; pressing it, Enter or Space toggles; the
    icon is hidden from assistive technology.
- [x] **3. Wide grid and chips.** `PlannerGrid.svelte` and
  `PlannerCell.svelte` take a `wide` flag that sets a class switching the
  table and chip CSS above.
  - Tests first (`PlannerGrid.svelte.test.ts`): with `wide` the table has the
    wide class, and without it, it doesn't. Real layout is checked in task 5.
- [x] **4. On the page.** `plan/+page.svelte` puts the toggle in the heading
  row, loads and saves the preference, and passes `wide` to the grid. The
  holiday `+layout.svelte` and `HolidayFrame.svelte` get the frame change,
  through shared state rather than prop drilling if the page can't reach the
  frame (decided by the subagent and noted in DESIGN.md).
  - Tests first: pressing the toggle widens the grid and saves the flag; a
    saved flag starts the page in wide view.
- [x] **5. End-to-end.** In `tests/e2e/planner-layout.test.ts`, at 1440px
  with two parallel dinners on one day:
  - turning wide view on makes the frame wider than 84rem
  - each line of the parallel chips is a single line high
  - it's still on after a reload
  - turning it off restores today's frame width
  - the button is hidden on a phone-sized viewport
- [x] **6. Docs.**
  - DESIGN.md §"Planner grid (`/plan`)": update the Layout bullet, and
    describe the toggle and the wide view.
  - TODOs.md: remove "Wider Plan page", and add "Sticky day column": keep
    the day column and header in place while the wide grid scrolls sideways.
  - Check markdownlint and cSpell.
- [ ] **7. Verify.** Run `make test`, `make test-e2e` and `make deploy-test`.
  Add a second dinner on one day of the seeded holiday with the test
  environment's MCP tools. Then check the "You can" list on desktop at a few
  widths, on a phone-sized viewport, and in light and dark mode.
