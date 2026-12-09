# Person icons in more places

**Goal:** show attendees' initials icons wherever a view lists who's eating,
not only on the People page and the planner. Follows
[PERSON_INITIALS.md](PERSON_INITIALS.md).

You can:

- see on the overview's Next 48 hours the icons of the attendees eating at
  each meal, with how many servings
- see in the cooking view the icon of everyone eating at that mealtime
- see each attendee's icon beside their name in the meal editor's Who's
  eating, for one day and for several days

This is not a numbered phase in
[IMPLEMENTATION_PLAN.md](IMPLEMENTATION_PLAN.md). It's one PR on the branch
`person-icons-more-places`.

## Decisions

- **One eaters row.** The planner's icon row (up to 6 icons; above 6, the
  first 5 and a "+N" circle) becomes a shared component, used by the planner
  and Next 48 hours. The planner looks the same as before.
- **Next 48 hours:** each meal row shows the eaters row, then the existing
  "N servings". Trip rows are unchanged.
- **Cooking view:** the header shows an icon for everyone eating, under the
  servings line, in attendee order. No cap and no "+N": the cook needs to
  see exactly who. No visible names; each icon keeps its accessible name and
  `title`.
- **Decorative icons.** `PersonIcon` gets a `decorative` prop: the icon is
  `aria-hidden` and has no `title`. It's used where the name is already
  beside the icon, so screen readers don't hear it twice.
- **Meal editor, one day:** each attendee checkbox's label shows a
  decorative icon before the name.
- **Meal editor, several days:** each attendee column header in
  `WhoIsEating.svelte` shows a decorative icon above the name.
- **Out of scope:** diet notes, away flags and the People page's lists stay
  as text.

## Checklist

### PR: Person icons in more places

- [x] **1. Decorative icons.** `PersonIcon.svelte` takes an optional
  `decorative` prop.
  - Tests first (`PersonIcon.svelte.test.ts`): with `decorative`, the icon is
    `aria-hidden`, has no `role`, accessible name or `title`, and still shows
    the initials and colour class; without it, nothing changes.
- [x] **2. Shared eaters row.** Move the icon row, `MAX_ICONS`, and the
  shown and overflow logic out of `PlannerCell.svelte` into
  `src/lib/components/EaterIcons.svelte`. It takes the eaters (attendee and
  index, the `Eater` type from `planner-grid.ts`) and a `cap`: the default
  is 6, and `cap={null}` shows them all. `PlannerCell` uses it.
  - Tests first (`EaterIcons.svelte.test.ts`): 6 eaters show 6 icons; 9 show
    5 icons and "+4", whose accessible name lists the other 4; with no cap, 9
    show 9 icons; the hidden commas between icons are kept. The existing
    `PlannerCell.svelte.test.ts` tests pass unchanged.
- [x] **3. Next 48 hours.** `next-48-hours.ts` adds the eaters (attendee and
  index, in attendee order) to each mealtime item. `Next48Hours.svelte`
  shows `EaterIcons` before the servings.
  - Tests first: `next-48-hours.test.ts` lists eaters in attendee order with
    their indexes; `Next48Hours` shows the icons for a mealtime, "+N" above
    6, and none for trips.
- [x] **4. Cooking view.** `cooking.ts` adds the eaters to the view.
  `CookingView.svelte` shows `EaterIcons` with no cap, under the servings
  line.
  - Tests first: `cooking.test.ts` lists eaters in attendee order with their
    indexes; `CookingView` shows one icon per eater, 9 for 9, with no "+N".
- [x] **5. Meal editor.** `MealEditor.svelte` (one day) and
  `WhoIsEating.svelte` (several days) show a decorative icon beside each
  attendee's name, with the index from the holiday's attendee order.
  - Tests first: each attendee's checkbox (one day) and column header
    (several days) contains an icon with their initials; the checkbox's
    accessible name is still exactly the attendee's name; the grid cells'
    accessible names are unchanged.
- [x] **6. End-to-end.** Add Playwright checks: the overview's Next 48 hours
  and the cooking view show the eaters' icons, named for each eater
  (`home.test.ts` or the overview's spec, and `cooking.test.ts`). Adjust
  any existing assertions that the new icons break.
- [x] **7. Docs.**
  - DESIGN.md: Who's eating in the meal editor (§ around line 1030), the
    cooking view (around line 1093), Next 48 hours (around line 1370) and
    the planner chips, to describe the shared eaters row and decorative
    icons.
  - TODOs.md: remove this item.
  - Check markdownlint and cSpell.
- [x] **8. Verify.** Run `make test`, `make test-e2e` and `make deploy-test`,
  then check the "You can" list in the test environment, on desktop and
  phone widths, in light and dark mode. Use the test environment's MCP tools
  (or `claude -p` with them, if this session can't reach them) to set up the
  data each check needs, such as a meal in the next 48 hours with more than 6
  eaters.
