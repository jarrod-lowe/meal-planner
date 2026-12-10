<script lang="ts">
  // A note as a small, safe subset of markdown (src/lib/notes/parse.ts).
  // Every piece of the note is rendered as text through Svelte's escaping:
  // there's no {@html} and no attribute built from the note. Tick-box items
  // are live with `ticks`, and disabled, showing the written state, without.
  import type { ClassValue } from 'svelte/elements';
  import { parseNote, type NoteBlock, type NoteInline, type NoteItem } from '#lib/notes/parse.js';
  import { isTicked, noteTickKeys } from '#lib/notes/ticks.js';

  interface Ticks {
    /** `recipe` or the attendee's ID; part of each tick-box's key. */
    scope: string;
    /** The stored keys, each flipping its item's written state. */
    stored: ReadonlySet<string>;
    /** Called with an item's key when the cook ticks or unticks it. */
    toggle: (key: string) => void;
  }

  interface Props {
    /** The note as written. */
    text: string;
    /** Makes tick-boxes live; without it they're display-only. */
    ticks?: Ticks;
    /** Classes for the wrapper, beside `note-text`. */
    class?: ClassValue;
  }

  let { text, ticks, class: className }: Props = $props();

  const blocks = $derived(parseNote(text));
  // Keyed by node, so looked up with the same tree that's rendered.
  const keys = $derived(ticks ? noteTickKeys(blocks, ticks.scope) : undefined);

  function shownTicked(item: NoteItem): boolean {
    const key = keys?.get(item);
    return ticks && key !== undefined ? isTicked(item, key, ticks.stored) : item.checked === true;
  }

  function toggle(item: NoteItem): void {
    const key = keys?.get(item);
    if (ticks && key !== undefined) ticks.toggle(key);
  }
</script>

{#snippet inlines(nodes: readonly NoteInline[])}
  {#each nodes as node, i (i)}
    {#if node.type === 'text'}{node.text}{:else if node.type === 'emphasis'}<em>
        {@render inlines(node.children)}
      </em>{:else if node.type === 'strong'}<strong>
        {@render inlines(node.children)}
      </strong>{:else if node.type === 'code'}<code>
        {node.text}
      </code>{:else if node.type === 'break'}<br />{:else}<span class="source">
        {node.text}
      </span>{/if}
  {/each}
{/snippet}

{#snippet blockList(nodes: readonly NoteBlock[])}
  {#each nodes as block, i (i)}
    {#if block.type === 'paragraph'}
      <p>{@render inlines(block.children)}</p>
    {:else if block.type === 'list'}
      {#if block.ordered}
        <ol start={block.start === 1 ? undefined : block.start}>
          {#each block.items as item, j (j)}{@render listItem(item)}{/each}
        </ol>
      {:else}
        <ul>
          {#each block.items as item, j (j)}{@render listItem(item)}{/each}
        </ul>
      {/if}
    {:else}
      <p class="source">{block.text}</p>
    {/if}
  {/each}
{/snippet}

{#snippet listItem(item: NoteItem)}
  {#if item.checked === null}
    <li>{@render blockList(item.children)}</li>
  {:else}
    {@const [first, ...rest] = item.children}
    <li class={['task', { ticked: shownTicked(item) }]}>
      <!-- The whole line is the tap target, and names the checkbox. -->
      <label>
        <input
          type="checkbox"
          checked={shownTicked(item)}
          disabled={!ticks}
          onchange={() => toggle(item)}
        />
        <span class="text">
          {#if first?.type === 'paragraph'}
            {@render inlines(first.children)}
          {:else if first?.type === 'source'}
            <span class="source">{first.text}</span>
          {/if}
        </span>
      </label>
      {@render blockList(first?.type === 'list' ? item.children : rest)}
    </li>
  {/if}
{/snippet}

<div class={['note-text', className]}>{@render blockList(blocks)}</div>

<style>
  .note-text {
    overflow-wrap: anywhere;
  }

  /* Compact, to sit where a plain paragraph of notes did. */
  .note-text :where(p, ul, ol) {
    margin-block: 0 var(--space-2);
  }

  .note-text :where(p, ul, ol):last-child {
    margin-block-end: 0;
  }

  .note-text :where(ul, ol) {
    padding-inline-start: 1.5em;
  }

  .note-text li :where(p, ul, ol) {
    margin-block: 0;
  }

  /* Text that isn't in the subset, shown as typed, line breaks and all. */
  .source {
    white-space: pre-wrap;
  }

  /* A tick-box replaces a bullet; a numbered item keeps its number. */
  ul > .task {
    list-style: none;
    margin-inline-start: -1.5em;
  }

  /* The whole line is the tap target. */
  label {
    display: flex;
    align-items: baseline;
    gap: var(--space-2);
    padding-block: var(--space-1);
    cursor: pointer;
  }

  input {
    flex: none;
    inline-size: 1.25rem;
    block-size: 1.25rem;
    margin: 0;
    accent-color: var(--color-primary);
    cursor: pointer;
    /* Sits on the text's first line, however the line wraps. */
    align-self: start;
    margin-block-start: 0.1em;
  }

  label:has(input:disabled),
  input:disabled {
    cursor: default;
  }

  .text {
    flex: 1 1 auto;
    min-inline-size: 0;
  }

  /* Ticked: struck through and muted; nested items keep their own state. */
  .ticked > label > .text {
    color: var(--color-text-muted);
    text-decoration: line-through;
  }
</style>
