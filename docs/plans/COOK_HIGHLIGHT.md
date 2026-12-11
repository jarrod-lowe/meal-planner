# "Highlight cook" in the planner

**Goal:** anyone can pick a cook, or help yourself, in the planner and see at
a glance which mealtimes they cook, or which are help yourself. It extends
the "Highlight person" control from
[PERSON_HIGHLIGHT_CONTROL.md](PERSON_HIGHLIGHT_CONTROL.md), using the cooks
from [COOKS.md](COOKS.md), and replaces the "My cooking" TODO: you pick
yourself from the cooks, so no link between a user and an attendee is needed.

You can:

- tap or press a cook in the planner's "Highlight cook" row and see every chip
  they're not cooking fade, until you tap them again or press "Clear"
- tap or press the help yourself button and see every chip that isn't help
  yourself fade
- see "Highlighting Alice Smith's cooking" or "Highlighting help yourself"
  beside the row while one is selected
- pick a person after a cook, or a cook after a person, and see the new
  choice replace the old one
- hover a cook button with a mouse to preview it, and move off it to return
  to the selection
- do all of this on a phone and with the keyboard

This is not a numbered phase in
[IMPLEMENTATION_PLAN.md](IMPLEMENTATION_PLAN.md). It's one PR on the branch
`cook-highlight`.

## Decisions

- **State:** `Highlight`'s `selected` and `hovered` each hold one target
  instead of an attendee ID: a person (an attendee ID), a cook (an attendee
  ID) or help yourself. The shown target is still `hovered ?? selected`. One
  target at a time across both groups, so picking a cook clears a selected
  person and the reverse. `PersonIcon` in chips still hovers a person target.
- **Fading:** a person target fades by eaters and rings their icon, as now. A
  cook target fades every chip whose cooks don't include them. A help
  yourself target fades every chip that isn't help yourself. Neither rings
  anything in chips: a chip shows cooks as text only, and ringing an eater
  icon would mean "eating". The fade styling is unchanged.
- **Control:** `HighlightPicker.svelte` renders a second group after
  "Highlight person", on the same line:
  - A `role="group"` labelled by its visible text "Highlight cook".
  - First, a help yourself button holding a decorative `HelpYourselfIcon`,
    named and titled "Help yourself"; it shows only while some mealtime is
    help yourself.
  - Then one button per attendee who cooks at least one mealtime, in holiday
    order, holding a decorative `PersonIcon`, named and titled with their
    name.
  - Buttons behave like the person buttons: pressing selects, pressing the
    selected one clears, `aria-pressed`, the ring on the selected button, at
    least 44px, and a mouse hover previews that button's target (a cook
    target, not a person one).
  - The group is hidden when it would have no buttons, independently of the
    person group (which still needs two or more attendees).
  - Each group keeps its label and buttons together; on a phone the cook group
    wraps onto the next line whole.
- **Status and Clear:** shared by both groups. The status names what's shown
  now, the hover else the selection: "Highlighting Alice Smith",
  "Highlighting Alice Smith's cooking" or "Highlighting help yourself". One
  "Clear" shows only while something is selected, and moves focus to the
  cleared target's button.
- **Lifetime:** page state only, as now. The selection clears when its button
  goes away: the attendee leaves the holiday, a cook no longer cooks any
  mealtime, or no mealtime is help yourself any more.
- **Unchanged:** the chip's "Cooking: …" text, every screen outside the
  planner, and the engine.
- **Text:** all new strings in `src/lib/i18n/en.ts`; colours only from
  `theme.css`.

## Checklist

### PR: "Highlight cook"

- [x] **1. Targets in the highlight.**
  `src/lib/components/highlight.svelte.ts`: `selected` and `hovered` hold a
  target (person, cook or help yourself), with a helper that says whether a
  chip's eaters, cooks and help yourself match the shown target, and one
  for the attendee to ring (person targets only). Update `PersonIcon`,
  `PlannerCell`, `EaterIcons`, `PersonIconOverflow` and `HighlightProbe` to
  the new shape, with no change in behaviour.
  - Tests first (`highlight.svelte.test.ts`): selecting a cook or help
    yourself shows it; selecting a cook replaces a selected person and the
    reverse; toggling the selected target clears it; a hover overrides the
    selection; matching for each kind of target; only a person target names
    an attendee to ring. Existing tests still pass.
- [x] **2. Fading by cook and help yourself.** `PlannerCell.svelte` fades by
  the target's kind.
  - Tests first (`PlannerCell.svelte.test.ts`): a cook target fades a chip
    without them as cook, even one they eat at, and not one they cook; a help
    yourself target fades chips that aren't help yourself; neither rings an
    eater icon.
- [x] **3. The cook group.** `HighlightPicker.svelte` takes the chips' cooks
  and help yourself (or the cooking attendees and a help yourself flag from
  `PlannerGrid`) and renders the group, the shared status and Clear, with its
  strings in `en.ts`.
  - Tests first (`HighlightPicker.svelte.test.ts`): a "Highlight cook" group
    with help yourself first, then only attendees who cook, in holiday order;
    no help yourself button without a help yourself mealtime; no group with
    neither; pressing sets the selection and `aria-pressed`, pressing again
    clears; pressing a cook after a person sets the person's `aria-pressed`
    to false; the status wording for each kind; Clear focuses the cleared
    button; mouse hover on a cook button previews a cook target; Enter and
    Space work; the cook group shows with one attendee.
- [x] **4. In the planner.** `PlannerGrid.svelte` passes the cooking
  attendees and help yourself to the picker, and clears the selection when
  its button goes away.
  - Tests first (`PlannerGrid.svelte.test.ts`): pressing a cook fades the
    chips they don't cook, in both layouts; pressing help yourself fades the
    others; removing the selected cook from every mealtime clears it.
- [x] **5. End-to-end.** In `tests/e2e/plan.test.ts`, on a phone-sized
  viewport, tap a cook and check a chip they don't cook fades and one they do
  doesn't, then tap "Clear" and check nothing is faded.
- [x] **6. Docs.**
  - DESIGN.md §7.6: describe the cook group and targets, replacing "fades by
    eaters only".
  - COOKS.md: the planner's highlight now also fades by cooks, linking this
    plan.
  - TODOs.md: remove "My cooking" and add "Unassigned mealtimes": a way to
    highlight mealtimes with no cooks that aren't help yourself.
  - Check markdownlint and cSpell.
- [x] **7. Verify.** Run `make test`, `make test-e2e` and `make deploy-test`,
  then check the "You can" list in the test environment, on desktop and a
  phone-sized viewport, in light and dark mode. Use the test environment's MCP
  tools to set up the data each check needs.
