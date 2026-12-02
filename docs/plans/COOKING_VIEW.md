# Cooking view: cook one mealtime, scaled

**Goal:** give the cook a phone-first page for one mealtime of a meal with a
recipe: the recipe's ingredients scaled to the attendees eating then, the
recipe's notes (its method), the diet notes, and any shortfalls.

You can:

- open a mealtime's cooking view from the meal editor
- see the meal's label, time, how many it's for and how many the recipe
  serves
- see each ingredient's quantity scaled to that mealtime, in the recipe's
  order, with its unit
- see which ingredients the plan says will be short at that mealtime, and by
  how much
- see the diet notes for that mealtime's attendees
- read the recipe's notes
- keep the phone's screen awake while the page is open

This is not a numbered phase in
[IMPLEMENTATION_PLAN.md](IMPLEMENTATION_PLAN.md). It's one PR on the branch
`cooking-view`.

## Decisions

- **Route:** `/holidays/[holidayId]/meals/[mealId]/cook/[mealtimeId]`,
  primary device **Mobile**. It's read-only. DESIGN.md §7.2 gets the row, and
  a new subsection describes the page.
- **Scaling is fixed** to the mealtime's attendees: the page shows the
  engine's `consumption` for that mealtime, the same numbers the shopping
  lists and stock use. To change the headcount, change the meal. No stepper.
- **One mealtime, recipe only.** The link shows only for a stored meal that
  has a recipe, beside each stored mealtime. It isn't shown for a mealtime
  with no attendees, which has no consumption. A meal with unsaved changes
  still links to the stored version, which the page shows; that's fine,
  because the page states the headcount it's using.
- **Ingredient order** is the recipe's line order. A line whose ingredient is
  missing from the catalogue is shown by the recipe's warning, not as a line.
- **Quantities** use `formatQuantity` (at most 2 decimals). The recipe's
  notes are shown as written: numbers inside them **aren't** scaled, and the
  page says so in one line under the notes when the factor isn't 1.
- **Shortfalls** are the plan's `shortfalls` for that `mealtimeId`. Each
  short line is marked in the list itself ("2 short", text as well as
  colour), not in a separate list.
- **Diet notes** reuse `dietNotes` and the meal editor's `dietNoteText`, for
  that one mealtime's attendees.
- **Wake lock:** a small module requests `navigator.wakeLock` `'screen'`
  when the page mounts, requests it again when the page becomes visible,
  and releases it on destroy. It does nothing where the API is missing or the
  request is refused. There's no toggle and no message.
- **Unknown or invalid** meal, mealtime, or a meal without a recipe shows a
  short "Nothing to cook here" message with a link back to the meal, not an
  error page.

## Checklist

### PR: Cooking view

- [x] **1. Cooking data, pure.** `src/lib/plan/cooking.ts`:
  `cookingView(plan, meal, mealtimeId, recipe, ingredients, attendees)` →
  `{ servings, recipeServes, lines: { ingredient, quantity, short? }[] }` or
  `undefined` when there's nothing to cook.
  - Tests first (`cooking.test.ts`): scales to attendees; keeps recipe line
    order; skips missing ingredients; attaches the mealtime's shortfall
    `missing` to its line and ignores other mealtimes' shortfalls; returns
    `undefined` for an unknown mealtime, no recipe or no attendees.
- [x] **2. Wake lock.** `src/lib/wake-lock.ts`: `keepAwake()` returns a
  release function.
  - Tests first: requests `'screen'` once; requests again when the document
    becomes visible; the release function releases and stops listening; no
    API or a rejected request doesn't throw.
- [x] **3. Cooking page.** `src/lib/components/CookingView.svelte` and the
  route's `+page.svelte`, text in `en.ts`, colours from `theme.css`.
  - Tests first (`CookingView.svelte.test.ts`): heading is the meal label;
    "For 7 · recipe serves 4" and the local time; lines with quantity and
    unit in order; a short line says how short, in text; diet notes; notes,
    with the "numbers in the notes aren't scaled" line only when the factor
    isn't 1; "Nothing to cook here" with a link back to the meal.
  - Semantic markup: `h1`, ingredient `ul`, notes kept as preformatted
    text with wrapping.
- [x] **4. Link from the meal editor.** `MealEditor.svelte`: a "Cook" link
  beside each stored mealtime with attendees, for a stored meal with a
  recipe.
  - Tests first (`MealEditor.svelte.test.ts`): shown, with the right href,
    for each stored mealtime; hidden for a new meal, a meal with no recipe,
    and a mealtime with no attendees.
- [x] **5. End to end and docs.** `tests/e2e/cooking.test.ts`: from the meal
  editor to the cooking view on a phone-sized viewport, checking the scaled
  quantities and a shortfall, with keyboard navigation. DESIGN.md §7.2 row and
  the cooking view's subsection; cSpell terms if any.
- [x] **6. Test environment.** `make deploy-test`, then check the "You can"
  list on a phone-sized browser against the seeded holiday.
- [x] **7. Make the Cook links prominent.** The links beside the date and
  time were easy to miss. A one-mealtime meal gets a button-styled "Cook" link
  beside *Delete meal* at the top of the editor. A series gets a labelled
  block of button-styled day links in the same place.
  - Tests first: update the cook-link tests in `MealEditor.svelte.test.ts`
    and `tests/e2e/cooking.test.ts` for the new place; the links stay
    reachable by keyboard and named as before.
