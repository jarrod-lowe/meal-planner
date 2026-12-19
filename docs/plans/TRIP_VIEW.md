# Show got, and sections or A–Z, on a shopping trip

**Goal:** make the item in your hand easy to find on a long shopping list, by
hiding what's already got and choosing between the shop's sections and one
A–Z list.

You can:

- on a trip page, use two sliding selectors under the **Shopping list**
  heading: **To get | All** and **Sections | A–Z**
- with **To get**, see only lines still to buy: unrecorded and part-bought
  lines, and buy-ahead lines
- with **All**, see every line, with got lines moved to the bottom of their
  section
- with **A–Z**, see one list by name, each line's section in small text under
  its name
- tick a line with **To get** on and still see it, ticked, until you change a
  selector or leave the page, so it doesn't vanish under your thumb
- see "Everything on the list is got." when **To get** leaves nothing
- find both choices as you left them on this device, on every trip
- use both selectors from the keyboard and a screen reader, as radio groups

This is not a numbered phase in
[IMPLEMENTATION_PLAN.md](IMPLEMENTATION_PLAN.md). It's one PR on the branch
`todo-trip-view`. The chosen design is option 2B in the
[options canvas](https://claude.ai/artifact/2bucpr5GRGXogut8N5H9XF).

The branch starts from `todo-part-purchases` (PR #93), not `main`: both change
the trip page's rows and `TODOs.md`, so starting from `main` would mean
conflicts. Once #93 merges, this branch is rebased onto `main` before its PR
opens.

## Decisions

- **The selectors** (`SegmentedChoice.svelte`, a new shared component): each
  is a `fieldset` with a visually hidden `legend` ("Show", "Order") and two
  native radio inputs drawn as one pill, the chosen half filled with
  `--color-primary` and its text `--color-primary-text`. Native radios give
  arrow-key movement and screen reader names for free. Each half is at least
  44 px tall. The fill slides between halves, and doesn't under reduced
  motion. Side by side on one row under the heading; they wrap under each
  other only on a very narrow screen.
- **When they show:** on a trip with lines. **To get | All** only on a
  planned trip; a done trip shows every line, as now. **Sections | A–Z** on
  both.
- **To get** shows `unrecorded`, `short` and `later` rows, and hides `got`
  and `extra` ones.
  - **Got in this visit:** a line that becomes got while **To get** is on
    stays shown, ticked, so focus returns to it as now. It goes once either
    selector changes or the page is left. The page keeps the IDs of these
    lines; the arranging function takes them as a set to keep.
  - **Nothing left:** "Everything on the list is got." in muted text, in
    place of the sections. **Add something else** stays.
- **All**, on a planned trip: each section's `got` and `extra` rows move to
  its end, keeping their order. No shading: `--color-surface-shaded` already
  marks buy-ahead rows, and the tick marks got ones.
- **A–Z:** one list in the rows' existing name order (`compare` in
  `shopping-list.ts`), with no section headings. Each line gains its
  section's name, small and muted, under its name. With **All**, got rows
  still sink to the end.
- **Remembered:** both choices are kept on this device only, for every trip
  and holiday, in one `localStorage` entry, as `wide-view.ts` keeps wide
  view. Storage failures are quiet. Defaults: **To get** and **Sections**.
- **One arranging function:** a pure `arrangeRows(groups, { showGot,
  bySection, keep })` in `src/lib/plan/shopping-list.ts` turns
  `ShoppingListGroup[]` into what the page draws. **Share list**, the item
  count and the finish summary keep using the full groups, so they don't
  change with the view.
- **Unchanged:** the engine, the API and the MCP server.

## Checklist

### PR: show got, and sections or A–Z

- [ ] **1. Arranging rows.** `arrangeRows` in
  `src/lib/plan/shopping-list.ts`.
  - Tests first (`shopping-list.test.ts`): **To get** hides `got` and
    `extra` and keeps `unrecorded`, `short` and `later`; a kept ID stays
    shown; a section left empty is dropped; **All** moves got and extra rows
    to each section's end in order; **A–Z** gives one group in name order
    with each row's section; **A–Z** with **All** sinks got rows to the end;
    nothing left gives no groups.
- [ ] **2. The remembered choice.** `src/lib/trip-view.ts` (read and write,
  quiet on failure) and `src/lib/stores/trip-view.svelte.ts`, after
  `wide-view.ts` and its store.
  - Tests first (`trip-view.test.ts`): defaults with no storage or no entry;
    reads back what was written; an unreadable entry reads as the defaults; a
    throwing storage is quiet.
- [ ] **3. `SegmentedChoice.svelte`.** A labelled pair of radios drawn as a
  sliding pill, with `bind:value`, strings passed in.
  - Tests first (`SegmentedChoice.svelte.test.ts`): a group named by its
    legend with two radios; the chosen one is checked; clicking or arrow keys
    change the value; axe passes.
- [ ] **4. The trip page.** `TripPage.svelte`: the selectors under the
  heading, drawing `arrangeRows`, keeping lines got in this visit, the
  empty message, A–Z's section text, strings in `en.ts`.
  - Tests first (`TripPage.svelte.test.ts`): **To get** hides got and extra
    lines and keeps part-bought and buy-ahead ones; a line got with **To
    get** on stays, ticked, with focus on it, and goes when a selector
    changes; **All** puts got lines last in their section; **A–Z** shows one
    list with each line's section and no section headings; the message shows
    when nothing is left; a done trip has only **Sections | A–Z**; the
    choices are read from and saved to the store; **Share list** text is the
    same whatever the view.
- [ ] **5. End-to-end.** In `tests/e2e/shopping.test.ts`, on a phone-sized
  viewport: switch to **All** and **A–Z** and back, tick a line with **To
  get** on, reload and find the choices kept; the same from the keyboard;
  axe passes.
- [ ] **6. Docs.**
  - DESIGN.md §7.4 shopping mode: the selectors, what each choice shows, the
    remembered choice.
  - TODOs.md: remove "Shopping trip: show got, and sections or A–Z".
  - Check markdownlint and cSpell.
- [ ] **7. Verify.** Run `make test`, `make test-e2e` and `make deploy-test`,
  then check the "You can" list in the test environment on a phone-sized
  viewport, in light and dark mode, and at 360 px wide.
