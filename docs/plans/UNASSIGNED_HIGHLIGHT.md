# "No cook" in the planner's highlight

**Goal:** anyone can see at a glance which mealtimes nobody is cooking yet,
so gaps in the cooking are easy to find and fill. It adds one button to the
"Highlight cook" group from [COOK_HIGHLIGHT.md](COOK_HIGHLIGHT.md), and
replaces the "Unassigned mealtimes" TODO.

You can:

- tap or press the "No cook" button in the planner's "Highlight cook" row and
  see every chip fade except those whose mealtime has no cooks and isn't help
  yourself, until you tap it again or press "Clear"
- see "Highlighting mealtimes with no cook" beside the row while it's
  selected
- hover the "No cook" button with a mouse to preview it, and move off it to
  return to the selection
- pick a person or a cook after "No cook", or the reverse, and see the new
  choice replace the old one
- give the last unassigned mealtime a cook and see the "No cook" button go,
  and its selection clear
- do all of this on a phone and with the keyboard

This is not a numbered phase in
[IMPLEMENTATION_PLAN.md](IMPLEMENTATION_PLAN.md). It's one PR on the branch
`unassigned-highlight`.

## Decisions

- **Unassigned mealtime:** a mealtime within the holiday's dates (so a
  planner chip) that has no current cooks and isn't help yourself. Cooks
  that are no longer attendees don't count, as in `cooksOf`: a chip's
  `cooks` is already `cooksOf`'s, so the test is `cooks.length === 0 &&
  !helpYourself`. A mealtime with no eaters still counts.
- **Target:** a fourth `HighlightTarget` kind, `{ kind: 'noCook' }`, exported
  as `NO_COOK` beside `HELP_YOURSELF`. It matches the chips whose mealtime is
  unassigned, and rings nothing in chips. Each chip of a joined bar fades on
  its own. The fade styling is unchanged.
- **Button:** in the "Highlight cook" group, after the help yourself button
  and before the cook buttons. It holds a new decorative `NoCookIcon`: the
  same size, frame and `highlighted` ring as `HelpYourselfIcon`, its inline
  SVG an outlined circle with a diagonal slash (⊘) in `--color-text`,
  `aria-hidden`. Its accessible name and `title` are "No cook". It shows only
  while some mealtime within the holiday's dates is unassigned, and on its
  own is enough to show the group.
- **Behaviour:** as the other cook buttons: pressing selects, pressing the
  selected one clears, `aria-pressed`, a mouse hover previews it, one
  selection across both groups, and Clear moves focus to its button. The
  selection clears when the button goes away, such as when the last
  unassigned mealtime gets a cook.
- **Status:** "Highlighting mealtimes with no cook".
- **Unchanged:** the chips' text, the engine, the API and the MCP tools. No
  warning colour: an unassigned mealtime is normal, not a problem.
- **Text:** all new strings in `src/lib/i18n/en.ts`; colours only from
  `theme.css`.

## Checklist

### PR: "No cook" highlight

- [x] **1. The target.** `src/lib/components/highlight.svelte.ts`: add the
  `noCook` kind and `NO_COOK`, with `sameTarget` and `matchesTarget`
  handling it.
  - Tests first (`highlight.svelte.test.ts`): `NO_COOK` matches a chip with
    no cooks that isn't help yourself, including one with no eaters; it
    doesn't match a chip with a cook or one that's help yourself; selecting
    it shows it and replaces a selected person or cook; toggling it clears
    it; it rings nothing; `sameTarget` tells it from help yourself.
- [x] **2. Fading.** `PlannerCell.svelte` needs no change if it fades through
  `Highlight.fades`; confirm with tests.
  - Tests first (`PlannerCell.svelte.test.ts`): a "No cook" target fades a
    chip with a cook and a help yourself chip, not a chip with no cooks or
    only a deleted cook; it rings no eater icon.
- [x] **3. The icon.** New `src/lib/components/NoCookIcon.svelte`, modelled
  on `HelpYourselfIcon.svelte`.
  - Tests first (`NoCookIcon.svelte.test.ts`): it's `aria-hidden` and holds
    an SVG; `highlighted` adds the ring class.
- [x] **4. The button.** `HighlightPicker.svelte` takes a `noCook` flag and
  renders the button, its status and its Clear focus (`keyOf` needs the new
  kind), with `plan.highlight.noCook` and `plan.highlight.noCookStatus` in
  `en.ts`.
  - Tests first (`HighlightPicker.svelte.test.ts`): the button sits after
    help yourself and before the cooks; it's named and titled "No cook"; no
    button without `noCook`; the group shows with only `noCook`; pressing
    sets the selection and `aria-pressed`, pressing again clears; pressing a
    person after it sets its `aria-pressed` to false; the status wording;
    Clear focuses it; a mouse hover previews a `noCook` target; Enter and
    Space work.
- [x] **5. In the planner.** `PlannerGrid.svelte` works out `noCook` from the
  chips (with `matchesTarget(NO_COOK, chip)`), passes it to the picker, and
  clears a `noCook` selection once no chip is unassigned.
  - Tests first (`PlannerGrid.svelte.test.ts`): pressing "No cook" fades the
    chips with a cook or help yourself, in both layouts; a chip whose only
    cook was deleted doesn't fade; a mealtime outside the holiday's dates
    doesn't show the button; giving the last unassigned mealtime a cook
    removes the button and clears the selection.
- [x] **6. End-to-end.** In `tests/e2e/plan.test.ts`, on a phone-sized
  viewport, tap "No cook" and check a chip with a cook fades and one without
  doesn't, then tap "Clear" and check nothing is faded, with
  `expectNoAxeViolations`.
- [x] **7. Docs.**
  - DESIGN.md §7.6 "Highlighting": add the "No cook" target, button and
    status; in the accessibility section's "Planner grid", mention the cook
    group and its "No cook" button alongside "Highlight person".
  - TODOs.md: remove "Unassigned mealtimes".
  - Check markdownlint and cSpell.
- [x] **8. Verify.** Run `make test` and `make test-e2e`, then
  `make deploy-test`, coordinating the test deployment with the other
  session. Check the "You can" list in the test environment, on desktop and a
  phone-sized viewport, in light and dark mode, using the test environment's
  MCP tools to set up the data each check needs.
- [ ] **9. PR.** Open the PR, summarising the feature and linking this plan.
