# Unsaved edits

**Goal:** no editor loses work without the user knowing. The app keeps its
two ways of saving, and DESIGN.md states the rule between them: a single
control on a list row saves at once, and anything that opens a form or sheet
has a Save button. Going somewhere else with unsaved edits asks first, as
the meal editor already does. Escape and Cancel are the user saying no, so
they discard without asking.

You can:

- edit a recipe, then follow a link, press Back or close the tab, and be asked
  "Leave without saving?"; *Stay* keeps the edits
- do the same with a trip, stock change or purchase sheet open, or an
  attendee's edit form, the away dates form, the ingredient form or the
  create-holiday form part filled in
- press Back on an Android phone with an edited sheet open, and be asked
- press Escape or Cancel on any of these and have the edits discarded at
  once, with no question
- open any of these, change nothing (or change something and change it
  back), and leave without being asked
- save, then leave, without being asked
- see "Unsaved changes" by the meal and recipe editors' Save buttons while
  there are edits
- leave the meal editor with unsaved edits and be asked as before

This is not a numbered phase in
[IMPLEMENTATION_PLAN.md](IMPLEMENTATION_PLAN.md). It's one change, in one PR,
on the branch `todo-unsaved-edits`.

## Decisions

- **No auto-save.** Considered and rejected (see the TODO it replaces): it
  would put half-made items in the catalogue, which can only hide them; show
  other planners half-typed changes; replace a draft mid-typing on a version
  conflict; still have to skip invalid in-between states; and make
  destructive changes, such as narrowing a meal's dates, instant.
- **The rule, written down:** a new DESIGN.md §7.3 subsection, *Saving*.
  - List row controls (checkboxes, Add, Remove, Delete, the planner's drags)
    save at once.
  - Editors, sheets and inline forms save on Save. Escape and Cancel are a
    deliberate "don't" and discard without asking.
  - Going somewhere else (a link, Back, Forward, reload, closing the tab)
    while one has unsaved edits asks first, since the user may not know a
    save is pending.
- **What counts as unsaved:** the draft differs from what it was opened with,
  compared the way the meal and recipe editors already do (the normalised
  fields that would be sent). Typing a change and undoing it isn't unsaved.
  For a new item, that's the form's starting values, so opening Add trip and
  leaving doesn't ask.
- **One prompt:** the meal editor's existing guard, moved into a shared
  component, with its "Leave without saving?" confirm and *Stay* / *Leave*.
  The message names what's being edited ("Your changes to this recipe will
  be lost."). Save, Delete and an editor's own ways out never ask.
- **Sheets and inline forms** render the guard while they're open with
  edits, so leaving the page from under them asks too.
- **Back on Android closes a sheet, not the page.** Chrome sends an open
  modal dialog a `cancel` event (its close watcher) for the system Back
  gesture, before any navigation, so the page guard never sees it. `Sheet`
  already handles the Escape key in `keydown`, so a `cancel` with no Escape
  before it is Back. While unsaved, that asks "Leave without saving?": *Stay*
  keeps the sheet open, *Leave* closes it. Escape still closes at once.
- **Unsaved status:** the meal and recipe editors' existing status line says
  "Unsaved changes" while there are edits, and clears on save or undo. It
  reads the same `unsaved` value the guard does, so it adds no new state.
  The sheets and inline forms are small enough not to need it.
- **Browser limits:**
  - Reload and tab close use `beforeunload`, which shows the browser's own
    generic prompt; its text can't be set.
  - iOS Safari, and phones that kill a background tab, may not fire it at
    all. Covering those would mean keeping drafts in storage, which is out
    of scope here.

## Checklist

- [x] **1. Shared leave guard.** Move the meal editor's `beforeNavigate`,
  `beforeunload` and Back/Forward settling into `UnsavedGuard.svelte`, with
  props `unsaved`, `message`, and a way for the editor's own exits to leave
  without asking. The meal editor uses it, with no change in behaviour.
  - Tests first (`UnsavedGuard.svelte.test.ts`): a link while unsaved
    cancels and asks; *Stay* keeps the page and focus; *Leave* goes on and
    doesn't ask again; Back asks after settling and *Leave* repeats the same
    history step; a same-path navigation doesn't ask; `beforeunload` is
    only listened for while unsaved; an own exit doesn't ask. The existing
    `MealEditor.svelte.test.ts` leave tests stay green unchanged.
  - Files: `src/lib/components/UnsavedGuard.svelte`, its test,
    `MealEditor.svelte`, `src/lib/i18n/en.ts` (move `meal.leave` to a shared
    `unsaved` block).
- [x] **2. Recipe editor.** Guarded by its existing `dirty`. Its own exits
  (after creating a recipe from the meal editor's detour, and back to the
  meal) don't ask.
  - Tests first (`RecipeEditor.svelte.test.ts`): an edit then a link asks;
    an edit undone doesn't; after a save it doesn't; the detour back to the
    meal doesn't.
  - Files: `RecipeEditor.svelte`, its test, `en.ts`.
- [x] **3. Guard in `Sheet`.** An `unsaved` prop. While open and unsaved, the
  sheet renders `UnsavedGuard`, and a `cancel` event with no Escape before it
  (Android Back) asks "Leave without saving?" instead of closing.
  - Tests first (`Sheet.svelte.test.ts`): Escape closes at once, unsaved or
    not; a bare `cancel` while unsaved asks, *Stay* keeps it open with focus
    back, *Leave* closes and fires `onclose`; a bare `cancel` while not
    unsaved closes; an Escape a picker used is left to it; a link while
    unsaved asks; once closed, a link doesn't.
  - Files: `src/lib/components/Sheet.svelte`, its test.
- [x] **4. The sheets.** `TripSheet`, `StockChangeSheet` and `PurchaseSheet`
  work out `unsaved` against what they opened with and pass it to `Sheet`.
  - Tests first (each sheet's test): an edit then a link asks; no edit, or
    an edit undone, doesn't; for a new item, the defaults alone don't; an
    edit then Escape or Cancel closes without asking; after Save, a link
    doesn't ask.
  - Files: the three sheets and their tests.
- [x] **5. Inline forms.** The attendee edit form (name, initials, note),
  `AwayDates` and `IngredientForm`, in each place they're used, render the
  guard while open with edits.
  - Tests first (`AttendeeList.svelte.test.ts`, which covers `AwayDates`,
    and a new `IngredientForm.svelte.test.ts`): as for the sheets.
  - Files: `AttendeeList.svelte`, `AwayDates.svelte`, `IngredientForm.svelte`,
    their tests.
- [x] **6. Create-holiday form.** The guard while a name or dates are typed.
  - Tests first (`CreateHolidayForm.svelte.test.ts`): a typed name then a
    link asks; after creating, no.
  - Files: `CreateHolidayForm.svelte`, its test.
- [x] **7. Unsaved status.** "Unsaved changes" in the meal and recipe
  editors' existing status line, from the same `unsaved` value, cleared by a
  save or undo.
  - Tests first: the line shows after an edit and clears on save and undo.
  - Files: `MealEditor.svelte`, `RecipeEditor.svelte`, `en.ts`, their tests.
- [x] **7a. One question for nested guards.** Found in item 5: the ingredient
  form inside a sheet or the recipe editor renders its own guard, so with
  both unsaved, a link opens two "Leave without saving?" questions and
  *Leave* has to be pressed twice. Only one guard asks for a navigation, and
  *Leave* lets every guard through for it. The same for Android Back on a
  sheet with an unsaved form inside.
  - Tests first (`UnsavedGuard.svelte.test.ts`, and a sheet or recipe editor
    test with an unsaved ingredient form inside): a link with two unsaved
    guards asks once; *Leave* goes on without a second question; *Stay*
    keeps both; with only the inner one unsaved, it still asks.
  - Files: `UnsavedGuard.svelte`, its test, and the nesting test's file.
- [x] **8. End-to-end.** In Playwright, on desktop and a phone-sized
  viewport: a recipe edit then Back asks, and *Stay* keeps it; a trip sheet
  edit then a link asks; the same edit then Escape closes without asking; an
  attendee note edit then Back asks; an untouched sheet's page can be left
  without asking.
  - Files: `tests/e2e/catalogue.test.ts`, `trips.test.ts`, `holidays.test.ts`
    or a new `unsaved.test.ts`, `tests/e2e/mock-api.ts` if needed.
- [ ] **9. Docs.**
  - DESIGN.md: the new §7.3 *Saving* subsection; the meal editor's leave
    warning points to it; the recipe editor, each sheet and inline form say
    they're guarded; `Sheet`'s Android Back handling.
  - TODOs.md: remove "Unsaved edits are lost without a warning".
  - Check markdownlint and cSpell.
- [ ] **10. Verify.** Run `make test`, `make test-e2e` and `make deploy-test`.
  Check the "You can" items in the test environment through Playwright on
  desktop and a phone-sized viewport. Then open the PR.
