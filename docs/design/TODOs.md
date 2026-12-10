# TODOs

Things that have come up, but not yet passed to the AI to resolve.

## Unsaved edits are lost without a warning

Some places in the UI save as you do them, and some need a Save button. Work
gets lost when an editor closes, or the page changes, before Save is pressed.

Standardising on auto-save was considered and rejected: it would put
half-made recipes and ingredients in the catalogue (which can only hide
them), show other planners half-typed changes, replace a draft mid-typing on
a version conflict, have to skip invalid in-between states anyway, make
destructive changes (such as narrowing a meal's dates) instant with no
Cancel, and fail quietly on a poor connection.

Instead:

- **Make the rule explicit** in DESIGN.md: a single control on a list row
  (a checkbox, add, remove, delete) saves at once; anything that opens a form
  or sheet has a Save button.
- **Guard every editor** against losing edits, as the meal editor already
  does: share its leave guard (`beforeNavigate` plus `beforeunload`), and
  use it in the recipe editor, every sheet and every inline form. Escape and
  Cancel are the user saying no, so they discard without asking.
- **Optionally, show the state:** "Unsaved changes" by an editor's Save
  button.
