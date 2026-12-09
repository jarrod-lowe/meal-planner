# "Highlight person" control in the planner

**Goal:** anyone, including touch and keyboard users, can pick an attendee in
the planner and see at a glance which mealtimes they eat at. Follows
[PERSON_ICON_HIGHLIGHT.md](PERSON_ICON_HIGHLIGHT.md), which added the
highlight for mouse hover only.

You can:

- tap or press an attendee's icon in the planner's "Highlight person" row and
  see every chip they're not eating at fade, and their icon ringed, until you
  tap them again or press "Clear"
- see "Highlighting Alice Smith" beside the row while someone is selected
- hover another person's icon with a mouse, see them highlighted instead, and
  move off it to return to the selected person
- do all of this on a phone and with the keyboard

This is not a numbered phase in
[IMPLEMENTATION_PLAN.md](IMPLEMENTATION_PLAN.md). It's one PR on the branch
`planner-highlight-control`.

## Decisions

- **State:** `Highlight` keeps two values: `selected`, set by the control and
  kept until changed, and `hovered`, set by a mouse over a person icon. The
  shown highlight, `id`, is `hovered ?? selected`, so chips and icons that
  read `id` don't change. Leaving a hovered icon clears `hovered` only, so the
  planner returns to the selection.
- **Control:** a new `HighlightPicker.svelte`, at the top of `PlannerGrid`,
  above both the desktop table and the phone cards.
  - A `role="group"` labelled by its visible text "Highlight person".
  - One native `<button>` per attendee, in holiday order, holding a
    decorative `PersonIcon`; the button's accessible name and `title` are the
    attendee's name.
  - Pressing a button selects its attendee; pressing the selected one clears
    the selection. One person at a time. The selected button has
    `aria-pressed="true"` (others `"false"`) and its icon is ringed.
  - Hovering a picker icon with a mouse previews that attendee, as in chips.
    Clicking a button ends its own hover, so the change shows at once; the
    next pointer entry previews again.
  - Icons only; the row wraps on a phone.
  - While someone is selected, "Highlighting Alice Smith" and a "Clear" button
    show beside the row. "Clear" clears the selection and moves focus to the
    cleared attendee's button, as "Clear" itself goes away.
  - Hidden when the holiday has fewer than two attendees.
- **Keyboard:** native buttons in the tab order, with Enter and Space. No
  other shortcuts.
- **Lifetime:** page state only; the selection resets when you leave the
  planner. If the selected attendee is no longer among the holiday's
  attendees, the selection clears.
- **Unchanged:** icons in chips (they're inside the chip's link, so tapping
  one still opens the meal), the fade and ring styling, and every screen
  outside the planner. The engine is untouched.
- **Text:** all new strings in `src/lib/i18n/en.ts`; colours only from
  `theme.css`.

## Checklist

### PR: "Highlight person" control

- [x] **1. Selection and hover in the highlight.**
  `src/lib/components/highlight.svelte.ts`: `Highlight` gets `selected` and
  `hovered`, with methods to select, toggle and clear the selection and to
  set and clear the hover; `id` becomes `hovered ?? selected` (read-only).
  `PersonIcon.svelte` uses the hover methods, so leaving or removing a
  hovered icon clears only the hover. Update the doc comments.
  - Tests first (`highlight.svelte.test.ts`, `PersonIcon.svelte.test.ts`):
    selecting shows that ID; toggling the selected ID clears it; a hover
    overrides the selection and clearing it returns to the selection; mouse
    leave and destroying a hovered icon keep the selection; existing tests
    still pass.
- [x] **2. The picker.** Add `src/lib/components/HighlightPicker.svelte`, as
  described above, taking the attendees, and its strings in `en.ts`.
  - Tests first (`HighlightPicker.svelte.test.ts`): a labelled group with a
    button per attendee named after them; pressing one sets the selection and
    `aria-pressed`, pressing it again clears it, pressing another switches;
    "Highlighting Alice Smith" and "Clear" show only while selected, and "Clear"
    clears; keyboard Enter and Space work; nothing renders with fewer than
    two attendees.
- [x] **3. In the planner.** `PlannerGrid.svelte` renders the picker above
  both layouts, and clears the selection when its attendee is no longer in
  the holiday's attendees.
  - Tests first (`PlannerGrid.svelte.test.ts`): pressing an attendee's button
    fades the chips without them and not those with them, in both layouts;
    pressing again clears the fades; hovering another icon then leaving
    returns to the selection; removing the selected attendee from the facts
    clears it.
- [x] **4. End-to-end.** In `tests/e2e/plan.test.ts`, on a phone-sized
  viewport, tap an attendee in the picker and check a chip without them fades
  and one with them doesn't, then tap "Clear" and check nothing is faded.
- [x] **5. Docs.**
  - DESIGN.md, Planner grid: describe the control and the selection and hover
    rules, replacing the line that touch and keyboard users highlight no one.
  - PERSON_ICON_HIGHLIGHT.md: note the follow-up is done, linking this plan.
  - TODOs.md: remove the "Highlight person" item.
  - Check markdownlint and cSpell.
- [x] **6. Verify.** Run `make test`, `make test-e2e` and `make deploy-test`,
  then check the "You can" list in the test environment, on desktop and a
  phone-sized viewport, in light and dark mode. Use the test environment's MCP
  tools to set up the data each check needs.
