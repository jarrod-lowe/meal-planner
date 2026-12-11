# Cooks

**Goal:** each mealtime can say who's cooking it. A mealtime's *cooks* are
none or more of the holiday's attendees, set per mealtime, so each day of a
series can differ. Like dietary needs and person notes, it's only a label:
it never changes servings, shopping lists or shortfalls, gives no warnings,
and an empty list is normal. A mealtime can also be marked *Help yourself*:
the eaters make their own. That's a label too, independent of the cooks, so
a mealtime can have cooks, help yourself, both or neither.

You can:

- tick who's cooking a one-day meal in the meal editor's *Who's cooking*
  list, below *Who's eating*, or clear it with *No one*
- set who's cooking each day of a series in a mealtimes × attendees grid,
  and add a day to the series and see it start with no cooks
- tick a cook who isn't eating, and see they aren't added to the eaters and
  the servings don't change
- tick a cook who is away that day, and see "Bob is away on Sat 26 Dec
  (cooking)" in the *Away that day* list, with no Remove button
- leave the editor after changing only the cooks, and be asked "Leave
  without saving?"
- see "Cooking: Ann, Bob" on the planner chip, in the Overview's next 48
  hours and in the cooking view's header, and nothing where there are no
  cooks
- delete an attendee who cooks a mealtime, and see the mealtime show the
  other cooks only; the next save drops the deleted one
- tick *Help yourself*, the first entry in *Who's cooking*, alone or with a
  cook, and see the eaters, the cooks and the servings unchanged; clear it
  with *No one*
- tick *Help yourself* on one day of a series in the grid's first column,
  add a day next to it, and see the new day start with help yourself and
  no cooks
- see "Help yourself" or "Cooking: Ann, help yourself" wherever cooks are
  shown
- read each mealtime's cooks and help yourself with `get_meals`, compact or
  not, and set them with `create_mealtime` and `update_mealtime`, through
  MCP

This is not a numbered phase in
[IMPLEMENTATION_PLAN.md](IMPLEMENTATION_PLAN.md). It's one feature, in one PR,
on the branch `todo-cooks`.

## Decisions

- **Term:** *cooks* in PROJECT_BRIEF.md, under *Mealtime*: "a mealtime's
  cooks are the attendees cooking it; it's only a label". The brief's loose
  uses of "the cook" (whoever uses the cooking view, in the dietary needs,
  person note and notes paragraphs) are reworded so they don't read as this
  field ("whoever is cooking", "in the cooking view"). In code, `cookIds` on
  the mealtime, as `attendeeIds` is for eaters; in the UI, "Who's cooking"
  and "Cooking: …".
- **The field:** `Mealtime.cookIds: string[]`, attendee IDs, in the
  holiday's attendee order, each once. `[]` is none. It's per mealtime.
- **Only a label:** the engine ignores it, so no servings, shopping list,
  shortfall or warning changes. A cook need not be an eater and isn't added
  to the eaters. No nag for an empty list.
- **Storage:** a `cookIds` list on each mealtime inside the existing meal
  item, absent when empty (`omitempty`). A mealtime stored before reads back
  with `[]`. No migration.
- **API:** `Mealtime` requires `cookIds` (`maxItems: 100`, UUIDs), like
  `attendeeIds`, so every meal `PUT` sends them back and a client that leaves
  them out can't clear them by accident; the Lambda itself stores a missing
  list as `[]`. The Lambda checks them as it checks `attendeeIds`: UUIDs, at
  most 100, none repeated. As for eaters, the Lambda doesn't check they're
  attendees of the holiday (DESIGN §5.2: references may dangle); the MCP
  tools check that before writing, as they do for `attendeeIds`.
- **Deleted attendee:** a cook ID that isn't an attendee any more is ignored
  wherever cooks are shown, and the editor's save drops it (`mealFields`
  already does this for eaters). The People page's delete flow is unchanged:
  it lists and strips eaters, and leaves cooks to this rule.
- **Editor:** a *Who's cooking* fieldset below *Who's eating*, built the
  same way:
  - one day: a checkbox list of attendees with decorative person icons,
    and a *No one* shortcut; no *Everyone*
  - several days: the `WhoIsEating` grid, made to edit either list (a
    `field` prop, `attendeeIds` or `cookIds`, with its own caption), with
    the same keyboard and phone behaviour and the same whole-column
    toggles, but no whole-row (per-day *Everyone*) toggle
  - a day added to a series starts with no cooks (`regenerate`); eaters
    keep their copy-from-the-nearest-day rule. A day kept or brought back
    keeps its cooks
  - cook changes are edits: `saveable` compares `mealFields`, which now
    carries `cookIds`, so the unsaved status and leave guard follow
  - a kept draft from before cooks loads with `cookIds: []`
- **Away cooks:** the existing *Away that day* list, moved to below *Who's
  cooking* so it covers both, also flags each cook away on their mealtime's
  day: "Bob is away on Sat 26 Dec (cooking)", in `--color-warning`, with no
  Remove button. Eater flags keep their Remove. The planner's "Bob away" on
  chips stays about eaters only.
- **Display:** "Cooking: Ann, Bob", names in attendee order, through one
  `CookList` component. With person icons on the Overview's next 48 hours
  and in the cooking view's header; text only on the planner chip, which
  has no room. Nothing when there are no cooks. The meal page is the meal
  editor, whose *Who's cooking* control shows them, so it has no extra line.
  The existing "Cook" links to the cooking view stay as they are. The
  planner's highlight can also pick a cook or help yourself, fading the
  mealtimes they don't cook or that aren't help yourself
  ([COOK_HIGHLIGHT.md](COOK_HIGHLIGHT.md)).
- **MCP:**
  - `get_meals` gives each mealtime `cooks`, when it has any: each cook's
    `id` and `name`, in attendee order, with `away: true` for one away that
    day, as `attendees` does. Compact mode keeps `cooks` as names only, as it
    keeps `away`.
  - `create_mealtime` takes optional `cookIds` (default none) and
    `update_mealtime` takes `cookIds` to set them (`[]` clears), checked
    against the holiday's attendees before any write. `cookIds` alone is a
    change. A retried `create_mealtime` compares `cookIds` too.
  - Every tool that rewrites a meal's mealtimes (`update_meal`,
    `update_mealtime`, `delete_mealtime`) carries each mealtime's `cookIds`
    through; `create_meal` makes mealtimes with none.
  - The server instructions' *Terms* say a mealtime can have cooks, only a
    label, and the "only for the cook" wording matches the brief.
- **Help yourself:** a mealtime marked *Help yourself* is one the eaters
  make themselves (make-it-yourself meals).
  - **Term:** *help yourself* in PROJECT_BRIEF.md, next to *cooks*: "a
    mealtime marked help yourself is one its eaters make themselves; it's
    only a label". In code, `helpYourself`; in the UI, "Help yourself".
  - **Only a label,** like cooks: no change to servings, shopping lists or
    shortfalls, and no warnings.
  - **The field:** `Mealtime.helpYourself: boolean`, its own field, not a
    special ID in `cookIds`. It's independent of `cookIds`: either, both or
    neither.
  - **Storage and API:** `Mealtime` in `openapi.yaml` requires
    `helpYourself`, as it does `cookIds`, so a `PUT` that leaves it out
    can't clear it by accident. In Go, `HelpYourself bool` with
    `json:"helpYourself"` and `dynamodbav:"helpYourself,omitempty"`: stored
    only when true, so a mealtime stored before reads back `false`. No
    migration. Old drafts in `meal-drafts.ts` load with `false`; the
    engine's test builders default to `false`.
  - **Editor:** one more entry in *Who's cooking*, presented like an
    attendee, not a separate control: the **first** row of the one-day
    checkbox list, in the same row style, and the **first** column of the
    series grid, one cell per day. Its icon is a distinct one from the
    person-icon family (two people or a plate), not initials. Ticking it
    leaves the attendee entries alone, and the reverse. *No one* clears it
    as well as the cooks. Changing it is an edit (`mealFields` carries it).
    It's never flagged in *Away that day*.
  - **New series day:** a new day copies `helpYourself` from the nearest
    existing day, as its eaters are copied in `regenerate` (`false` when
    there's none), while its cooks start empty. A kept or brought-back day
    keeps its own value.
  - **Display,** through `CookList` wherever cooks are shown: cooks only,
    "Cooking: Ann, Bob"; help yourself only, "Help yourself"; both,
    "Cooking: Ann, help yourself"; neither, nothing. All text in `en.ts`.
  - **MCP:** `get_meals`, full and compact, gives `helpYourself: true`
    alongside `cooks` when set; `create_mealtime` takes optional
    `helpYourself` (default `false`) and `update_mealtime` takes it to set
    or clear, independent of `cookIds`; `helpYourself` alone is a change,
    and a retried `create_mealtime` compares it. Every mealtime rewrite
    carries it through. The tool descriptions and the server instructions'
    *Terms* say so.
- **Seed:** `make seed-test` gives a few sample mealtimes cooks, one of them
  a cook who isn't eating, and marks one help yourself.
- **Follow-up, not built:** a "my cooking" view or filter, which needs a
  link between a user and an attendee that doesn't exist yet. It goes in
  TODOs.md.

## Checklist

- [x] **1. Schema and types.** `cookIds` on `Mealtime` in `openapi.yaml`
  (required, `maxItems: 100`, UUID items, "unique within the mealtime (the
  Lambda checks); only a label"); run `make api-types`. Add `cookIds: []` to
  every fixture and caller that builds a mealtime, so the typecheck passes:
  `src/lib/model/mealtimes.ts`'s `Mealtime`, the meal editor's seeds,
  `meal-draft.ts`, `AttendeeList.svelte`'s `without` (spreads, so keeps
  them), the engine's test builders, MCP's mealtime builders, and
  `tests/e2e/mock-api.ts` and `fixtures.ts`.
  - Tests first (`src/lib/api/openapi.test.ts`): a mealtime without
    `cookIds` fails; with `[]` and with two UUIDs passes; a non-UUID and 101
    entries fail.
  - Files: `terraform/module/meal-planner/openapi.yaml`,
    `src/lib/api/types.ts` (generated), the fixtures and builders above.
- [x] **2. Go model, validation and storing.** `Mealtime.CookIDs`
  (`json:"cookIds"`, `dynamodbav:"cookIds,omitempty"`), written as `[]` when
  nil by `MarshalJSON`; `validate.MealInput` checks each mealtime's
  `cookIds` with the same rule as `attendeeIds` (`MaxMealtimeCooks = 100`).
  - Tests first (`backend/internal/model/model_test.go`,
    `backend/internal/validate/validate_test.go`,
    `backend/internal/store/dynamodb_test.go`,
    `backend/cmd/holidays/handler_test.go`): cooks survive a DynamoDB round
    trip; an empty list has no attribute; a mealtime stored without one reads
    back with `"cookIds":[]`; a repeated cook, a non-UUID and 101 cooks are a
    `400` naming the field; a cook who isn't an eater is accepted; a missing
    list is stored as none.
  - Files: `backend/internal/model/model.go`, `model_test.go`,
    `backend/internal/validate/validate.go`, `validate_test.go`,
    `backend/internal/store/dynamodb_test.go`,
    `backend/cmd/holidays/handler.go` (if it needs to default the list),
    `handler_test.go`.
- [x] **3. Engine ignores cooks.** No engine code should change; this pins
  it.
  - Tests first (`src/lib/engine/properties.test.ts`, or
    `consumption.test.ts`): a random holiday's plan is the same with random
    `cookIds` on its mealtimes as with none; a cook who isn't eating adds no
    servings.
  - Files: those tests, `src/lib/engine/test/facts-builder.ts` (a `cookIds`
    option, default `[]`).
- [x] **4. Pure helpers.** `cooksOf(mealtime, attendees)` in
  `src/lib/model/eaters.ts`, like `eatersOf` (attendee order, indexes,
  dangling IDs left out); `awayCooks` in `src/lib/model/away.ts`, like
  `awayEaters`; `regenerate` gives a new day `cookIds: []` and keeps a kept
  day's; `mealFields` sends `cookIds` in attendee order without dangling IDs;
  `meal-drafts.ts` loads an old draft's mealtimes with `cookIds: []`.
  - Tests first (`src/lib/model/eaters.test.ts`, `away.test.ts`,
    `mealtimes.test.ts`, `src/lib/components/meal-draft.test.ts`,
    `src/lib/stores/meal-drafts.test.ts`): the cases above, plus a duplicate
    ID counted once, and a series range change bringing back a removed day
    with its cooks.
  - Files: those modules and tests.
- [x] **4a. Help yourself: data and pure helpers.** The shape of tasks 1, 2
  and 4 for `helpYourself`.
  - Schema and types: `helpYourself` on `Mealtime` in `openapi.yaml`
    (required, `type: boolean`, "the eaters make their own; only a label,
    independent of cookIds"); run `make api-types`. Add
    `helpYourself: false` wherever task 1 added `cookIds: []`:
    `src/lib/model/mealtimes.ts`'s `Mealtime`, the meal editor's seeds,
    `meal-draft.ts`, the engine's test builders
    (`src/lib/engine/test/facts-builder.ts`, a `helpYourself` option,
    default `false`), MCP's mealtime builders (`meals.ts`' `editorFields`,
    `createMeal`, `addedMealtime`), and `tests/e2e/mock-api.ts` and
    `fixtures.ts`.
  - Go: `Mealtime.HelpYourself` (`json:"helpYourself"`,
    `dynamodbav:"helpYourself,omitempty"`); no validation beyond the JSON
    type; `putMeal` stores a missing value as `false`.
  - Helpers: `regenerate` gives a new day the nearest existing day's
    `helpYourself` (`false` with none) and `cookIds: []`, keeps a kept or
    brought-back day's, and copies it on the invalid-range path;
    `mealFields` sends it; `meal-drafts.ts` loads an old draft's mealtimes
    and removed days with `helpYourself: false`.
  - Tests first:
    - `src/lib/api/openapi.test.ts` and `api_routes.tftest.hcl`: `Mealtime`
      requires `helpYourself`, a boolean.
    - `backend/internal/model/model_test.go`,
      `backend/internal/store/dynamodb_test.go`,
      `backend/cmd/holidays/handler_test.go`: `true` survives a DynamoDB
      round trip; `false` has no attribute; a mealtime stored without one
      reads back `"helpYourself":false`; a non-boolean is a `400`;
      help yourself with cooks, and with no eaters, is accepted.
    - `src/lib/engine/properties.test.ts`: the plan is the same with random
      `helpYourself` as without.
    - `src/lib/model/mealtimes.test.ts`: a new day copies a neighbour's
      `true` and starts with no cooks; a kept day keeps its own; a brought
      back day keeps its own.
    - `src/lib/components/meal-draft.test.ts`: `mealFields` sends it, with
      and without cooks.
    - `src/lib/stores/meal-drafts.test.ts`: an old draft loads with
      `false`.
  - Files: `terraform/module/meal-planner/openapi.yaml`,
    `src/lib/api/types.ts` (generated), `backend/internal/model/model.go`,
    `backend/cmd/holidays/handler.go`, `src/lib/model/mealtimes.ts`,
    `src/lib/components/meal-draft.ts`, `src/lib/stores/meal-drafts.ts`,
    `backend/mcp/src/meals.ts` (builders only), the fixtures and builders
    above, and the tests named.
- [x] **5. Editor: *Who's cooking*.** The fieldset below *Who's eating*: the
  one-day checkbox list with *No one*, and the series grid through
  `WhoIsEating` with a `field` prop. Cook changes mark the draft edited.
  *Help yourself* is the list's first row, in the same style, and the grid's
  first column, with a distinct non-initials icon; *No one* clears it too;
  changing it marks the draft edited.
  - Tests first (`src/lib/components/MealEditor.svelte.test.ts`,
    `WhoIsEating.svelte.test.ts`): ticking a cook saves `cookIds` and leaves
    `attendeeIds` and servings alone; *No one* clears cooks only; there's no
    *Everyone* for cooks; the grid sets one day's cook and a whole column;
    a new series day starts with no cooks while its eaters are copied;
    changing only cooks shows "Unsaved changes" and the leave guard asks,
    and undoing it doesn't; a deleted attendee's cook ID is dropped on save;
    the fieldset and grid are labelled ("Who's cooking", the grid's caption)
    and work from the keyboard. *Help yourself*: it's the first checkbox and
    the first grid column; ticking it saves `helpYourself: true` and leaves
    `cookIds`, `attendeeIds` and servings alone, and ticking a cook leaves it
    alone; it saves with a cook; *No one* clears it and the cooks; the grid
    sets it per day and by whole column; a new series day copies it from its
    neighbour with no cooks; changing only it shows "Unsaved changes"; its
    icon isn't initials and is decorative.
  - Files: `src/lib/components/MealEditor.svelte`, `WhoIsEating.svelte`,
    their tests, `src/lib/i18n/en.ts` (`meal.cooking`, `meal.cookGrid.*`,
    `meal.helpYourself`), and the icon's component if the person-icon family
    lacks a two-people or plate icon.
- [x] **6. Editor: away cooks.** The *Away that day* list moves below *Who's
  cooking* and adds a flag per away cook, worded with "(cooking)", with no
  Remove button.
  - Tests first (`MealEditor.svelte.test.ts`): an away cook is flagged with
    "(cooking)" and has no button; an away eater keeps Remove; someone away
    who both eats and cooks gets both lines; unticking the cook clears the
    flag; a series flags per day; *Help yourself* is never flagged.
  - Files: `MealEditor.svelte`, its test, `en.ts` (`meal.away.cookFlag`).
- [x] **7. Display.** A `CookList` component ("Cooking: Ann, Bob", with
  optional person icons, nothing when empty), and its use on the planner
  chip (text only), Next 48 hours (with icons) and the cooking view header
  (with icons). The chip's and next-48-hours item's data gain `cooks` from
  `cooksOf` and the mealtime's `helpYourself`, and `CookList` takes both:
  "Cooking: Ann, Bob", "Help yourself", "Cooking: Ann, help yourself", or
  nothing.
  - Tests first (`src/lib/components/CookList.svelte.test.ts`,
    `planner-grid.test.ts`, `PlannerCell.svelte.test.ts`,
    `next-48-hours.test.ts`, `Next48Hours.svelte.test.ts`,
    `src/lib/plan/cooking.test.ts`, `CookingView.svelte.test.ts`): names in
    attendee order; icons only where asked; nothing with no cooks or only
    deleted ones; a cook who isn't eating is shown but not in the eaters
    row or servings; the "Cook" link is unchanged; colours come from theme
    variables. Help yourself alone, with cooks, and with only deleted cooks
    ("Help yourself") each show the right wording on the chip, Next 48 hours
    and the cooking view header.
  - Files: `src/lib/components/CookList.svelte` and its test,
    `planner-grid.ts`, `PlannerCell.svelte`, `next-48-hours.ts`,
    `Next48Hours.svelte`, `src/lib/plan/cooking.ts`, `CookingView.svelte`,
    their tests, `en.ts` (`cooks.label`, `cooks.helpYourself`,
    `cooks.withHelpYourself`).
- [x] **8. MCP.** `get_meals`' `cooks` and `helpYourself` (full and
  compact); `create_mealtime`'s and `update_mealtime`'s `cookIds` and
  `helpYourself`; every mealtime rewrite carries both; tool descriptions and
  the server instructions' *Terms*.
  - Tests first (`backend/mcp/src/views.test.ts`, `meals.test.ts`,
    `reads.test.ts`): `cooks` lists id and name in attendee order with
    `away: true` when away, and is left out when empty or all dangling;
    compact gives names only; `update_mealtime` with `cookIds` alone sets
    them and keeps the eaters, `[]` clears, an unknown or repeated ID is a
    tool error before any write; `create_mealtime` defaults to none and
    takes `cookIds`; `update_meal`'s time move and `delete_mealtime` keep the
    other mealtimes' cooks; a retried `create_mealtime` with other cooks is
    an error. Help yourself: `get_meals` gives `helpYourself: true`, full
    and compact, and leaves it out when false; `update_mealtime` with
    `helpYourself` alone sets or clears it and keeps the cooks and eaters,
    and `cookIds` alone keeps it; `create_mealtime` defaults it to `false`
    and takes it with or without `cookIds`; every rewrite keeps it; a
    retried `create_mealtime` with another value is an error.
  - Files: `backend/mcp/src/views.ts`, `meals.ts`, `reads.ts` (the
    `get_meals` description), `instructions.ts`, their tests.
- [x] **9. Seed.** Cooks on a few sample mealtimes, one not eating, and one
  mealtime marked help yourself.
  - Tests first: extend the seed check if `make validate` has one; otherwise
    run the jq locally and check each `cookIds` is an `L` of `S` and each
    `helpYourself` a `BOOL` that's `true`.
  - Files: `scripts/seed-test.jq`.
- [x] **10. End-to-end.** In Playwright, on desktop and a phone-sized
  viewport: set a one-day meal's cooks, save, and see "Cooking: …" on the
  planner chip and in the cooking view; set a series' cooks in the grid by
  keyboard; an away cook's "(cooking)" flag; changing only cooks then Back
  asks. Help yourself: tick it alone, save, and see "Help yourself"; tick it
  with a cook and see "Cooking: Ann, help yourself"; tick it on a series
  day, add a day next to it, and see the new day ticked with no cooks.
  - Files: `tests/e2e/meals.test.ts`, `multi-day.test.ts`,
    `cooking.test.ts`, `away.test.ts` or a new `cooks.test.ts`,
    `tests/e2e/mock-api.ts`.
- [x] **11. Docs.**
  - PROJECT_BRIEF.md: *cooks* under *Mealtime*, and *help yourself* next to
    it; the loose uses of "the cook" reworded.
  - DESIGN.md: §2.2 `Mealtime.cookIds` and `Mealtime.helpYourself`; §2.3
    cooks and help yourself are only labels, and the dangling rule; §4 the
    nested attributes (`helpYourself` only when true); §5.2 the schema
    limit, the Lambda's check and `Mealtime` requiring `cookIds` and
    `helpYourself`; §7.4 the meal editor's *Who's cooking* with its *Help
    yourself* entry and the series copy rule, away-cook flags, the display
    wordings on the planner chip, the cooking view and the Overview; the
    loose "the cook" wording.
  - MCP.md: `get_meals`' `cooks` and `helpYourself`, and `cookIds` and
    `helpYourself` on `create_mealtime` and `update_mealtime`.
  - TODOs.md: remove "Whose the cook?"; add "My cooking", a view or filter
    of the mealtimes the signed-in user cooks, which first needs a link
    between a user and an attendee.
  - Check markdownlint and cSpell.
- [x] **12. Verify.** Run `make test`, `make test-e2e`, `make deploy-test`
  and `make seed-test`. Check the "You can" items in the test environment:
  the editor, planner, Overview and cooking view through Playwright on
  desktop and a phone-sized viewport, in light and dark mode, including a
  meal stored before cooks and help yourself; the tools through the
  `meal-planner-test` MCP server (`update_mealtime` and `create_mealtime`
  with `cookIds` and `helpYourself`, then `get_meals`, compact and not).
  Then open the PR.
