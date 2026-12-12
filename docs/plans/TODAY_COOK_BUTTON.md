# Highlight today's cook button

**Goal:** on a meal that runs over several days, the meal editor's row of
**Cook** day links picks out today's, so whoever is cooking can go straight
to it. It replaces the "Highlight today's cook button" TODO.

You can:

- open a meal that runs over several days, one of them today, and see
  today's **Cook** link stand out from the other days'
- open one whose days are all past or all to come, and see the row as it is
  now
- hear a screen reader say today's link is the current date

This is not a numbered phase in
[IMPLEMENTATION_PLAN.md](IMPLEMENTATION_PLAN.md). It's one PR on the branch
`today-cook-button`.

## Decisions

- **Today:** the holiday-local date of now, from the editor's existing `now`
  store, so it moves on at midnight while the editor is open. A link is
  today's when its mealtime's date (`at`'s first ten characters) is that
  date.
- **Look:** when one of the series' links is today's, it keeps the primary
  button style and the others become secondary buttons (the style of
  *Delete meal*). When none is, every link stays primary, as now. If two
  mealtimes fall on today, both are today's.
- **Accessibility:** today's link gets `aria-current="date"`. Its name stays
  "Cook Sun 3 Jan". The difference is filled against outlined, not colour
  alone.
- **Unchanged:** a single mealtime's **Cook** link, which mealtimes get
  links, and every screen outside the meal editor.

## Checklist

### PR: "Highlight today's cook button"

- [x] **1. Today's link.** `src/lib/components/MealEditor.svelte`: mark each
  `cookable` entry as today's or not, and style and label the row as above.
  - Tests first, in `src/lib/components/MealEditor.svelte.test.ts`, with a
    fixed clock: a three-day series with today in the middle gives the middle
    link `aria-current="date"` and the primary class, and the others the
    secondary class and no `aria-current`; a series wholly in the future has
    every link primary and none current; a single mealtime's **Cook** link has
    no `aria-current`.
- [x] **2. Docs.**
  - DESIGN.md, the meal editor's *Cook links*: describe today's link.
  - TODOs.md: remove "Highlight today's cook button".
  - Check markdownlint and cSpell.
- [x] **3. Verify.** Run `make test`, `make test-e2e` and `make deploy-test`,
  then check the "You can" list in the test environment, in light and dark
  mode.
