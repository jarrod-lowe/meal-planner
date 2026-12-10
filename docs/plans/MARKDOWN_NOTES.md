# Markdown in notes

**Goal:** notes can use a small, safe subset of markdown: tick-boxes
(`- [ ]`), bulleted and numbered lists, and emphasis. The cook can tick a
note's tick-boxes in the cooking view, kept on the device like the
ingredient ticks. No note can inject HTML or script.

You can:

- write a recipe's notes as a numbered method with `- [ ]` steps, and tick the
  steps off in the cooking view; the ticks survive a reload and clear with the
  ingredient ticks
- write a person note with a list or emphasis, see it formatted on the People
  page, and tick its tick-boxes in the cooking view
- write a stock change note with markdown and see it formatted in the stock
  history
- type HTML, a link, a heading or a table into any note and see it shown as
  the text you typed, never as markup
- see the formatted notes on the seeded test holiday

This is not a numbered phase in
[IMPLEMENTATION_PLAN.md](IMPLEMENTATION_PLAN.md). It's one feature, in one PR,
on the branch `todo-markdown-notes`.

## Decisions

- **Which notes:** recipe notes, person notes and stock change notes, wherever
  they're shown: the cooking view (recipe and person notes), the People page
  (person notes) and the stock history (stock notes). Diet notes are
  generated text, not notes, and stay plain. Nothing changes in storage, the
  API, the Lambdas or the length limits: a note is still a string, and only
  its display changes.
- **Safety:** no markdown-to-HTML string, no sanitiser, no `{@html}`. A
  CommonMark parser returns a tree; our own pure function maps it to a small
  note tree; a Svelte component renders that, so every piece of text goes
  through Svelte's escaping. The CSP is unchanged.
- **Parser:** `mdast-util-from-markdown` with `micromark-extension-gfm-task-list-item`
  and `mdast-util-gfm-task-list-item`, at their latest versions. Not our own
  parser: lists and emphasis have too many edge cases.
- **Allowed:** paragraphs, line breaks, bulleted and numbered lists (nested
  too, keeping a numbered list's start), list items with or without a
  tick-box, emphasis, strong emphasis and inline code.
- **Everything else is source text:** raw HTML, links, images, headings,
  block quotes, code blocks, tables and anything unknown show as the text
  that was typed (sliced from the note by the node's position), so nothing is
  lost or hidden. Tables aren't parsed at all (no GFM table extension), so a
  table is a paragraph whose lines show as typed. Adding a feature later
  means allowing one more node type.
- **Line breaks kept:** a single line break in a note stays a line break, as
  today, rather than joining the lines the way CommonMark does. Existing notes
  read the same unless they happen to use markdown syntax.
- **Tick-boxes in the cooking view:** each is a `<label>` wrapping a visible
  native checkbox and the item's text, as the ingredient lines are; a ticked
  item is struck through and muted. A tick-box replaces a bulleted item's
  bullet; a numbered item keeps its number.
  - Stored in the mealtime's existing `cook-ticks.ts` entry. The key is
    `note:<scope>:<n>:<item text>`, where the scope is `recipe` or the
    attendee's ID, and `<n>` counts earlier items with the same text, so
    editing other lines keeps a tick. Ingredient keys are UUIDs, so they
    can't clash.
  - A tick-box written `[x]` starts ticked. The stored key flips it, so the
    cook can untick it, and clearing the ticks puts it back as written.
  - The cooking view's clear-ticks button shows when any stored key still
    counts: a ticked ingredient, or a note tick-box key (ticked, or an `[x]`
    item unticked) from a note shown, even for a recipe with no lines. It
    clears both kinds.
- **Elsewhere, tick-boxes are display-only:** a disabled checkbox showing the
  written state, named by the item's text.
  - In the stock history, the note sits after the entry's button, inside its
    `li`, not inside the button, as a button can't hold lists or checkboxes.
    Tapping the note doesn't open the edit sheet.
- **Person notes in the cooking view:** each list item is the eater's name in
  bold, then their note rendered below it, rather than "Ann: hates
  mushrooms" on one line, as a note can now be a list.
- **Editing:** the text boxes stay plain. Each gets a short help line
  (`notes.markdownHelp`): "You can use markdown: “- [ ]” for a tick-box, “-”
  or “1.” for a list, \*italic\* and \*\*bold\*\*." No preview.
- **MCP:** unchanged tools; the server instructions say notes may use that
  markdown subset, and that tick-boxes are ticked only in the app.
- **Seed:** one sample recipe's notes become a numbered method with
  tick-boxes, and one person note gets a short list.
- **Bundle:** the parser adds roughly 30–40 KB minified to the app. It loads
  with the app, not lazily, to keep it simple.

## Open questions for approval

1. `[x]` starts ticked and the cook's tick flips it (above), or should a
   written `[x]` be fixed?
2. Help text only, no preview: enough?
3. Links as source text for now, rather than `http:`/`https:` links?
4. The 30–40 KB bundle cost: acceptable?

## Checklist

- [x] **1. Dependencies and the note tree.** Add the three packages.
  `src/lib/notes/parse.ts`: `parseNote(text): NoteBlock[]`, mapping mdast to
  our own types (`paragraph`, `list`, `item` with `checked`, `text`,
  `emphasis`, `strong`, `code`, `break`, and `source` for everything else).
  Pure TypeScript, no Svelte or DOM.
  - Tests first (`src/lib/notes/parse.test.ts`): each allowed construct;
    nested and numbered lists with a start; `[ ]`, `[x]` and `[X]`; single
    line breaks kept; HTML, links, images, headings, quotes, code blocks and
    tables become `source` with exactly the typed text; an empty or blank
    note is `[]`; a `fast-check` property that every node is an allowed type
    and every `source` text appears in the input.
  - Files: `package.json`, `package-lock.json`, `src/lib/notes/parse.ts`,
    `parse.test.ts`.
- [x] **2. Tick-box keys.** `src/lib/notes/ticks.ts`: the key for each
  tick-box item in a parsed note, for a scope, with the occurrence count; and
  the shown state from the written state and the stored keys.
  - Tests first (`src/lib/notes/ticks.test.ts`): keys are stable when other
    lines change; repeated texts get different keys; `[x]` with no stored key
    is ticked and with one is not; scopes don't clash.
  - Files: `src/lib/notes/ticks.ts`, `ticks.test.ts`.
- [x] **3. The `NoteText` component.** Renders a note's text through
  `parseNote`, with line breaks kept and long words wrapped. With a `ticks`
  prop (the shown state and a toggle), tick-boxes are live; without it,
  disabled. Colours from `theme.css`.
  - Tests first (`src/lib/components/NoteText.svelte.test.ts`): lists,
    emphasis and code render as `ul`/`ol`/`li`, `em`, `strong`, `code`; a
    corpus of XSS payloads (`<script>`, `<img onerror>`, `javascript:` links,
    HTML entities, `<svg>`) renders as text with no elements or attributes
    beyond the allowlist; a `fast-check` property over random input that the
    rendered DOM has only allowed tags and no `href`, `src`, `style` or `on*`
    attributes; live tick-boxes toggle by click and keyboard and are named
    by their text; display-only ones are disabled.
  - Files: `src/lib/components/NoteText.svelte`, its test,
    `src/lib/i18n/en.ts` if it needs any text.
- [x] **4. Cooking view.** Recipe notes and person notes through `NoteText`,
  with live tick-boxes stored in the mealtime's ticks; the clear-ticks button
  covers note ticks.
  - Tests first (`src/lib/components/CookingView.svelte.test.ts`): a recipe
    note's tick-box ticks, is struck through and survives a remount; a `[x]`
    item can be unticked; the clear button shows for a note tick alone and
    clears both kinds; a person note's tick-boxes are separate from the
    recipe's; person notes show the name, then the formatted note.
  - Files: `src/lib/components/CookingView.svelte`, its test,
    `src/lib/i18n/en.ts`.
- [x] **5. People page and stock history.** Person notes and stock notes
  through `NoteText`, display-only.
  - Tests first (`AttendeeList.svelte.test.ts`,
    `StockHistory.svelte.test.ts`): a note with a list and emphasis renders
    formatted; its tick-boxes are disabled; HTML shows as text.
  - Files: `src/lib/components/AttendeeList.svelte`,
    `src/lib/components/StockHistory.svelte`, their tests.
- [x] **6. Editors' help text.** The help line on the recipe notes, person
  note and stock note text boxes, tied with `aria-describedby`.
  - Tests first (`RecipeEditor.svelte.test.ts`,
    `AttendeeList.svelte.test.ts`, `StockChangeSheet.svelte.test.ts`): each
    text box is described by the help line.
  - Files: `RecipeEditor.svelte`, `AttendeeList.svelte`,
    `StockChangeSheet.svelte`, their tests, `src/lib/i18n/en.ts`.
- [x] **7. MCP instructions.** Say notes may use the subset, and tick-boxes
  are ticked only in the app.
  - Tests first (`backend/mcp/src/instructions.test.ts`, if there is one):
    the instructions mention it.
  - Files: `backend/mcp/src/instructions.ts`.
- [x] **8. Seed.** A recipe method with tick-boxes and a person note with a
  list.
  - Tests first: run the jq locally and check the strings.
  - Files: `scripts/seed-catalogue.json`, `scripts/seed-test.jq`.
- [x] **9. End-to-end.** In Playwright, on desktop and a phone-sized
  viewport: a recipe note's tick-box ticks in the cooking view and is still
  ticked after a reload; a person note with a list shows formatted on the
  People page and in the cooking view; a note containing `<img src=x
  onerror=alert(1)>` shows as text, and no dialog opens.
  - Files: `tests/e2e/` (the cooking test), `tests/e2e/mock-api.ts`.
- [x] **10. Docs.**
  - DESIGN.md: notes are a markdown subset (§2.2 and where recipe and stock
    notes are described); the cooking view's note tick-boxes and keys; the
    People page and stock history; why there's no `{@html}`.
  - MCP.md: notes may use the subset.
  - PROJECT_BRIEF.md: the notes' formatting, if it describes notes.
  - TODOs.md: remove "Support markdown in notes".
  - `.vscode/settings.json`: `mdast`, `micromark` and any other new words.
  - Check markdownlint and cSpell.
- [x] **11. Verify.** Run `make test`, `make test-e2e`, `make deploy-test`
  and `make seed-test`. Check the "You can" items in the test environment
  through Playwright on desktop and a phone-sized viewport, in light and dark
  mode, including a note written before this change. Then open the PR.
