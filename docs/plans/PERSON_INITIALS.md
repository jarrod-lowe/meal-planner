# Person initials icons

**Goal:** make each attendee recognisable at a glance by an initials icon: a
coloured circle with one or two letters. It shows on the People page and on
the planner, where each meal shows who's eating.

You can:

- see each attendee's initials icon beside their name on the People page
- set an attendee's initials yourself, or leave them blank to use the
  automatic ones
- see on the planner, desktop and phone, the icons of the attendees eating at
  each meal, with how many are eating
- hear or hover an icon to get the attendee's full name
- read and set an attendee's initials with the MCP tools `list_attendees` and
  `update_attendee`

This is not a numbered phase in
[IMPLEMENTATION_PLAN.md](IMPLEMENTATION_PLAN.md). It's one PR on the branch
`person-initials-icons`.

## Decisions

- **Attendees only.** Members (people who can plan the holiday) get no icon.
- **Initials** (a new domain term in PROJECT_BRIEF.md) are an attendee's
  custom initials if set, else automatic ones:
  - **Automatic:** ignore text in round or square brackets ("Bob (kid)" →
    "B"), then take the words of the name that contain a letter or digit.
    Use the first letter or digit of the first word and of the last word, in
    upper case. A one-word name gives one character ("Mum" → "M"). A name
    with no letter or digit outside brackets gives "?".
  - **Custom:** an optional attendee field `initials` holds 1–2 letters or
    digits, in any script (Unicode `L`/`N`). Leading and trailing spaces are
    trimmed. It's stored as typed and shown in upper case. Blank or absent
    means automatic. The browser and the Go backend check it the same way.
  - **Duplicates:** two attendees can end up with the same initials, and
    nothing fixes that automatically. Colour and custom initials tell them
    apart.
- **Colour** comes from the attendee's position in the holiday's attendee
  order (creation order), cycling through 8 person colours. So the first 8
  people always have different colours. Deleting someone shifts the colour
  of the people added after them; that's accepted. The colour isn't stored.
- **Palette:** `theme.css` gets `--color-person-1` to `--color-person-8`,
  each with a letter colour `--color-person-<n>-text`, in light and dark
  versions:
  - The colours start from Okabe–Ito and stay distinct under protanopia,
    deuteranopia and tritanopia.
  - They're kept clearly apart from the danger and warning colours.
  - Each letter colour has at least 4.5:1 contrast against its fill.
  - The human approves the values from a swatch page before item 1.
- **Accessibility:** an icon has the attendee's full name as its accessible
  name and `title`, and the letters are hidden from assistive technology.
  Colour is never the only information carried.
- **Planner:** each meal chip shows a row of icons plus the existing
  "N eating" text. With more than 6 eaters it shows the first 5 icons and a
  neutral "+N" circle, whose accessible name lists the remaining names. Icons
  are in attendee order. The desktop table and the phone cards look the same.
  The "away" and diet marks stay as text, unchanged.
- **People page:** the icon goes before the name in each attendee row. The
  Rename form gets a second field, "Initials (optional)", whose placeholder
  shows the automatic initials.
- **Out of scope:** icons in Who's eating, the meal editor, the cooking view
  and Next 48 hours. TODOs.md gets this as a new item.
- **Preserving initials:** every existing attendee write keeps `initials`:
  renames, diet checkboxes, away dates, and MCP `update_attendee` when it's
  not given. `initials: null` in MCP clears it.

## Checklist

### PR: Person initials icons

- [x] **1. API field.** Add optional `initials` to `Attendee` and
  `AttendeeInput` in `openapi.yaml` (length 1–2 only: API Gateway rejects
  `\p{…}` patterns, so the Lambda checks the letters), then run
  `make api-types`. In Go, add `Initials` to `model.Attendee` and
  `model.AttendeeInput` (`omitempty` in DynamoDB), and validate it in
  `validate.AttendeeInput` after trimming.
  - Tests first: model JSON and DynamoDB round trip with and without
    initials; validation accepts "J", "jl", "É", "李", "7" and blank, and
    rejects "ABC", "J.", "😀" and "J L"; the store's put keeps the field.
- [x] **2. Initials and colour, pure.** `src/lib/components/initials.ts`:
  - `initialsOf(attendee)` gives the displayed initials.
  - `normaliseInitials(text)` gives the trimmed value, `undefined` if blank,
    or an error key.
  - `personColour(index)` gives 1–8.
  - Tests first: "Jarrod Lowe" → "JL"; "Mum" → "M"; "Bob (kid)" → "B";
    "& Co" → "C"; "" and "!!" → "?"; custom "jl" → "JL"; validation matches
    the Go cases; index 0 → 1, 7 → 8, 8 → 1.
- [x] **3. Palette.** Add the approved `--color-person-*` variables, light
  and dark, to `theme.css`, with their contrast ratios in its header
  comment. Fill / letter colour:

  | #   | Light               | Dark                |
  | --- | ------------------- | ------------------- |
  | 1   | `#085d90`/`#ffffff` | `#085d90`/`#ffffff` |
  | 2   | `#fee73f`/`#1c1b19` | `#f4dd30`/`#1c1b19` |
  | 3   | `#7ad0fb`/`#1c1b19` | `#7ad0fb`/`#1c1b19` |
  | 4   | `#3f9a76`/`#1c1b19` | `#3f9a76`/`#1c1b19` |
  | 5   | `#a97ea6`/`#1c1b19` | `#a97ea6`/`#1c1b19` |
  | 6   | `#e8501a`/`#1c1b19` | `#fb660f`/`#1c1b19` |
  | 7   | `#1f3d33`/`#ffffff` | `#d0eed5`/`#1c1b19` |
  | 8   | `#eba351`/`#1c1b19` | `#a5520c`/`#ffffff` |

- [x] **4. `PersonIcon.svelte`.** Props: the attendee and its index. Size
  from a spacing variable; text and colours only from `en.ts` and
  `theme.css`. Every icon has a thin `--color-border` edge, because some
  fills (yellow, sky blue, light orange; blue in dark mode) are close to the
  surface. Also add a `+N` variant, `PersonIconOverflow`.
  - Tests first: renders the initials; the accessible name and `title` are
    the full name; the letters are `aria-hidden`; the colour class follows
    the index; the overflow variant's accessible name lists the remaining
    names.
- [x] **5. People page.** `AttendeeList.svelte`: the icon before the name,
  and the Initials field in the Rename form.
  - Tests first: the icon shows; saving the Rename form with initials sends
    them; a blank value sends none; an invalid value shows the error and
    doesn't save; diet and away-date changes send the existing initials back
    unchanged.
- [x] **6. Planner.** `planner-grid.ts` adds the eaters (attendee and index)
  to the chip data. `PlannerCell.svelte` shows the icon row, then
  "N eating", with the "+N" overflow above 6.
  - Tests first: `planner-grid.test.ts` lists eaters in attendee order;
    `PlannerCell` shows 6 icons for 6 eaters, and 5 icons plus "+4" for 9;
    the "away" and diet marks are unchanged.
- [x] **7. MCP.** `backend/mcp/src/attendees.ts`: `list_attendees` returns
  `initials` (custom only, or absent). `update_attendee` takes
  `initials` (a string, or `null` to clear) and keeps it when not given.
  Update the tool descriptions and `instructions.ts`.
  - Tests first: listing includes custom initials; update sets, clears and
    preserves them; an invalid value is refused with the API's message.
- [x] **8. Docs.**
  - DESIGN.md: the attendee data model and DynamoDB item, planner chips
    (§ around line 905), the People page (around line 1351) and the colour
    tokens (§7.1).
  - PROJECT_BRIEF.md: the term **initials**.
  - TODOs.md: replace this item with the out-of-scope follow-up.
  - Check markdownlint and cSpell.
- [ ] **9. Verify.** Run `make test`, `make test-e2e` and
  `make deploy-test`, then check the "You can" list in the test
  environment, on desktop and phone widths, in light and dark mode.
