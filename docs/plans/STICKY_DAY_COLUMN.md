# Sticky day column in the planner

**Goal:** when the planner's grid scrolls sideways, as it can in wide view
([WIDER_PLAN.md](WIDER_PLAN.md)), the day column stays in place at the left,
so each meal's day stays in view. It replaces the "Sticky day column" TODO.

You can:

- scroll the planner's grid sideways and see the day column, with each day's
  date and trips, stay at the left while the meals slide under it
- see the meals hidden beneath the day column, not showing through it
- do this in both normal and wide view on a computer

This is not a numbered phase in
[IMPLEMENTATION_PLAN.md](IMPLEMENTATION_PLAN.md). It's one PR on the branch
`sticky-day-column`, stacked on `wide-plan-toggle` (#83): it's based on that
branch until #83 merges, then retargeted to `main`.

## Decisions

- **Sticky:** the desktop table's day column (each row's day header cell and
  the empty top-left header cell) is `position: sticky` at the left of
  `.table-wrap`, in both views. The header row doesn't stick: the page
  scrolls down as it does now.
- **Look:** the sticky cells get the table's solid background from
  `theme.css`, so chips don't show through, and keep their existing right
  border, with no shadow. They sit above the chips (and a run's joined bar)
  in stacking order, and keyboard focus rings on chips aren't clipped by
  them except while a chip is scrolled beneath.
- **Unchanged:** the phone list of days, the header row, wide view's sizing,
  and every screen outside the planner.

## Checklist

### PR: "Sticky day column in the planner"

- [x] **1. Sticky day column.** `src/lib/components/PlannerGrid.svelte`: the
  CSS above.
  - Tests first, in `tests/e2e/planner-layout.test.ts` (layout needs a real
    browser): in wide view at 1440px with the crowded data, scroll
    `.table-wrap` to its far right and check the first row's day cell and
    the top-left cell are still at the wrap's left edge, and that the point
    at the day cell's centre hits the day cell (nothing drawn over it). In
    normal view the day cell starts where it does today.
- [x] **2. Docs.**
  - DESIGN.md §"Planner grid (`/plan`)": describe the sticky day column.
  - TODOs.md: remove "Sticky day column".
  - Check markdownlint and cSpell.
- [ ] **3. Verify.** Run `make test`, `make test-e2e` and `make deploy-test`,
  then check the "You can" list in the test environment at 1280px in wide
  view, in light and dark mode.
