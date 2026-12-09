# Diet note badges in the cooking view and meal editor

**Goal:** the diet note badges from [DIET_NOTE_BADGES.md](DIET_NOTE_BADGES.md)
also show on the person icons in the cooking view and the meal editor. In the
meal editor they replace the "Diet notes" list.

You can:

- see, in the cooking view, a badge on each eater's icon that the recipe is
  adaptable for or doesn't suit, with the full "Diet notes" list still below
- see, in the meal editor for one mealtime, a badge on the icon beside each
  attendee's checkbox that the recipe is adaptable for or doesn't suit,
  whether or not they're ticked, and no "Diet notes" list
- see the same badges on the attendees' column header icons in the "Who's
  eating" grid of a meal over several days, with no per-day notes
- choose another recipe in the meal editor and see the badges change at once
- hear each badged attendee's notes with a screen reader, after their name

This is not a numbered phase in
[IMPLEMENTATION_PLAN.md](IMPLEMENTATION_PLAN.md). It's one PR on the branch
`person-emblems-more`.

## Decisions

- **Cooking view:** `CookingView` passes the mealtime's notes and the recipe
  name to its `EaterIcons` row, so the icons draw the badges and are named by
  their notes. The "Diet notes" list stays: the cook acts on it, and a phone
  has no hover to show an icon's `title`.
- **A note belongs to a person and a recipe,** not to a day. In the meal
  editor, the notes are shown once per attendee, not once per mealtime.
- **Everyone with a note,** ticked or not: in the meal editor every attendee
  with a need the recipe is adaptable for or doesn't suit gets a badge, so the
  planner sees it before ticking them in. A new helper,
  `attendeeDietNotes(attendees, recipe)` in `src/lib/model/diet.ts`, gives
  those notes in the same order and shape as `dietNotes`; `dietNotes` stays
  for the screens that show only who's eating.
- **Meal editor icons:**
  - One mealtime: the icon beside each attendee's checkbox.
  - Several days: the attendee's icon in its `WhoIsEating` column header. The
    grid's day rows don't change.
  - These icons stay `decorative`, as their names are beside them. Each
    name gains its notes as visually hidden text, worded as `dietNoteText`
    words them and joined with "; ", so a screen reader hears "Ann. Ann
    (vegetarian): Lasagne doesn't suit". The visible name doesn't change.
- **Removed:** the meal editor's "Diet notes" list, its per-day grouping and
  `dietDays`.
- **Out of scope:** the People page, which has no recipe to match a need to.
- **Unchanged:** the planner, Overview, `DietBadge`, `PersonIcon`, the engine
  and `dietNotes`.
- **Text and colour:** strings in `src/lib/i18n/en.ts`; colours only from
  `theme.css`.

## Checklist

### PR: person emblems more

- [x] **1. Notes for every attendee.** Add `attendeeDietNotes` to
  `src/lib/model/diet.ts`.
  - Tests first (`src/lib/model/diet.test.ts`): no recipe, or no suitability,
    gives none; an attendee with an unsuitable or adaptable need gets a note
    whatever mealtime they're in; a need the recipe suits or hasn't set gives
    none; order is holiday order, then `DIETARY_NEEDS` order.
- [x] **2. Cooking view badges.** `CookingView.svelte` passes its notes
  (keyed by attendee, as `PlannerCell` does) and the recipe name to
  `EaterIcons`.
  - Tests first (`CookingView.svelte.test.ts`): an eater with a note has a
    badged icon named by the note; an eater without one keeps their name and
    no badge; the "Diet notes" list is still there.
- [x] **3. `WhoIsEating` badges.** It takes optional notes per attendee and
  passes them to each column header's decorative `PersonIcon`, adding the
  visually hidden note text after the name.
  - Tests first (`WhoIsEating.svelte.test.ts`): a header for an attendee with
    notes has a badge and their note text, worded and joined as above; one
    without has neither; day rows and toggles don't change.
- [ ] **4. Meal editor.** `MealEditor.svelte` works out
  `attendeeDietNotes(attendees, recipe)`, badges the checkbox icons with the
  hidden note text, passes the notes to `WhoIsEating`, and drops the "Diet
  notes" list and `dietDays`.
  - Tests first (`MealEditor.svelte.test.ts`): for one mealtime, an unticked
    attendee with a note is badged and their label has the note text; no
    "Diet notes" list; choosing a recipe that suits everyone removes the
    badges. For several days, the grid's headers are badged and there's no
    per-day list.
- [ ] **5. End-to-end.** Update `tests/e2e/diet.test.ts` and
  `tests/e2e/cooking.test.ts` where they read the old meal editor list, and
  check, on a phone-sized viewport, that the cooking view's icon is badged and
  the meal editor's attendee label has the note.
- [ ] **6. Docs.**
  - DESIGN.md: the meal editor's "Who's eating" (badges in place of the
    "Diet notes" list, every attendee with a note), the cooking view's eaters
    row (badged) and the person icon's description where it lists where
    badges appear.
  - TODOs.md: remove the person icon emblems item.
  - Check markdownlint and cSpell.
- [ ] **7. Verify.** Run `make test`, `make test-e2e` and `make deploy-test`,
  then check the "You can" list in the test environment, on desktop and a
  phone-sized viewport, in light and dark mode. Use the test environment's MCP
  tools to set up the data each check needs.
