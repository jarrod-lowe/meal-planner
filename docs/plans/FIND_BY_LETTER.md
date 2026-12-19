# Find by letter on a shopping trip

**Goal:** find the item in your hand on a long shopping list without typing
on the phone's keyboard: filter the list by the first letter of any word in
an item's name.

You can:

- on a planned trip, tap a small **A–Z** tab on the right edge of the screen
  to slide out a column of the letters this list's lines start with
- pick a letter: the column closes, the list shows only lines with a word
  starting with it ("C" finds Cherry tomatoes and Cheddar cheese), with those
  words underlined
- see a "Starts with C ✕" chip under the selectors, and tap it to clear the
  filter
- with a hardware keyboard, type a letter anywhere on the trip page to filter
  by it, and press Escape to clear it; letters not on the list do nothing
- open the column from the keyboard, move through it with the arrow keys,
  pick with Enter or Space, and close it with Escape
- hear the result, "C: 2 items", from a screen reader
- never see the phone's on-screen keyboard: there's no text field

This is not a numbered phase in
[IMPLEMENTATION_PLAN.md](IMPLEMENTATION_PLAN.md). It's one PR on the branch
`todo-find-by-letter`. The chosen design is option 3C in the
[options canvas](https://claude.ai/artifact/2bucpr5GRGXogut8N5H9XF), and the
TODO is "Shopping trip: find by letter".

The branch started from `todo-trip-view` (PR #94), as both change the trip
page, and was rebased onto `main` once #94 merged.

## Decisions

- **Which letters:** the first letter of each word in a line's ingredient
  name, where words are split on spaces, hyphens and slashes, accents are
  dropped ("Éclair" gives E), and a word starting with anything but a letter
  A–Z gives none. The column lists, in order, the letters of the lines the
  current view shows (after **To get | All**, before the letter filter), so it
  never offers a letter that would show nothing.
- **Filtering:** `arrangeRows` gains `letter` (`string | null`). A line shows
  when one of its words starts with that letter; the rest of the view applies
  as now. Lines kept after being got on this page are filtered too. The
  filter is page state only: it isn't remembered, and it stays while a
  selector changes. If a change leaves nothing matching, the message is
  "Nothing starting with C." with the chip still there to clear it.
- **Matching words:** in a filtered list, each word starting with the letter
  is underlined (`text-decoration`, not colour alone).
- **The tab** (`FindByLetter.svelte`): on a planned trip with lines, a real
  button fixed to the window's right edge, 44 × 88 px (2.75 × 5.5 rem),
  labelled "A–Z" in vertical text, named "A–Z: find by letter" (its name
  starts with what it shows), with `aria-expanded`. Its bottom edge sits
  7.5 rem above the bottom navigation (as in the canvas); the exact height is
  easy to change later. It floats over the list in solid primary with a soft
  shadow, and the page has 13 rem of room below its last control (the tab's
  height plus its offset), so anything under it can scroll clear: a
  **Got it** button, or the selectors or chip on a short screen. A done trip
  has no tab.

  This changed during the work. The canvas tab, 2 rem wide with a 1.25 rem
  gutter on the list's right, broke DESIGN.md's rule that touch targets are
  at least 44 px. A 44 px gutter would cost the shopping list that width on
  every trip, so the human chose to let a 44 px tab overlap the list instead:
  a tap meant for a button under it opens the column, which a tap on the
  dimmed list closes.
- **The column:** a modal `<dialog>` named "Find by letter", opened with
  `showModal()`, against the window's right edge, over a dimmed list. Native
  modal behaviour gives the focus trap, Escape to close and an inert page; a
  tap on the dimmed list closes it too. Inside, a group of toggle buttons,
  one per letter, each with `aria-pressed`, at least 44 px square, in a grid
  that flows down columns and adds a column when the letters don't fit the
  height. Opening it focuses the current letter, or the first. Arrow keys
  move between letters (up and down within a column, left and right across).
  Picking a letter sets the filter and closes it; picking the current letter
  clears the filter. Closing returns focus to the tab.
- **The chip:** "Starts with C" with a ✕, a button under the selectors while a
  letter is set, named "Clear the filter: starts with C". Clearing moves
  focus to the tab.
- **Keystrokes:** one `keydown` listener on the window while the trip page is
  shown. A single letter key, with no Ctrl, Alt or Meta, sets the filter when
  the letter is offered; Escape clears it. It does nothing while a dialog is
  open (the Got it sheet or the column, which handles its own keys) or while
  focus is in an `input`, `select`, `textarea` or editable element. The
  decision is a pure `letterKey` function, so it's tested without a page.
- **Announcing:** a visually hidden polite live region says "C: 2 items" (or
  "1 item") when a letter is set, and "Filter cleared" when cleared.
- **Unchanged:** **Share list**, the item count and the finish summary use the
  full list. No engine, API or MCP change.

## Checklist

### PR: find by letter

- [x] **1. Letters and filtering.** In `src/lib/plan/shopping-list.ts`:
  `nameInitials(name)`, the `letter` option on `arrangeRows`, and
  `offeredLetters(arranged)`.
  - Tests first (`shopping-list.test.ts`): words split on spaces, hyphens and
    slashes; accents dropped; non-letters give nothing; letters upper case;
    `letter` keeps lines with a matching word, in any view, including kept
    lines; `offeredLetters` is sorted and unique and comes from the view
    before the letter filter.
- [x] **2. The key rule.** A pure `letterKey(event, { offered, dialogOpen,
  target })` returning `{ set: 'C' }`, `{ clear: true }` or nothing, in
  `src/lib/components/letter-key.ts`.
  - Tests first (`letter-key.test.ts`): a letter on offer sets it, in either
    case; one not on offer, or with Ctrl, Alt or Meta, does nothing; Escape
    clears; nothing while a dialog is open or focus is in a field.
- [x] **3. `FindByLetter.svelte`.** The tab and the column, with the letters,
  the current letter and an `onPick` callback as props.
  - Tests first (`FindByLetter.svelte.test.ts`): the tab is a button named
    "A–Z: find by letter" with `aria-expanded`; opening shows a dialog of toggle
    buttons for the given letters and focuses the current or first one;
    arrow keys move focus; picking calls `onPick` and closes; picking the
    current letter clears; Escape closes; focus returns to the tab.
- [x] **4. The trip page.** `TripPage.svelte`: the tab and gutter on a
  planned trip, the letter state, the chip, underlined words, the "Nothing
  starting with C." message, the live region and the key listener. Strings in
  `en.ts`.
  - Tests first (`TripPage.svelte.test.ts`): picking a letter filters and
    underlines; the chip shows and clears, moving focus to the tab; typing a
    letter filters and Escape clears; keys do nothing while the Got it sheet
    is open; the live region announces; a done trip has no tab; the filter
    stays as a selector changes; **Share list** text is unchanged.
- [x] **5. End-to-end.** In `tests/e2e/shopping.test.ts`, on a phone-sized
  viewport: tap the tab, pick a letter, see the filtered list and chip,
  clear it; the same from the keyboard (tab, arrows, Enter, Escape) and by
  typing a letter; the tab doesn't cover a **Got it** button; axe passes with
  the column open and with a filter set.
- [x] **6. Docs.**
  - DESIGN.md §7.4 shopping mode: find by letter.
  - TODOs.md: remove "Shopping trip: find by letter".
  - Check markdownlint and cSpell.
- [x] **7. Verify.** Run `make test`, `make test-e2e` and `make deploy-test`,
  then check the "You can" list in the test environment on a phone-sized
  viewport and at 360 × 640, in light and dark mode, with a desktop keyboard
  too.
