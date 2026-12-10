# Person note

**Goal:** a free-text note on each attendee, such as "hates mushrooms",
"arrives late on the 2nd" or "needs the high chair", that the planners, an
MCP client and the cook can all see. Like dietary needs, it's only a note: it
never changes servings, shopping lists or shortfalls.

You can:

- write, change and clear an attendee's note on the People page, and see it
  under their name
- open the cooking view for a mealtime and see the notes of the people eating
  then, after the diet notes, whether or not there are any
- read the notes with `list_attendees`, and set or clear one with
  `update_attendee`, through MCP
- see sample notes on the seeded test holiday

This is not a numbered phase in
[IMPLEMENTATION_PLAN.md](IMPLEMENTATION_PLAN.md). It's one feature, in one PR,
on the branch `todo-person-note`.

## Decisions

- **The field:** `Attendee.note: string`, plain text (no markdown), at most
  500 characters after trimming, line breaks kept. `""` is none. It belongs to
  the attendee, so to one holiday; nothing carries between holidays.
- **Term:** *person note* in PROJECT_BRIEF.md; `note` in code; "Note" as the
  People page's field label.
- **Storage:** a `note` string attribute on the existing attendee item, stored
  trimmed, and absent when blank (`omitempty`). An attendee stored before
  reads back with `""`. No migration.
- **API:** `AttendeeInput` requires `note` (`AttendeeNote`: string, at most
  500 characters), like `awayDates` and `dietaryNeeds`, so every attendee
  `PUT` sends it back and a client that doesn't know about notes can't clear
  one by leaving it out; the Lambda itself stores a missing note as `""`.
  `Attendee` always has `note`. The Lambda checks the length after trimming,
  in characters, not bytes.
- **People page:** a multi-line text box labelled "Note" under each
  attendee's name and initials, saved the way the name is. The list shows the
  note as muted text under the name, line breaks kept.
- **Cooking view:** a separate list after the diet-note list, labelled (e.g.
  "About the eaters"), one item per eater with a note, in attendee order:
  "Ann: hates mushrooms". Only the mealtime's eaters (away attendees are
  already left out). It shows whether or not there are diet notes, and not
  at all when no eater has a note. A meal without a recipe still has no
  cooking view (decided during implementation).
- **Nowhere else:** no tooltip, no icon marker, nothing in the planner or meal
  editor. `PersonIcon`'s name and diet-note labels are unchanged.
- **MCP:** `update_attendee` takes `note`: left out keeps it, `""` clears it,
  checked (a string, ≤ 500 characters after trimming) before any write, and
  counts as a change. `list_attendees` shows `note` only when there is one.
  The server instructions say it's only a note, like dietary needs.
- **Seed:** `make seed-test` gives one or two sample attendees a note.

## Checklist

- [x] **1. Schema and types.** `AttendeeNote` in `openapi.yaml` (string,
  `maxLength: 500`), required on `Attendee` and `AttendeeInput`; run
  `make api-types`. Add `note: ''` to every fixture and caller that builds an
  attendee or `AttendeeInput` so the typecheck passes; every app `PUT` sends
  the current note back.
  - Tests first (`src/lib/api/openapi.test.ts`): an attendee input without
    `note` fails; with `""` and with 500 characters passes; 501 fails.
  - Files: `terraform/module/meal-planner/openapi.yaml`,
    `src/lib/api/types.ts` (generated), `tests/e2e/mock-api.ts`, test
    fixtures, and the components that save attendees.
- [x] **2. Go model, validation and storing.** `Attendee.Note` and
  `AttendeeInput.Note` (`json:"note"`, `dynamodbav:"note,omitempty"`);
  `validate` checks ≤ 500 characters after trimming; the handler stores it
  trimmed.
  - Tests first (`backend/internal/model/model_test.go`,
    `backend/internal/validate/validate_test.go`,
    `backend/cmd/holidays/handler_test.go`): a note survives a DynamoDB round
    trip; a blank note has no attribute; an item without one reads back with
    `"note":""`; 501 characters after trimming (multi-byte included) is a
    `400` naming the field; 500 with surrounding spaces passes and is stored
    trimmed, line breaks kept; a missing note is stored as none.
  - Files: `backend/internal/model/model.go`, `model_test.go`,
    `backend/internal/validate/validate.go`, `validate_test.go`,
    `backend/cmd/holidays/handler.go`, `handler_test.go`.
- [x] **3. MCP.** `update_attendee`'s `note`; `list_attendees` shows it when
  set; instructions and tool descriptions.
  - Tests first (`backend/mcp/src/attendees.test.ts`): `note` alone is a
    change and keeps everything else; `""` clears; left out sends the stored
    note back; a non-string or 501 characters is a tool error before any
    write; `list_attendees` includes `note` only when non-empty.
  - Files: `backend/mcp/src/attendees.ts`, `attendees.test.ts`,
    `backend/mcp/src/instructions.ts`.
- [x] **4. People page.** The "Note" text box and the muted note under the
  name.
  - Tests first (`src/lib/components/AttendeeList.svelte.test.ts`): a stored
    note shows under the name with its line breaks; editing and saving sends
    the trimmed note with the other fields; clearing sends `""`; renaming
    keeps the note; the text box is labelled and limited to 500 characters;
    it works from the keyboard.
  - Files: `src/lib/components/AttendeeList.svelte`, its test,
    `src/lib/i18n/en.ts`.
- [x] **5. Cooking view.** The eaters' notes list.
  - Tests first (`src/lib/components/CookingView.svelte.test.ts`): eaters with
    notes are listed in attendee order after the diet notes; a non-eater's
    and an away attendee's notes aren't; the list shows with no diet notes;
    no list when no eater has a note.
  - Files: `src/lib/components/CookingView.svelte`, its test,
    `src/lib/i18n/en.ts`.
- [x] **6. Seed.** Notes on one or two sample attendees.
  - Tests first: extend the seed check if `make validate` has one; otherwise
    run the jq locally and check the `note` attribute is an `S`.
  - Files: `scripts/seed-test.jq`.
- [x] **7. End-to-end.** In Playwright, on desktop and a phone-sized
  viewport: write a note on the People page, see it there, and see it in the
  cooking view for a mealtime that attendee eats at.
  - Files: `tests/e2e/` (the people or cooking test), `tests/e2e/mock-api.ts`.
- [x] **8. Docs.**
  - DESIGN.md: §2.2 `Attendee` gains `note`; §4 the `note` attribute; §5.2
    the schema limit, the Lambda's check and `AttendeeInput` requiring
    `note`; §7.4 the People page and cooking view.
  - MCP.md: `list_attendees` and `update_attendee` with `note`.
  - PROJECT_BRIEF.md: *person note* under attendees.
  - TODOs.md: remove "Person note".
  - Check markdownlint and cSpell.
- [x] **9. Verify.** Run `make test`, `make test-e2e`, `make deploy-test` and
  `make seed-test`. Check the "You can" items in the test environment: the
  People page and cooking view through Playwright on desktop and a
  phone-sized viewport, in light and dark mode, including an attendee stored
  before notes; the tools through the `meal-planner-test` MCP server
  (`update_attendee` with `note`, then `list_attendees`). Then open the PR.
