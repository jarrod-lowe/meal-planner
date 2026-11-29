# Phase 9: Hardening and polish

**Goal:** make what's built sturdier and easier to live with: optional meal
names, accessibility checks on every flow, engine property tests and
profiling, a smoke test against the test environment, and a cost and security
review, plus the small follow-ups earlier phases left.

The phase has no single "You can" list in
[IMPLEMENTATION_PLAN.md](IMPLEMENTATION_PLAN.md). Its items, made checkable,
are that you can:

- add a meal without a name, and recognise it everywhere by its recipe, with
  the slot and date where they're needed
- use every view with the keyboard alone, with no axe violations in any E2E
  flow
- trust the engine on random holidays (no upcoming shortfalls for covered
  ingredients when every trip buys its list), and on one ten times the
  expected size
- run a smoke test against the test environment after each deploy
- see the Lambdas, logs, IAM policies and throttling reviewed, with any
  changes made

Source: [IMPLEMENTATION_PLAN.md](IMPLEMENTATION_PLAN.md), phase 9. Design
references: DESIGN §2.2 (`Meal.name`), §3.4 (the mealtime tie-break), §3.1 and
§3.7 (shortfall order, performance), §5.2 (name lengths), §6 and §8 (Lambdas,
IAM, API Gateway), §7.3 (refetch on focus), §7.4 (planner grid, meal editor,
recipe editor, shopping mode, stock, overview, people), §7.6, §9 and §10.

This phase is stacked on phase 8.2. It's rebased onto `main` once that merges.

## Already done

Three phase 9 items were built in earlier phases, so they get no tasks here
beyond what optional meal names change in them:

- **Attendee deletion:** `AttendeeList.svelte` lists the attendee's meals,
  takes the attendee off each (a `PUT` per meal), then deletes it.
- **"Used in":** `RecipeUsage.svelte` on the recipe editor.
- **Deleting a trip with purchases:** `TripSheet.svelte`'s confirm counts them
  ("Its 3 recorded purchases will stop counting.").

## Decisions

These follow DESIGN, or settle what it leaves open. Where the recommended
answer to an [open question](#open-questions-for-the-human) is assumed, the
decision says so; the plan changes if the human answers differently.

- **Meal name on the wire:** `name` stays a required string, and may be empty
  (assumes question 1).
  - `openapi.yaml` gains an `OptionalName` schema (`maxLength: 100`, no
    `minLength`), used by `Meal.name` and `MealInput.name`. Every other name
    keeps `Name` (1–100).
  - The Lambda's `validate.MealInput` uses a new `validate.OptionalName`: empty
    passes; otherwise at most 100 characters and not only whitespace, so `""`
    is the one nameless form. The editor trims before sending.
  - Stored meals keep their names; there's no migration (question 2).
- **How a nameless meal is shown** (assumes question 3): one pure helper,
  `src/lib/components/meal-label.ts`, gives every view the same text.
  - `mealLabel(meal, recipes)`: the name if it has one; else the recipe's
    name; else the slot ("Dinner"). A missing recipe counts as none.
  - `mealLabelOn(meal, mealtime, recipes)`: the label plus the slot and day,
    "Pancakes · Breakfast, Sat 2 Jan", leaving out the slot when the label
    already is the slot ("Dinner, Sat 2 Jan"). With `null` for the mealtime it
    labels the whole meal: its one day, or a series' range ("Pancakes ·
    Breakfast, 2–5 Jan").
  - **Named meals are unchanged** everywhere: only a nameless meal gets the
    fallback, so phases 5–8's text and tests stand for named meals.
- **Where each is used** (assumes question 3):
  - **Planner chips:** a nameless chip has no name line; the recipe line (or
    *No recipe yet*) leads, so the chip stays as short as it can be. The
    table's row and column headers give the day and slot. A continued chip in
    a bar keeps its recipe as visually hidden text, so its link name still
    says what it is. The phone list's cards show the recipe the same way.
  - **Outside the dates:** `mealLabel` and the date, as now.
  - **Meal editor:** the heading and `<title>` use `mealLabelOn` for the whole
    meal (`null`, so a series names its range, "Pancakes · Breakfast,
    2–5 Jan"); a named meal's stay its plain name. The delete confirm,
    "Delete Pancakes?", uses `mealLabel`.
  - **Overview shortfall cards:** the heading is `mealLabelOn` for a nameless
    meal, since a recipe alone doesn't say which day; a named meal keeps its
    name, with the day only when it has several mealtimes.
  - **Warnings:** a meal's warnings use `mealLabelOn` with its first mealtime
    at or after now (or its last) for a nameless meal; `meal-without-recipe`
    becomes "Breakfast, Sat 2 Jan has no recipe yet."
    `mealtime-without-attendees` uses the warning's own mealtime, and reads
    "No one is eating Pancakes · Breakfast, Sat 2 Jan." with no second day.
  - **Next 48 hours:** a nameless row links its recipe text (or *No recipe
    yet*) to the editor, without repeating it; the time is already on the
    row.
  - **Stock history:** a mealtime entry uses `mealLabel`; the entry already
    shows its time.
  - **Finish summary:** `mealLabel`, then the day and time as now ("Pancakes ·
    Fri 1 Jan 08:00").
  - **"Used in" and the attendee deletion list:** `mealLabelOn`, since every
    entry there has the same recipe or none.
  - **Toasts:** the meal editor passes `mealLabel` as the mutation's `label`,
    so "Couldn't save Pancakes" rather than "a meal".
- **Meal editor's name field** (assumes question 4): empty for a new meal, with
  no suggestion, and labelled "Name (optional)". `suggestName`,
  `suggestedName`, `nameEdited` (in `MealEditor.svelte` and the restored
  drafts in `meal-drafts.ts`) and `meal.suggestedName` go. Over 100
  characters is still an error; empty isn't.
- **Engine tie-break** (assumes question 5): mealtimes at the same time sort by
  slot (in `MEAL_SLOTS` order), then meal ID, then mealtime ID, the planner's
  and next 48 hours' order. `compareEvents` in `events.ts` and the shortfall
  sort in `plan.ts` both change, and the mealtime event carries the meal's
  `slot` and `id` in place of `mealName`. `MEAL_SLOTS` comes from
  `src/lib/model/slots.ts`, which imports nothing from Svelte or the DOM.
- **Seed:** `scripts/seed-test.jq` leaves every meal's name empty, except the
  parallel dinners, named "Dinner A" and "Dinner B" to show a name still
  works.
- **Accessibility:** every E2E file runs `expectNoAxeViolations` on each view
  and open sheet or dialog it visits, at both projects. The keyboard-only pass
  is done by the agent in the browser, view by view, and each problem found
  becomes a component or E2E test, then a fix. Keyboard E2E tests cover each
  view's main task (question 6).
- **Engine property tests** use `fast-check` (a new dev dependency, latest
  release) in `src/lib/engine/properties.test.ts`, with the facts builder.
  Arbitraries keep holidays small (up to 5 ingredients, 8 meals, 4 trips) so
  the test runs in a second or two, with a fixed seed in CI.
- **Profiling:** a `vitest bench` file, not part of `make test`, plans a
  synthetic holiday ten times §3.7's size. The numbers go in §3.7; a memo is
  added only if a full plan takes more than 30 ms (question 7, as the human
  decided: the measured 22 ms is accepted, with no optimisation).
- **Smoke test** (assumes question 8): a third Playwright config,
  `playwright.smoke.config.ts`, runs `tests/smoke/` against
  `meal-planner-test.wildsea.lowe.kiwi` with a real Cognito login, read-only:
  sign in, open the seeded holiday, see the plan, a trip's list, stock and
  Overview. `make test-smoke` runs it, and `make deploy-test` runs it last.
  The user's email and password come from a gitignored `.env.smoke`.
- **Cost and security review:** read-only AWS CLI only, with the
  `meal-planner-ro` profile. Findings go in the PR body; changes are Terraform
  through the Make targets, each with a `terraform test`.
- **Small follow-ups** from earlier phases, each its own item: HolidayNav's
  disabled branch, `WhoIsEating.svelte`'s `.scroll`, the phone tab bar's
  columns, and fonts for Linux E2E.

## PR 9.1: Optional meal names

- [x] **1. Optional name in the API.** `OptionalName` in
      `terraform/module/meal-planner/openapi.yaml` for `Meal` and `MealInput`;
      `validate.OptionalName` and `validate.MealInput` in
      `backend/internal/validate/validate.go`; `make api-types`.
  - Tests first: table-driven Go checks that a meal with `""` passes, one of
    100 characters passes, 101 fails, and `"   "` fails; that a trip, an
    attendee, a recipe and an ingredient still need a name; a handler test
    with the fake store that a nameless meal is created and read back with
    `"name": ""`; a `terraform test` in `api_routes.tftest.hcl` that the
    imported `MealInput` model's `name` has no `minLength` and `TripInput`'s
    still has 1.
- [x] **2. Engine tie-break.** `src/lib/engine/events.ts` (`compareEvents`,
      the mealtime event) and the shortfall sort in `src/lib/engine/plan.ts`.
  - Tests first: Dinner A and Dinner B at the same time report the shortfall
    on the one in the earlier slot, then the lower meal ID, whatever their
    names; two nameless meals sort the same way; the order is the same for
    every input order of the facts; existing tests that relied on name order
    are updated to say which they now rely on.
- [x] **3. Meal labels.** A pure `src/lib/components/meal-label.ts` with
      `mealLabel` and `mealLabelOn`, and its strings in `src/lib/i18n/en.ts`.
  - Tests first: a named meal gives its name; a nameless one its recipe, or
    the slot with no recipe or a missing one; `mealLabelOn` for one
    mealtime's day, the whole meal (`null`) on one day and a series' range,
    and a slot-only label without the slot twice.
- [x] **4. Meal editor.** `MealEditor.svelte`, `meal-draft.ts`,
      `src/lib/stores/meal-drafts.ts`: an empty, optional name with no
      suggestion; the heading, title, delete confirm and toast labels from
      `meal-label.ts`.
  - Tests first: a new meal's name is empty and stays empty when the slot or
    dates change; saving with no name sends `""`; spaces are trimmed to `""`;
    101 characters is an error; the heading of a nameless meal is
    "Pancakes · Breakfast, Sat 2 Jan"; a restored draft from before the change
    (with `nameEdited`) still loads.
- [x] **5. Planner.** `PlannerCell.svelte`, `PlannerGrid.svelte` and
      `planner-grid.ts`: nameless chips, continued chips' hidden recipe, and
      the outside-the-dates list.
  - Tests first: a nameless chip has no name line and its link name starts
    with the recipe; a named chip is unchanged; a continued chip's link name
    includes the recipe; the phone card; the outside-the-dates entry.
- [x] **6. Overview, stock, trips and people.** `ShortfallList.svelte`,
      `WarningList.svelte`, `Next48Hours.svelte`, `StockHistory.svelte`,
      `finish-summary.ts`, `RecipeUsage.svelte`, `AttendeeList.svelte`.
  - Tests first, per component: a nameless meal's text as the decisions give
    it, and a named meal's unchanged; Next 48 hours links the recipe text
    once; the finish summary's shortfall line.
- [x] **7. Seed.** `scripts/seed-test.jq` leaves names empty except Dinner A
      and Dinner B.
  - Tests first: none exist for the seed; a `jq` check run against its
    output (with fixed inputs) that only the two dinners have names, then
    `make seed-test` in item 10.
- [x] **8. DESIGN.md.** §2.2 (`name` optional, may be empty), §3.4 and §3.1's
      shortfall order (the new tie-break), §5.2 (meal names 0–100), §7.4
      (planner chips, the meal editor's name, and how each view shows a
      nameless meal); IMPLEMENTATION_PLAN's "Optional meal names" marked done.
  - Tests first: none (docs); markdownlint and cSpell pass.
- [x] **9. E2E.** With the mocked API: add a meal with no name, see its chip
      by recipe on the planner, its shortfall card and warning on Overview,
      and its stock history entry; give it a name and see the name instead;
      axe on the planner and editor, at both projects.
- [x] **10. Deploy and verify (human).** The agent runs `make deploy-test` and
      `make seed-test`; the human adds a nameless meal and checks each place
      it shows.
- [x] **11. PR and review.** Open the PR; Codex loop.

## PR 9.2: Accessibility and UI follow-ups

- [x] **12. Axe everywhere.** Add `expectNoAxeViolations` where flows lack it:
      `tests/e2e/planner-layout.test.ts`, People, the recipe editor and
      picker, and every open sheet and dialog not yet checked.
  - Tests first: these are the tests; each new check runs before any fix it
    needs.
- [x] **13. Keyboard-only pass.** The agent works through each view (holiday
      list, Overview, plan, meal editor, recipe list and editor, ingredients,
      trips, trip page, stock and history, people, login) with the keyboard
      alone, at both viewports. Each problem gets a failing test, then a fix.
  - Tests first: a keyboard E2E per view's main task, with no mouse: add a
    meal from the grid with arrow keys and Enter; add a recipe line with
    Enter; record a purchase with **Got it**; add stock; delete an attendee.
- [x] **14. HolidayNav cleanup.** Remove the disabled "coming soon" branch
      from `HolidayNav.svelte`, `holiday.nav.comingSoon` from `en.ts`, and
      the optional `href`.
  - Tests first: the existing test that no link says "coming soon" becomes
    a type check that every section has an `href`.
- [x] **15. WhoIsEating overflow.** `position: relative` on `.scroll` in
      `WhoIsEating.svelte`, so its visually hidden cell text can't widen the
      page.
  - Tests first: an E2E at 320 px wide with a long attendee name and a
    series, asserting the page doesn't scroll sideways.
- [x] **16. Phone tab bar.** `grid-template-columns: repeat(5, minmax(0,
      1fr))` in `HolidayNav.svelte`.
  - Tests first: an E2E at 320 px with the Overview badge showing, asserting
    each tab fits and the bar doesn't overflow.
- [x] **17. Fonts for Linux E2E.** Install `fonts-dejavu-core` in the E2E job
      of `.github/workflows/pr-checks.yaml`, so layout tests see the same
      fonts as any Linux run.
  - Tests first: none (CI); the E2E job passes.
- [x] **18. More browsers** (only if question 9 says so). Firefox and WebKit
      projects in `playwright.config.ts`, and their install in CI.
  - Tests first: the existing E2E suite on the new projects; the meal
    editor's Leave dialog after browser Back (question 10).
- [x] **19. DESIGN.md.** §7.6 (axe on every flow, the keyboard pass), §10
      (the browsers), and §7.4 for anything the keyboard pass changed.
  - Tests first: none (docs); markdownlint and cSpell pass.
- [ ] **20. PR and review.** Open the PR; Codex loop.

## PR 9.3: Engine robustness

- [x] **21. Property tests.** `fast-check` as a dev dependency;
      `src/lib/engine/properties.test.ts`, with arbitraries over the facts
      builder.
  - Tests first, as properties:
    - with every trip `planned` and nothing recorded, no upcoming shortfall
      for an ingredient at a mealtime with a covering trip at or before it
    - recording each trip's list as purchases and marking it `done` gives the
      same stock balances and no new shortfalls
    - planning is deterministic: shuffling every list in the facts gives an
      equal plan
    - balances never go below 0, and every shortfall's `missing` is over
      `EPSILON`
- [x] **22. Profiling.** `src/lib/engine/plan.bench.ts` plans a synthetic
      holiday of 1,000 mealtimes, 100 trips, 2,000 stock changes and 3,000
      ingredients; results in DESIGN §3.7.
  - Tests first: a plain Vitest test that the synthetic holiday plans
    without warnings it shouldn't have, so the benchmark measures a real
    plan.
- [ ] **23. PR and review.** Open the PR; Codex loop.

## PR 9.4: Smoke test and review

- [x] **24. Smoke test.** `playwright.smoke.config.ts`, `tests/smoke/`, a
      `test-smoke` target in the `Makefile`, run at the end of `deploy-test`;
      `.env.smoke` in `.gitignore`.
  - Tests first: the smoke test itself, run against test once the human has
    made its user (question 8).
- [x] **25. Refetch and conflicts.** Review the 30 s focus refetch and each
      conflict toast against the human's notes from real use (question 11);
      change only what they ask for.
  - Tests first: for each change, a store or component test of the new
    timing or text.
  - No change was made: the human reported no problems.
- [x] **26. Cost and security review.** Lambda memory (128 MB, from read-only
      CloudWatch durations), log retention (14 days), IAM policies against
      §6, and API Gateway throttling (20 a second, burst 40); changes in
      `terraform/module/`.
  - Tests first: a `terraform test` for each changed value or policy.
- [x] **27. DESIGN.md.** §8 and §9 for the smoke test and whatever the review
      changes; §7.3 if the refetch changes.
  - Tests first: none (docs); markdownlint and cSpell pass.
- [ ] **28. Deploy and verify (human).** The agent runs `make deploy-test`,
      which ends with the smoke test; the human reviews the findings.
- [ ] **29. PR and review.** Open the PR; Codex loop.

## Open questions for the human

1. **Is a nameless meal's `name` empty or absent?** **Recommended:** a
   required string that may be `""`. The types stay `name: string`, the Go
   struct needs no pointer, and every reader already handles a string. Absent
   would need `omitempty` and `?:` everywhere for no gain.
2. **Do existing meals keep their names?** Stored meals have suggested names
   like "1 Jan Dinner". **Recommended:** keep them; there's no migration. A
   name can be cleared in the editor, and the test data is reseeded.
3. **What does a nameless meal show in each place?** **Recommended:** its
   recipe's name, or the slot ("Dinner") with no recipe, plus the slot and day
   where nothing else says when ("Pancakes · Breakfast, Sat 2 Jan"): on
   shortfall cards, warnings, the editor heading, "Used in" and the attendee
   deletion list. Planner chips show just the recipe, since the grid gives
   the day and slot. The other way is always showing the slot and day, which
   is longer on every chip.
4. **Should the editor still offer a name?** **Recommended:** no. The field is
   empty and labelled "Name (optional)", with no suggestion, since names are
   rarely helpful. A button to fill in "1 Jan Dinner" could come later.
5. **What does the mealtime tie-break become?** Meal names no longer tell
   Dinner A from Dinner B. **Recommended:** slot, then meal ID, then mealtime
   ID, the planner's and next 48 hours' order, so the meal shown first is the
   one that reports a shared shortfall. Meal IDs are UUIDv7, so the older meal
   wins a tie in the same slot.
6. **How deep is the keyboard-only pass?** **Recommended:** the agent does it
   in a browser at both viewports, and each view's main task gets a
   keyboard-only E2E test; it isn't a full WCAG audit.
7. **What profiling result is good enough?** **Recommended:** a full plan of
   ten times §3.7's size under 10 ms on a laptop; only above that is a memo
   added. The benchmark stays out of `make test`, as timings are flaky in CI.
   **Decided:** the target is now 30 ms at ten times §3.7's size. A full plan
   measured about 22 ms, which the human accepted, with no optimisation.
8. **How does the smoke test sign in, and is it read-only?** **Recommended:**
   the human makes a dedicated user with `make create-user ENV=test`; its
   email and password go in a gitignored `.env.smoke`; `make seed-test` makes
   it a member; the test only reads, so it never changes the seeded data. It
   runs after `make deploy-test`, not after the prod deploy, for now.
9. **Add Firefox and WebKit projects?** This was asked once and never
   answered. **Recommended:** yes, at desktop only, and only for E2E files
   other than the layout ones, so CI time grows by about half; phones keep
   Pixel 7.
10. **Keep the meal editor's 100 ms Leave dialog delay after browser Back?**
    It's a Chromium timing workaround. **Recommended:** keep it, and check it
    on Firefox and WebKit if question 9 adds them, rather than look for an
    event to wait on now.
11. **Has real use shown problems with refetch or conflicts?**
    **Recommended:** keep the 30 s focus refetch and the current toasts unless
    you've seen a problem; tell me what you've seen and item 25 covers just
    that.
