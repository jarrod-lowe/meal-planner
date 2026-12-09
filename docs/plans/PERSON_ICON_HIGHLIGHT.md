# Highlight a person in the planner

**Goal:** in the planner, hovering a person icon shows at a glance which
mealtimes that attendee eats at. Follows
[PERSON_ICONS_MORE.md](PERSON_ICONS_MORE.md).

You can:

- hover an attendee's icon in any planner chip and see every chip they're not
  eating at fade, and their icon ringed in every chip they are
- see a chip stay unfaded, with its "+N" ringed, when the hovered attendee is
  among the eaters hidden in its "+N"
- move the mouse off the icon and see the planner return to normal, with
  nothing on the page moving at any point

This is not a numbered phase in
[IMPLEMENTATION_PLAN.md](IMPLEMENTATION_PLAN.md). It's one PR on the branch
`person-icon-highlight`.

## Decisions

- **Trigger:** a mouse hovering a person icon in a planner chip
  (`pointerenter` and `pointerleave` with `pointerType === 'mouse'`). Hovering
  the "+N" circle, or any other part of a chip, does nothing. Touch and
  keyboard users have no highlight yet: a "Highlight person" control on the
  Plan page is a follow-up, added to TODOs.md. Done in
  [PERSON_HIGHLIGHT_CONTROL.md](PERSON_HIGHLIGHT_CONTROL.md).
- **Where:** the planner only, in the desktop table and the phone cards
  (where a mouse is used). Next 48 hours, the cooking view and the meal
  editor are unchanged.
- **Fade:** every chip whose eaters don't include the attendee fades to
  opacity 0.4. Faded chips keep working as links; the low contrast lasts only
  while hovering.
- **Ring:** the attendee's icon, in every chip, gets a 2px `outline` in
  `--color-text` with a 1px offset. An outline doesn't change layout, so
  nothing moves.
- **"+N":** a chip whose "+N" hides the attendee counts as theirs: it doesn't
  fade, and its "+N" circle gets the ring.
- **Joined bars:** each chip in a bar fades or not on its own, so a bar shows
  gaps on the days the attendee isn't eating.
- **Motion:** opacity and outline change with a 120ms transition and no
  delay; with `prefers-reduced-motion: reduce`, no transition.
- **State:** `PlannerGrid.svelte` provides a "highlighted attendee ID" through
  Svelte context (a small module in `src/lib/components/`). `PersonIcon` sets
  and clears it only when that context exists, so other screens are
  unaffected. Chips and icons each derive their own fade or ring from it. The
  engine is untouched.

## Checklist

### PR: Highlight a person in the planner

- [x] **1. Highlight context.** Add `src/lib/components/highlight.svelte.ts`:
  a context holding the highlighted attendee ID (or null), with functions to
  provide it, read it (undefined when not provided), set it and clear it.
  - Tests first (`highlight.svelte.test.ts`): without a provider, reading it
    gives undefined; with one, setting and clearing an ID is seen by readers.
- [x] **2. Icons set and show it.** `PersonIcon.svelte`: with the context, a
  mouse `pointerenter` sets its attendee's ID, and `pointerleave` clears it;
  touch and pen do nothing. The icon has a `highlighted` class (the ring)
  when the ID is its attendee's. `PersonIconOverflow.svelte` gets the ring
  when the ID is one of its hidden attendees, and doesn't set the ID.
  `EaterIcons.svelte` passes what they need (attendee IDs to the overflow).
  - Tests first (`PersonIcon.svelte.test.ts`, `EaterIcons.svelte.test.ts`):
    mouse enter and leave set and clear the ID; a touch pointer doesn't;
    without the context nothing happens and nothing throws; the matching icon
    and the "+N" hiding the attendee have the ring class, others don't.
- [x] **3. Chips fade.** `PlannerGrid.svelte` provides the context.
  `PlannerCell.svelte` gives a chip a `faded` class when an ID is highlighted
  and it isn't one of the chip's eaters (all of them, including those in the
  "+N"). The CSS: opacity 0.4, the ring outline, the 120ms transition, and
  none under reduced motion.
  - Tests first (`PlannerCell.svelte.test.ts`, `PlannerGrid.svelte.test.ts`):
    hovering an icon fades the chips without that attendee, in other cells
    too, and not the chips with them; a chip with them in its "+N" doesn't
    fade; leaving clears every fade and ring; each chip of a joined bar fades
    on its own.
- [x] **4. End-to-end.** In `tests/e2e/plan.test.ts`, hover an attendee's icon
  in the planner and check that a chip without them fades and one with them
  doesn't, and that leaving clears it, and that hovering doesn't move the
  chips (their bounding boxes are unchanged).
- [x] **5. Docs.**
  - DESIGN.md, Planner grid: a bullet describing the highlight, its trigger,
    fade, ring, "+N" and reduced motion.
  - TODOs.md: remove this item, and add the follow-up "Highlight person"
    control for touch and keyboard.
  - Check markdownlint and cSpell.
- [x] **6. Verify.** Run `make test`, `make test-e2e` and `make deploy-test`,
  then check the "You can" list in the test environment, on desktop, in light
  and dark mode, including a chip with more than 6 eaters and a joined bar.
  Use the test environment's MCP tools to set up the data each check needs.
