<!--
  @component
  The neutral "+N" circle after a row of `PersonIcon`s (PERSON_INITIALS.md,
  Planner): N is how many attendees aren't shown. Its accessible name and
  `title` list their names; the "+N" is hidden from assistive technology.

  Given `notes`, the hidden attendees' diet notes (DIET_NOTE_BADGES.md), it
  draws a `DietBadge` for the worst of them, and its accessible name and
  `title` add their text after the names: "Also: Cy, Di; Cy (vegetarian):
  Lasagne doesn’t suit". Like a badged `PersonIcon`, it then takes some end
  margin.

  Inside the planner's highlight (PERSON_ICON_HIGHLIGHT.md), it's ringed while
  one of its attendees is the highlighted person. Hovering it highlights no one.
-->
<script lang="ts">
  import type { Schemas } from '#lib/api/client.js';
  import { t } from '#lib/i18n/en.js';
  import DietBadge from './DietBadge.svelte';
  import { iconNotesLabel, worstSuitability, type IconNote } from './diet-notes.js';
  import { readHighlight } from './highlight.svelte.js';

  let {
    attendees,
    notes = []
  }: {
    attendees: readonly Pick<Schemas['Attendee'], 'id' | 'name'>[];
    /** The hidden attendees' diet notes, with their text. */
    notes?: readonly IconNote[];
  } = $props();

  const highlight = readHighlight();
  const names = new Intl.ListFormat('en', { style: 'short', type: 'unit' });
  const badge = $derived(worstSuitability(notes));
  const label = $derived(
    [
      t('people.icon.overflow', { names: names.format(attendees.map((a) => a.name)) }),
      ...(notes.length > 0 ? [iconNotesLabel(notes)] : [])
    ].join(t('dietNotes.separator'))
  );
  const highlighted = $derived(attendees.some((a) => a.id === highlight?.ringed));
</script>

<span
  class={['overflow', highlighted && 'highlighted', badge && 'badged']}
  role="img"
  aria-label={label}
  title={label}
>
  <span aria-hidden="true">{t('people.icon.overflowCount', { count: attendees.length })}</span>
  {#if badge}<DietBadge suitability={badge} />{/if}
</span>

<style>
  .overflow {
    /* Holds the diet badge. */
    position: relative;
    display: inline-flex;
    flex: none;
    align-items: center;
    justify-content: center;
    box-sizing: border-box;
    min-inline-size: var(--space-6);
    block-size: var(--space-6);
    padding-inline: var(--space-1);
    border: 1px solid var(--color-border);
    border-radius: var(--space-6);
    background: var(--color-surface-raised);
    color: var(--color-text);
    font-size: var(--font-size-xs);
    font-weight: var(--font-weight-bold);
    line-height: 1;
    white-space: nowrap;
    outline: 2px solid transparent;
    outline-offset: 1px;
    transition: outline-color 120ms;
  }

  /* Room for the badge's overhang, so it doesn't cover what follows. */
  .badged {
    margin-inline-end: var(--space-1);
  }

  /* One of its attendees is the planner's highlighted one: an outline, so nothing moves. */
  .highlighted {
    outline-color: var(--color-text);
  }

  @media (prefers-reduced-motion: reduce) {
    .overflow {
      transition: none;
    }
  }
</style>
