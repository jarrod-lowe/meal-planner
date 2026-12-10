# Tick off ingredients in the cooking view

**Goal:** the cook can tick each ingredient as it's measured out, so they don't
lose their place with a phone propped up on the bench.

You can:

- in the cooking view, tap anywhere on an ingredient line to tick it, and tap
  again to untick it; a ticked line is struck through and muted, and stays in
  place
- still see a ticked short line's warning bar and "2 can short" text
- lock the phone or reload the page and find the ticks still there
- press **Clear ticks**, shown below the list once something is ticked, to
  start again
- tick lines from the keyboard, and hear each line's full text, shortfall
  included, from a screen reader

This is not a numbered phase in
[IMPLEMENTATION_PLAN.md](IMPLEMENTATION_PLAN.md). It's one PR on the branch
`todo-tick-ingredients`.

## Decisions

- **Device only:** ticks live in `localStorage`, under one key per mealtime
  (e.g. `meal-planner:cook-ticks:<mealtimeId>`). Nothing goes to the server,
  and ticks don't change stock.
- **What's stored:** per mealtime, `{ touched, keys }`: when the ticks last
  changed (epoch milliseconds) and a set of string keys. An ingredient line's
  key is its ingredient ID. The keys are plain strings so that a later
  feature (checkboxes in recipe notes) can add its own keys, such as
  `note:3`, without changing the format; **Clear ticks** clears every key.
- **What a tick sticks to:** the ingredient ID within the mealtime. A changed
  quantity (the headcount changed) keeps the tick. A key whose ingredient has
  left the recipe is ignored, and goes with the cleanup.
- **Per mealtime, not per meal:** a meal with mealtimes on several days starts
  each day's cooking view with nothing ticked, as each is a separate cook,
  possibly for a different headcount.
- **Expiry:** whenever a cooking view opens, entries not touched for over 48
  hours are deleted. No time zone or day logic.
- **Storage failures:** no `localStorage`, a full quota or unreadable JSON
  fail quietly: ticking still works for the page's lifetime, and a bad entry
  reads as no ticks.
- **No cross-tab sync:** no `storage` listener.
- **Markup:** each line is a `<label>` wrapping a visible native checkbox and
  the line's text (amount, name and any "2 can short"), so the whole line is
  the tap target and the label is the full line. Ticked: struck through and
  muted; a short line keeps its warning bar and the shortfall text keeps
  `--color-warning`. Colours from `theme.css` only.
- **Clear ticks:** a button just below the list, shown only when something is
  ticked, clearing straight away with no confirmation. Its string, and any
  new ones, live in `en.ts`.
- **Scope:** ingredient lines only. Recipe notes can't be ticked (see the
  markdown notes TODO).
- **One module:** `src/lib/cook-ticks.ts`, beside `wake-lock.ts`, reads,
  toggles, clears and prunes. It takes a `Storage`-like object and the current
  time, so it's testable without a browser. `CookingView.svelte` only wires it
  up.
- **Unchanged:** the engine, the API and the MCP server.

## Checklist

### PR: tick off ingredients

- [x] **1. The ticks store.** Add `src/lib/cook-ticks.ts`.
  - Tests first (`cook-ticks.test.ts`, with an in-memory `Storage`): an
    unknown mealtime has no ticks; toggling adds then removes a key and
    updates `touched`; ticks are kept per mealtime; clearing removes the
    mealtime's entry; pruning deletes entries untouched for over 48 hours and
    keeps newer ones and other apps' keys; unreadable JSON reads as no ticks;
    a storage that throws (missing or full) doesn't throw.
- [x] **2. Ticking lines.** `CookingView.svelte` makes each ingredient line a
  labelled checkbox, struck through and muted when ticked, loads the
  mealtime's ticks and prunes on mount, and saves on each toggle.
  - Tests first (`CookingView.svelte.test.ts`): each line is a checkbox named
    by its full text, shortfall included; clicking toggles it and the ticked
    style; ticks saved for the mealtime show on a fresh render; ticks on one
    mealtime don't show on another mealtime of the same meal; a tick for
    an ingredient no longer in the recipe is ignored; it works from the
    keyboard.
- [x] **3. Clear ticks.** The button below the list, only when something is
  ticked.
  - Tests first: hidden with no ticks; shown after a tick; pressing it
    unticks every line, removes the stored entry and hides the button.
- [ ] **4. End-to-end.** In Playwright, on a phone-sized viewport: tick a
  line, reload and see it still ticked, then clear the ticks.
- [ ] **5. Docs.**
  - DESIGN.md §7.4, *Cooking view*: ticking ingredient lines, device-only
    storage, the 48-hour cleanup and **Clear ticks**.
  - TODOs.md: remove the "Tick off ingredients in the cooking view" item.
  - Check markdownlint and cSpell.
- [ ] **6. Verify.** Run `make test`, `make test-e2e` and `make deploy-test`,
  then check the "You can" list in the test environment on desktop and a
  phone-sized viewport, in light and dark mode, including a short line.
