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
-->
<script lang="ts">
  import type { Schemas } from '#lib/api/client.js';
  import { initialsOf, personColour } from './initials.js';

  let {
    attendee,
    index,
    decorative = false
  }: {
    attendee: Pick<Schemas['Attendee'], 'name' | 'initials'>;
    index: number;
    decorative?: boolean;
  } = $props();

  const initials = $derived(initialsOf(attendee));
  const colour = $derived(personColour(index));
</script>

{#if decorative}
  <span class="icon person-{colour}" aria-hidden="true">{initials}</span>
{:else}
  <span class="icon person-{colour}" role="img" aria-label={attendee.name} title={attendee.name}>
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
