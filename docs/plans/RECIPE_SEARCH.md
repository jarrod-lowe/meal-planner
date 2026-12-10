# Recipe search and tags

**Goal:** an MCP client, and the app, can find recipes by what they are, not
only by name, so "plan two vegetarian-friendly dinners and one BBQ" needs a
call or two rather than a `get_recipe` per recipe.

You can:

- on the recipes list, pick *Suits* or *Suits or adaptable* for each dietary
  need, and see only the recipes that match every need picked, together with
  the search box
- ask `search_catalogue` for every recipe that suits or is adaptable for
  vegetarian, with no `query`, and get each recipe's `suitability` back, with
  `moreRecipes: true` when the limit cut the list short
- give a recipe tags such as "BBQ" or "Quick" in the recipe editor, picking
  from the tags other recipes already use, and see them as chips in the
  recipes list
- find a recipe by one of its tags in the recipes list's search and the meal
  editor's recipe picker, even when its name doesn't match
- toggle tag chips above the recipes list to see only recipes with every
  chosen tag
- set tags with `create_recipe` and `update_recipe`, filter by them in
  `search_catalogue`, and read the tags in use from its `recipeTags`

This is not a numbered phase in
[IMPLEMENTATION_PLAN.md](IMPLEMENTATION_PLAN.md). It's one feature on the
branch `todo-recipe-search`, in two PRs, in order: PR 1 on
`todo-recipe-search`, then PR 2 on `todo-recipe-tags`, branched from PR 1.

## Decisions

### Decisions for PR 1: find recipes by suitability

- **No API or storage change:** suitability is already stored and loaded with
  the catalogue.
- **One filter, one function:** `searchRecipes` in
  `src/lib/catalogue/search.ts` takes an optional filter as well as the query.
  Its `suitability` part maps a dietary need to the values accepted for it,
  from `suits`, `adaptable`, `unsuitable` and `notSet` (the need left out of
  the recipe's `suitability`). A recipe must match every need named (AND); a
  need not named doesn't filter. The app and the MCP server both call it, so
  they always agree.
- **The filter applies after the search:** the query ranks or sorts as today,
  then the filter drops what doesn't match, then the limit applies.
- **`search_catalogue`:**
  - `query` becomes optional; leaving it out is the same as `""` (everything,
    by name).
  - A new `suitability` argument, e.g.
    `{ "vegetarian": ["suits", "adaptable"] }`, checked like
    `create_recipe`'s: each key a dietary need, each value a non-empty list of
    the four values above.
  - Recipe results carry their `suitability`, as `get_recipe` shows it.
  - `limit` keeps its default (10) and maximum (50). When more recipes match
    than the limit, the answer has `moreRecipes: true`; otherwise the flag is
    left out, as `hidden` is.
  - Given any recipe-only filter (`suitability` now, `tags` in PR 2), the
    answer has recipes only, and no `ingredients` key.
- **Recipes list:** under the search box, one compact `<select>` per dietary
  need, labelled with the need ("Vegetarian"), offering *Any*, *Suits* and
  *Suits or adaptable*. *Any* doesn't filter. The choices are component state
  only: not in the URL and not kept between visits. The filter row wraps on
  a phone, and each select is at least 2.75 rem tall, like the search box.
  With no match, the list says so, naming the query only when there is one.
  Strings in `en.ts`; colours from `theme.css`.
- **Meal editor:** `RecipePicker.svelte` is unchanged.

### Decisions for PR 2: recipe tags

- **The field:** `Recipe.tags: string[]`, free text, in the order saved.
  A recipe stored before tags reads back with `[]`: `Recipe.MarshalJSON` turns
  `nil` into `[]`, as it does `suitability` into `{}`.
- **Storage:** a top-level list attribute (`L` of `S`), `tags`, on the existing
  `CATALOGUE` / `RECIPE#<id>` item. No new index, no `FilterExpression` and no
  migration: the catalogue still loads with `Query PK = CATALOGUE`, and all
  filtering happens after loading, in `search.ts`. The Lambda stores a missing
  list as `[]`, not `NULL`.
- **`RecipeInput` requires `tags`**, as it requires `suitability`, so every
  recipe `PUT` sends them back and a client that doesn't know about them
  can't clear them by leaving them out.
- **Rules:** at most 10 tags, each 1–30 characters after trimming, and no two
  the same ignoring case.
  - The OpenAPI schema states the limits (`maxItems: 10`, `minLength: 1`,
    `maxLength: 30`).
  - The Lambda trims each tag, rejects a blank or over-long one, or a
    repeat ignoring case, with `400`, and stores them trimmed.
  - The app and the MCP server trim and drop repeats before saving, and adopt
    an existing tag's spelling when one matches ignoring case, so "bbq" saves
    as "BBQ" once any recipe has "BBQ". This is one pure function in
    `src/lib/catalogue/tags.ts`, shared by both.
- **Suggestions:** the editor's tag input suggests the tags already in use,
  drawn from every recipe, hidden ones included, as the unit field suggests
  units already used. Free text is still allowed.
- **Search:** the recipe Fuse index searches `tags` as well as `name`, with
  `tags` weighted 0.5 against the name's 1, so a name match outranks an
  equally good tag match. It's the same `searchRecipes`, so it applies in the
  recipes list and the meal editor's picker. Ingredient search is unchanged.
- **Tag filter:** the filter gains `tags`: a recipe must have every tag given,
  compared exactly but ignoring case (AND).
- **Tags in use:** sorted, without repeats ignoring case, from the recipes
  that are shown: those not hidden, plus hidden ones when *Show hidden* or
  `includeHidden` is on.
- **Recipes list:** a row of toggle chips (buttons with `aria-pressed`) below
  the suitability selects, one per tag in use, in a group labelled "Tags".
  Each recipe's row shows its tags as small display-only chips.
- **`search_catalogue`:** a `tags` argument (a list of tags); every answer
  includes `recipeTags`, the tags in use; recipe results carry their `tags`.
- **`create_recipe` and `update_recipe`:** an optional `tags` argument, a list
  that replaces the recipe's tags as a whole (as `notes` does). `get_recipe`,
  and `update_recipe`'s answer, show the recipe's `tags`.
- **Where tags show:** only the recipes list and the recipe editor. Not the
  meal editor, the cooking view or the planner.
- **Seed data:** the sample recipes in `scripts/seed-catalogue.json` get a few
  tags. `make seed-test` only adds missing items, so recipes already in the
  test environment keep theirs; verification tags them through the app or MCP.

### Decisions for both PRs

- Each PR updates DESIGN.md and MCP.md (and PROJECT_BRIEF.md's domain terms
  when needed), and removes its own part of "Recipe search and tags" from
  TODOs.md.

## Checklist

### PR 1: find recipes by suitability

- [ ] **1. Suitability filter in `searchRecipes`.** Add a `RecipeFilter` type
  (`suitability?: Partial<Record<DietaryNeed, SuitabilityChoice[]>>`, where a
  choice is a `Suitability` or `notSet`) and an optional `filter` in
  `SearchOptions`, used by `searchRecipes` only.
  - Tests first (`src/lib/catalogue/search.test.ts`): with no filter, results
    are as today; `{ vegetarian: ['suits'] }` keeps only recipes that suit;
    `['suits', 'adaptable']` keeps both; `['notSet']` keeps recipes without
    the need, including one with `suitability: {}`; two needs must both match;
    an empty query with a filter lists matches by name; a fuzzy query with a
    filter keeps the query's order; the limit applies after the filter; hidden
    recipes stay out unless `includeHidden`.
  - Files: `src/lib/catalogue/search.ts`, `search.test.ts`.
- [ ] **2. `search_catalogue` finds by suitability.** Optional `query`; the
  `suitability` argument, checked; recipe results with `suitability`;
  `moreRecipes: true` when cut short (ask `searchRecipes` for `limit + 1`);
  recipes only when a recipe-only filter is given. Update the tool
  description, and the server instructions if they mention the search.
  - Tests first (`backend/mcp/src/reads.test.ts`): no `query` lists
    everything; `suitability` filters recipes and drops `ingredients`; an
    unknown need, an unknown value, an empty list or a non-object is a tool
    error naming the allowed values; recipe results include `suitability`;
    `moreRecipes` is `true` only when more match than the limit; `query`
    that isn't a string is still an error.
  - Files: `backend/mcp/src/reads.ts`, `reads.test.ts`,
    `backend/mcp/src/instructions.ts` if needed.
- [ ] **3. Recipes list filter.** A select per dietary need, in
  `DIETARY_NEEDS` order, under the search box, passing the filter to
  `searchRecipes`; a no-match message that works with or without a query.
  - Tests first (`src/lib/components/RecipeList.svelte.test.ts`): a labelled
    select per need with *Any*, *Suits* and *Suits or adaptable*; *Suits*
    hides adaptable, unsuitable and not-set recipes; *Suits or adaptable*
    keeps adaptable ones; two needs combine; the filter combines with the
    query; *Any* shows everything again; no match with an empty query shows
    the filter message, not an empty quote; it works from the keyboard.
  - Files: `src/lib/components/RecipeList.svelte`, its test,
    `src/lib/i18n/en.ts`.
- [ ] **4. End-to-end.** In Playwright, on a phone-sized viewport and on
  desktop: filter the recipes list to vegetarian *Suits*, then *Suits or
  adaptable*, with and without a query.
  - Files: `tests/e2e/diet.test.ts` (or `catalogue.test.ts`),
    `tests/e2e/mock-api.ts` fixtures with suitabilities.
- [ ] **5. Docs.**
  - DESIGN.md §7.4: a *Recipes list* entry (search, *Show hidden*, the
    suitability filter); §7.1 *Search* noting the filter shares
    `searchRecipes`.
  - MCP.md: the `search_catalogue` table row and its bullet (optional
    `query`, `suitability`, `moreRecipes`, recipes only when filtered).
  - TODOs.md: remove "Find recipes by suitability", keeping "Recipe tags".
  - Check markdownlint and cSpell.
- [ ] **6. Verify.** Run `make test`, `make test-e2e` and `make deploy-test`.
  Check the PR 1 "You can" items in the test environment: the recipes list
  through Playwright on desktop and a phone-sized viewport, in light and dark
  mode; `search_catalogue` through the `meal-planner-test` MCP server (set a
  sample recipe's suitability with `update_recipe` first if none has one).
  Then open PR 1.

### PR 2: recipe tags

- [ ] **7. Schema and types.** `RecipeTags` in `openapi.yaml` (array, at most
  10, each string 1–30 characters), required on `Recipe` and `RecipeInput`;
  run `make api-types`. Add `tags: []` to every test fixture that builds a
  `Recipe` so the typecheck passes.
  - Tests first (`src/lib/api/openapi.test.ts`): a recipe input with 11 tags,
    an empty tag or a 31-character tag fails the schema; one without `tags`
    fails; one with `[]` passes.
  - Files: `terraform/module/meal-planner/openapi.yaml`,
    `src/lib/api/types.ts` (generated), `src/lib/test/catalogue.ts`,
    `src/lib/engine/test/facts-builder.ts`, `tests/e2e/mock-api.ts`, and the
    tests that build recipes inline.
- [ ] **8. Go model.** `Recipe.Tags` and `RecipeInput.Tags` (`json:"tags"`,
  `dynamodbav:"tags"`); `MarshalJSON` writes `nil` as `[]`.
  - Tests first (`backend/internal/model/model_test.go`): a recipe with nil
    tags marshals `"tags":[]`; tags survive a DynamoDB round trip as a list;
    an item without `tags` reads back with none.
  - Files: `backend/internal/model/model.go`, `model_test.go`.
- [ ] **9. Go validation and storing.** `validate.RecipeInput` checks the tags;
  `putRecipe` stores them trimmed, and a missing list as `[]`.
  - Tests first (`backend/internal/validate/validate_test.go`,
    `backend/cmd/catalogue/handler_test.go`): 11 tags, a blank tag, a tag of
    31 characters after trimming, and "BBQ" with " bbq " are rejected with
    `400` naming the field; 30 characters with surrounding spaces passes and
    is stored trimmed; a missing list is stored as `[]`.
  - Files: `backend/internal/validate/validate.go`, `validate_test.go`,
    `backend/cmd/catalogue/handler.go`, `handler_test.go`.
- [ ] **10. Shared tag helpers.** `src/lib/catalogue/tags.ts`:
  `tagsInUse(recipes, { includeHidden })` and
  `cleanTags(tags, inUse)` (trim, drop blanks and repeats ignoring case, adopt
  an in-use spelling), plus the limits as constants.
  - Tests first (`src/lib/catalogue/tags.test.ts`): tags in use are sorted
    and without repeats ignoring case, leave out hidden recipes unless asked;
    cleaning trims, drops blanks and repeats (keeping the first), and turns
    "bbq" into "BBQ" when "BBQ" is in use.
  - Files: `src/lib/catalogue/tags.ts`, `tags.test.ts`.
- [ ] **11. Search by tag.** Recipe-only Fuse options with
  `keys: [{ name: 'name', weight: 1 }, { name: 'tags', weight: 0.5 }]`
  (ingredients keep `['name']`); the filter's `tags`, AND, exact ignoring
  case.
  - Tests first (`src/lib/catalogue/search.test.ts`): "bbq" and a typo of it
    find a recipe tagged "BBQ" whose name doesn't match; a name match ranks
    above an equally good tag match; ingredient search ignores tags; the
    `tags` filter needs every tag, ignores case, and combines with
    `suitability` and the query.
  - Files: `src/lib/catalogue/search.ts`, `search.test.ts`.
- [ ] **12. Tags in the recipe editor.** The draft gains `tags`; a pure
  `addTag(tags, text, inUse)` in `recipe-draft.ts` returns the new list or an
  error key (too long, too many, already there); `recipeFields` sends the
  cleaned tags. The editor shows the tags as chips, each with a remove button
  ("Remove tag BBQ"), and a labelled text input with a `<datalist>` of the
  tags in use from every recipe, hidden included, minus those already on the
  recipe. Enter or *Add tag* adds; the input is disabled at 10 tags.
  - Tests first (`src/lib/components/recipe-draft.test.ts`,
    `RecipeEditor.svelte.test.ts`): `addTag` trims, adopts an in-use
    spelling, refuses a repeat ignoring case, a 31st character and an 11th
    tag; a stored recipe's tags show as chips; adding with Enter and with the
    button; removing with the keyboard; suggestions list in-use tags from
    hidden recipes too and leave out the recipe's own; saving sends the tags;
    a recipe stored without tags saves `[]`.
  - Files: `src/lib/components/recipe-draft.ts`, `recipe-draft.test.ts`,
    `src/lib/components/RecipeEditor.svelte`, `RecipeEditor.svelte.test.ts`,
    `src/lib/i18n/en.ts`.
- [ ] **13. Tags in the recipes list.** Display-only chips on each row; a
  "Tags" group of toggle chips from the tags in use, passing the chosen tags
  to `searchRecipes`.
  - Tests first (`src/lib/components/RecipeList.svelte.test.ts`): a row shows
    its tags; the toggle chips list the tags in use, sorted, and hidden
    recipes' tags only with *Show hidden*; a chip is a button with
    `aria-pressed`; two chosen tags need both; choosing combines with the
    query and the suitability selects; searching "bbq" finds a tagged recipe;
    no chips row when no recipe has tags.
  - Files: `src/lib/components/RecipeList.svelte`, its test,
    `src/lib/i18n/en.ts`.
- [ ] **14. Picker finds by tag.** No code change expected: a test that the
  meal editor's picker finds a recipe by its tag.
  - Tests first (`src/lib/components/RecipePicker.svelte.test.ts`): typing a
    tag offers the tagged recipe.
- [ ] **15. `search_catalogue` tags.** The `tags` argument, checked (a list
  of strings); `recipeTags` on every answer; recipe results with `tags`.
  - Tests first (`backend/mcp/src/reads.test.ts`): `tags` filters recipes,
    ignoring case, needing every tag, and drops `ingredients`; `recipeTags`
    is present with and without filters, and includes hidden recipes' tags
    only with `includeHidden`; a non-list or a non-string tag is a tool
    error.
  - Files: `backend/mcp/src/reads.ts`, `reads.test.ts`.
- [ ] **16. `create_recipe` and `update_recipe` tags.** An optional `tags`
  argument on both, cleaned with `cleanTags` against the catalogue's tags in
  use; `update_recipe` replaces the list and otherwise keeps it (and counts
  `tags` as a change); `get_recipe` and `update_recipe`'s answer show `tags`;
  `create_recipe`'s retry check compares tags.
  - Tests first (`backend/mcp/src/recipes.test.ts`): create with tags sends
    them trimmed and deduplicated, in the in-use spelling; create without
    sends `[]`; update with only `tags` is a change and keeps everything
    else; update without `tags` sends the stored ones back; more than 10 or
    one too long is a tool error before any write; `get_recipe` shows them.
  - Files: `backend/mcp/src/recipes.ts`, `recipes.test.ts`,
    `backend/mcp/src/instructions.ts`.
- [ ] **17. Seed tags.** Give a few sample recipes tags in
  `scripts/seed-catalogue.json`, written as a list by
  `scripts/seed-catalogue.jq`, and `[]` for those without.
  - Tests first: if the seed scripts have a check (e.g. a jq test in
    `make validate`), extend it; otherwise run the jq locally and check the
    `tags` attribute is an `L` of `S`.
  - Files: `scripts/seed-catalogue.json`, `scripts/seed-catalogue.jq`.
- [ ] **18. End-to-end.** In Playwright: add two tags to a recipe in the
  editor (one picked from the suggestions), see them on the recipes list, and
  filter by a tag chip, on desktop and a phone-sized viewport.
  - Files: `tests/e2e/catalogue.test.ts`, `tests/e2e/mock-api.ts`.
- [ ] **19. Docs.**
  - DESIGN.md: §2.2 `Recipe` gains `tags`; §4 notes the `tags` list on the
    recipe item and that filtering is client-side; §5.2 the schema limits and
    the Lambda's tag checks, and `RecipeInput` requiring `tags`; §7.4 the
    recipe editor's tag input and the recipes list's chips; *Search* noting
    tags are searched at a lower weight.
  - MCP.md: `search_catalogue` (`tags`, `recipeTags`, `tags` on results);
    `create_recipe`, `update_recipe` and `get_recipe` with `tags`.
  - PROJECT_BRIEF.md: a recipe's *tags* under *Recipe*.
  - TODOs.md: remove what's left of "Recipe search and tags".
  - Check markdownlint and cSpell.
- [ ] **20. Verify.** Run `make test`, `make test-e2e` and `make deploy-test`.
  Check the PR 2 "You can" items in the test environment: the editor and
  recipes list through Playwright on desktop and a phone-sized viewport, in
  light and dark mode, including a recipe stored before tags; the tools
  through the `meal-planner-test` MCP server (`update_recipe` with `tags`,
  then `search_catalogue` with `tags` and its `recipeTags`). Then open PR 2.
