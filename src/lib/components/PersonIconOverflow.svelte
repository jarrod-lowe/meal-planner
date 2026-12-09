<!--
  @component
  The neutral "+N" circle after a row of `PersonIcon`s (PERSON_INITIALS.md,
  Planner): N is how many attendees aren't shown. Its accessible name and
  `title` list their names; the "+N" is hidden from assistive technology.

  Inside the planner's highlight (PERSON_ICON_HIGHLIGHT.md), it's ringed while
  one of its attendees is highlighted. Hovering it highlights no one.
-->
<script lang="ts">
  import type { Schemas } from '#lib/api/client.js';
  import { t } from '#lib/i18n/en.js';
  import { readHighlight } from './highlight.svelte.js';

  let { attendees }: { attendees: readonly Pick<Schemas['Attendee'], 'id' | 'name'>[] } = $props();

  const highlight = readHighlight();
  const names = new Intl.ListFormat('en', { style: 'short', type: 'unit' });
  const label = $derived(
    t('people.icon.overflow', { names: names.format(attendees.map((a) => a.name)) })
  );
  const highlighted = $derived(attendees.some((a) => a.id === highlight?.id));
</script>

<span
  class={['overflow', highlighted && 'highlighted']}
  role="img"
  aria-label={label}
  title={label}
>
  <span aria-hidden="true">{t('people.icon.overflowCount', { count: attendees.length })}</span>
</span>

<style>
  .overflow {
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
