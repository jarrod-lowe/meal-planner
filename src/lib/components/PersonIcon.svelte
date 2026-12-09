<!--
  @component
  An attendee's initials icon (PERSON_INITIALS.md): a circle in their person
  colour, from their index in the holiday's attendee order, with their
  initials. Its accessible name and `title` are the full name; the letters are
  hidden from assistive technology.

  Set `decorative` where the attendee's name is already shown beside the icon,
  so screen readers don't hear it twice: the whole icon is then hidden from
  assistive technology, with no role, accessible name or `title`, but keeps its
  initials and colour.

  Inside the planner's highlight (PERSON_ICON_HIGHLIGHT.md,
  PERSON_HIGHLIGHT_CONTROL.md), hovering the icon with a mouse highlights its
  attendee over any selection, and the icon is ringed while they're
  highlighted. Leaving or removing the hovered icon ends the hover, so the
  selection shows again. Touch and pen do nothing. Elsewhere there's no
  highlight, so it does neither.
-->
<script lang="ts">
  import { onDestroy } from 'svelte';
  import type { Schemas } from '#lib/api/client.js';
  import { readHighlight } from './highlight.svelte.js';
  import { initialsOf, personColour } from './initials.js';

  let {
    attendee,
    index,
    decorative = false
  }: {
    attendee: Pick<Schemas['Attendee'], 'id' | 'name' | 'initials'>;
    index: number;
    decorative?: boolean;
  } = $props();

  const highlight = readHighlight();
  const initials = $derived(initialsOf(attendee));
  const colour = $derived(personColour(index));
  const highlighted = $derived(highlight?.id === attendee.id);

  // Whether this icon set the hover and the mouse is still over it.
  let hovered = false;

  // A mouse only: touch and pen have no hover that ends.
  function onpointerenter(event: PointerEvent) {
    if (event.pointerType !== 'mouse') return;
    hovered = true;
    highlight?.hover(attendee.id);
  }

  function onpointerleave(event: PointerEvent) {
    if (event.pointerType !== 'mouse') return;
    hovered = false;
    highlight?.unhover();
  }

  // Removed while hovered (a re-render, a deleted chip), the icon gets no
  // pointerleave, so it ends the hover itself, leaving the selection. Other
  // icons leave it be.
  onDestroy(() => {
    if (hovered) highlight?.unhover();
  });
</script>

{#if decorative}
  <span
    class={['icon', `person-${colour}`, highlighted && 'highlighted']}
    aria-hidden="true"
    {onpointerenter}
    {onpointerleave}
  >
    {initials}
  </span>
{:else}
  <span
    class={['icon', `person-${colour}`, highlighted && 'highlighted']}
    role="img"
    aria-label={attendee.name}
    title={attendee.name}
    {onpointerenter}
    {onpointerleave}
  >
    <span aria-hidden="true">{initials}</span>
  </span>
{/if}

<style>
  .icon {
    display: inline-flex;
    flex: none;
    align-items: center;
    justify-content: center;
    box-sizing: border-box;
    inline-size: var(--space-6);
    block-size: var(--space-6);
    border: 1px solid var(--color-border);
    border-radius: 50%;
    background: var(--fill);
    color: var(--letters);
    font-size: var(--font-size-xs);
    font-weight: var(--font-weight-bold);
    line-height: 1;
    white-space: nowrap;
    outline: 2px solid transparent;
    outline-offset: 1px;
    transition: outline-color 120ms;
  }

  /* The planner's highlighted attendee: an outline, so nothing moves. */
  .highlighted {
    outline-color: var(--color-text);
  }

  @media (prefers-reduced-motion: reduce) {
    .icon {
      transition: none;
    }
  }

  .person-1 {
    --fill: var(--color-person-1);
    --letters: var(--color-person-1-text);
  }

  .person-2 {
    --fill: var(--color-person-2);
    --letters: var(--color-person-2-text);
  }

  .person-3 {
    --fill: var(--color-person-3);
    --letters: var(--color-person-3-text);
  }

  .person-4 {
    --fill: var(--color-person-4);
    --letters: var(--color-person-4-text);
  }

  .person-5 {
    --fill: var(--color-person-5);
    --letters: var(--color-person-5-text);
  }

  .person-6 {
    --fill: var(--color-person-6);
    --letters: var(--color-person-6-text);
  }

  .person-7 {
    --fill: var(--color-person-7);
    --letters: var(--color-person-7-text);
  }

  .person-8 {
    --fill: var(--color-person-8);
    --letters: var(--color-person-8-text);
  }
</style>
