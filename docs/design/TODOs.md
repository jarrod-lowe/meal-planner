# TODOs

Things that have come up, but not yet passed to the AI to resolve.

## Support markdown in notes

Specifically, so we can have `[ ]` tick-boxes supported. We'd also want them to
use the storage the same as the ingredients ticking does.

This would apply to all types of notes.

We should _only_ do this, if we can handle the markdown safely.

Lists (bulleted and numbered) and emphasis are supporting goals.

Findings (planned in [MARKDOWN_NOTES.md](../plans/MARKDOWN_NOTES.md)):

- Every note is plain text today, escaped by Svelte; there's no `{@html}`.
  The CloudFront CSP allows `'unsafe-inline'` scripts, and recipes are in the
  shared catalogue, so any HTML injection would be stored XSS across holidays.
- So: no markdown-to-HTML string, and no sanitiser. Parse with a proven
  CommonMark parser that returns a tree (`mdast-util-from-markdown`, with the
  GFM task-list extension), and render an allowlist of node types through
  Svelte components. Anything else shows as its source text.
- Don't write our own parser: lists and emphasis make that a trap.
- Ticks fit the cooking view's per-mealtime `cook-ticks.ts` storage, keyed by
  the item's text.

## Save and auto-save inconsistency

Some places in the UI save as you do them. Some require pressing a Save button.
It is not always obvious which is the case, resulting in cases where work gets
lost, because it doesn't get saved.

Is it practical to standardise on auto-save? Or would that cause issues of its
own?
