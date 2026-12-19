# Part purchases show what's left

**Goal:** on a planned trip, a line bought only in part reads as still to
buy, not as done. Today "Got 1 of 2 loaf" has the same green tick as "Got 8
clove".

You can:

- on a planned trip, see a part-bought line with the amount still to get and
  its **Got it** button, like a line with nothing bought ("Bread · 1 loaf ·
  Got it")
- see under its name a quiet "Got 1 loaf already", which opens the line's
  purchases to edit or remove them
- press **Got it** on it and get the Got it sheet prefilled with what's left;
  once saved, the line turns to "✓ Got 2 loaf"
- still see its later-trip box and its "would be past its days" bar, as on a
  line with nothing bought
- on a done trip, see it unchanged: "Got 1 of 2 loaf"

This is not a numbered phase in
[IMPLEMENTATION_PLAN.md](IMPLEMENTATION_PLAN.md). It's one PR on the branch
`todo-part-purchases`. The chosen design is option 1C in the
[options canvas](https://claude.ai/artifact/2bucpr5GRGXogut8N5H9XF).

## Decisions

- **Which lines:** rows in the `short` state on a planned trip (some
  recorded, less than the list). `got`, `extra`, `unrecorded`, `later` and
  every row on a done trip are unchanged.
- **The row** (`TripPage.svelte`), on a planned trip:
  - The name, then the amount left (`listQuantity − recordedQuantity`, in the
    display format with its unit: "1 loaf"), then a **Got it** button named
    "Got it: Bread", styled as on an unrecorded line.
  - Under the name, the full width of the line, a text button "Got 1 loaf
    already" in `--color-text-muted`, underlined. It opens the line's sheet
    ("What you got: Bread"), as the whole recorded line does today. Its
    accessible name keeps the visible text first: "Got 1 loaf already:
    Bread". It's a 44 px touch target.
  - No tick: the tick stays the mark of a line that's done.
  - The later-trip box and the stale bar show as on an unrecorded line.
- **Got it** on a short line opens the Got it sheet for a new purchase,
  prefilled with what's left. That's the sheet's existing rule
  (`listQuantity − recordedQuantity`), so it needs no change; a test pins it.
- **The row's data:** `ShoppingListRow` gains `left`, the amount still to
  get with its unit ("1 loaf"), and `alreadyText`, "Got 1 loaf already", both
  `null` except on a `short` row. Strings in `en.ts`. `text` ("Got 1 of 2
  loaf") stays for done trips and anything else that reads it.
- **Pending and focus:** a pending write marks the row busy as now, and both
  buttons take no taps (`aria-disabled`). The line's focus target
  (`lineControlId`) is its **Got it** button, so closing either sheet returns
  focus there, or to the recorded line once the remainder is saved.
- **Unchanged:** the engine, the API, the MCP server, **Share list** (it
  already sends what's left), the finish summary and the trips list's counts.

## Checklist

### PR: part purchases show what's left

- [x] **1. The row's data.** Add `left` and `alreadyText` to
  `ShoppingListRow` in `src/lib/plan/shopping-list.ts`, with the strings in
  `src/lib/i18n/en.ts`.
  - Tests first (`shopping-list.test.ts`): a `short` row has `left` "1 loaf"
    and `alreadyText` "Got 1 loaf already", using `formatQuantity` (e.g.
    "0.38 head" from 2.88 less 2.5); `unrecorded`, `got`, `extra`,
    `notBought` and `later` rows have both `null`; `text` is unchanged.
- [x] **2. The trip page.** Render `short` rows on a planned trip as above in
  `TripPage.svelte`.
  - Tests first (`TripPage.svelte.test.ts`): a short line shows the amount
    left and a **Got it** button named "Got it: Bread", and no tick; its
    "Got 1 loaf already" button, named "Got 1 loaf already: Bread", opens
    "What you got: Bread"; **Got it** opens the Got it sheet with the
    quantity prefilled with what's left; saving the rest turns the line to
    "Got 2 loaf"; a short line with later needs or stale stock shows its box
    and bar; while its write is pending both buttons are `aria-disabled`;
    closing either sheet returns focus to its **Got it**; a done trip's short
    line still reads "Got 1 of 2 loaf".
- [ ] **3. End-to-end.** In `tests/e2e/shopping.test.ts`, on a phone-sized
  viewport: record part of a line, see the amount left and "Got … already",
  open its purchases from that button, then **Got it** the rest and see the
  line done. Check it from the keyboard too.
- [x] **4. Docs.**
  - DESIGN.md §7.4 *Each line*: add the part-bought state; *Recorded* keeps
    "Got 2 of 4 can" for done trips only.
  - TODOs.md: remove "Shopping trip: part purchases show what's left".
  - Check markdownlint and cSpell.
- [ ] **5. Verify.** Run `make test`, `make test-e2e` and `make deploy-test`,
  then check the "You can" list in the test environment on a phone-sized
  viewport, in light and dark mode. Use the test environment's MCP tools to
  set up a trip with unrecorded, part-bought and got lines, and a part-bought
  line with a later need.
