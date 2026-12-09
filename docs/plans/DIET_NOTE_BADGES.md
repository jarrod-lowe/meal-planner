# Diet note badges on person icons

**Goal:** in the planner and on Overview's "Next 48 hours", a mealtime's diet
notes show as a small badge on each eater's person icon, instead of a line of
text. Follows [PERSON_ICONS_MORE.md](PERSON_ICONS_MORE.md), which put the
eaters' icons on those screens.

You can:

- see, in a planner chip, a small outlined `*` badge on the icon of anyone
  the recipe is adaptable for, and a solid no-entry badge on anyone it doesn't
  suit, with no "Ann: doesn't suit" text after the servings
- see the same badges in Overview's "Next 48 hours", with no "Diet notes" list
  under the row
- hover an icon with a mouse, or hear it with a screen reader, and get the
  full note: "Ann (vegetarian): Lasagne doesn't suit"
- see a badged attendee among the first icons when a row has to use "+N",
  and a badge on the "+N" when some of them are still hidden
- still read the notes in full in the meal editor and the cooking view, which
  don't change

This is not a numbered phase in
[IMPLEMENTATION_PLAN.md](IMPLEMENTATION_PLAN.md). It's one PR on the branch
`diet-note-badges`.

## Decisions

These were settled with a design canvas of eleven options. The user picked
option 1b.

- **Badge:** a 13px circle over the icon's top-right corner, drawn in inline
  SVG and `aria-hidden`.
  - **Adaptable:** a `--color-surface-raised` circle with a 1px
    `--color-text` border, holding a six-armed `*` stroked in `--color-text`.
  - **Doesn't suit:** a solid `--color-text` circle holding a horizontal bar
    in `--color-surface-raised`, like a no-entry sign.
  - Filled against outlined is what tells them apart at this size. There's no
    `!`, which the planner already uses for a shortfall, and no warning
    colour: diet notes are notes, not warnings (DESIGN §2.3, §7.4).
- **One badge per person:** an eater with several notes gets the worst one.
  Doesn't suit beats adaptable, as `dietMarkText` does today.
- **Accessible name and `title`:** an icon with notes is named by its notes,
  worded as `dietNoteText` words them and joined with "; ": "Ann
  (vegetarian): Lasagne doesn't suit; Ann (lactose intolerant): Lasagne is
  adaptable, see notes". The notes already start with the attendee's name.
  An icon without notes keeps its plain name.
- **Where:** planner chips (`PlannerCell`) and Overview's "Next 48 hours"
  (`Next48Hours`) only. The meal editor and cooking view keep their full
  "Diet notes" lists, as they're where the cook acts on them.
- **Layout:** the badge overhangs the icon's corner without moving anything;
  a badged icon gets enough end margin that the badge doesn't cover the next
  icon. It sits above the highlight ring, which stays visible.
- **"+N" overflow** (`EaterIcons` with a cap):
  - Only when a row overflows, eaters with notes move to the front, doesn't
    suit first, keeping holiday order otherwise. Rows that fit keep holiday
    order.
  - If eaters with notes are still in the "+N", it gets the worst of their
    badges, and its accessible name and `title` add their notes.
- **Touch:** no popover. Tapping still does what it does now (a chip's icons
  are inside its link). The badge says to open the meal for the detail.
- **Removed:** `dietMarkText`, the `plan.diet` strings, the planner's `.diet`
  mark and Overview's diet list.
- **Unchanged:** the engine, `dietNotes`, the meal editor, the cooking view,
  and person icons anywhere without notes.
- **Text and colour:** strings in `src/lib/i18n/en.ts`; colours only from
  `theme.css`.

## Checklist

### PR: diet note badges

- [x] **1. The badge on `PersonIcon`.** `PersonIcon.svelte` takes optional
  `notes` (the attendee's diet notes with their text). With any, it draws the
  badge for the worst suitability and uses the notes as its accessible name
  and `title`. Decorative icons draw the badge too. Add a small helper in
  `diet-notes.ts` for the worst suitability of a set of notes.
  - Tests first (`PersonIcon.svelte.test.ts`, `diet-notes.test.ts`): no notes
    draws no badge and keeps the name; an adaptable note draws the outlined
    badge; an unsuitable one draws the filled one; mixed notes draw the
    filled one; the name and `title` are the notes' text; the badge is
    `aria-hidden`; the highlight ring still applies.
- [x] **2. Notes and overflow in `EaterIcons`.** `EaterIcons` takes optional
  notes for the row and the recipe name, passes each eater's to their icon,
  orders eaters with notes first only when the row overflows, and gives
  `PersonIconOverflow` the hidden eaters' notes, so it draws the worst badge
  and adds their notes to its name.
  - Tests first (`EaterIcons.svelte.test.ts`,
    `PersonIconOverflow.svelte.test.ts`): each eater's icon gets their notes;
    a row that fits keeps holiday order; an overflowing row puts unsuitable,
    then adaptable, eaters first; the "+N" is badged and named with notes only
    when a hidden eater has them.
- [x] **3. Planner chips.** `PlannerCell.svelte` passes the chip's `diet` and
  recipe name to `EaterIcons` and drops the `.diet` text and its hidden
  separator. Remove `dietMarkText` and the `plan.diet` strings.
  - Tests first (`PlannerCell.svelte.test.ts`): a chip with notes has badged
    icons and no "doesn't suit" text; the chip link's accessible name still
    includes each note; a chip without notes is unchanged.
- [x] **4. Overview.** `Next48Hours.svelte` passes each mealtime's notes to
  `EaterIcons` and drops the "Diet notes" list.
  - Tests first (`Next48Hours.svelte.test.ts`): a mealtime with notes has
    badged icons named with the notes, and no "Diet notes" list.
- [x] **5. End-to-end.** Update any Playwright test that reads the old text,
  and in `tests/e2e/plan.test.ts` check, on a phone-sized viewport, that a
  chip with a note shows a badged icon whose name has the note.
- [ ] **6. Docs.**
  - DESIGN.md: the planner chip's diet mark (Planner grid), Overview's
    "Next 48 hours" diet list, and the person icon's description gain the
    badge, the overflow rule and the accessible name.
  - TODOs.md: remove the diet notes item.
  - Check markdownlint and cSpell.
- [ ] **7. Verify.** Run `make test`, `make test-e2e` and `make deploy-test`,
  then check the "You can" list in the test environment, on desktop and a
  phone-sized viewport, in light and dark mode. Use the test environment's MCP
  tools to set up the data each check needs.
