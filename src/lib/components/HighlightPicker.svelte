<!--
  @component
  The planner's "Highlight person" control (PERSON_HIGHLIGHT_CONTROL.md): a
  row of the holiday's attendees, in holiday order, as `PersonIcon` buttons.
  Pressing one selects that attendee in the planner's highlight; pressing the
  selected one again clears it. The selected button is pressed
  (`aria-pressed`), and while someone is selected, "Highlighting {name}" and a
  "Clear" button show beside the row. Hovering an icon with a mouse previews
  its attendee over the selection, without pressing its button. Clicking a
  button ends its own icon's hover, so the change shows at once; the next
  pointerenter hovers again. Clear moves focus to the cleared attendee's
  button, as Clear itself goes away.

  Renders nothing with fewer than two attendees, or outside a highlight
  (there's nothing for it to set).
-->
<script lang="ts">
  import type { Schemas } from '#lib/api/client.js';
  import { t } from '#lib/i18n/en.js';
  import { personTarget, readHighlight, sameTarget } from './highlight.svelte.js';
  import PersonIcon from './PersonIcon.svelte';

  let {
    attendees
  }: {
    /** The holiday's attendees, in holiday order, which sets their colours. */
    attendees: readonly Pick<Schemas['Attendee'], 'id' | 'name' | 'initials'>[];
  } = $props();

  const highlight = readHighlight();
  const labelId = $props.id();

  /** The selected person, if one is selected and among these attendees. */
  const selected = $derived.by(() => {
    const target = highlight?.selected;
    return target?.kind === 'person'
      ? attendees.find((attendee) => attendee.id === target.id)
      : undefined;
  });

  /** Each attendee's button, by attendee ID, to move focus to. */
  const buttons: Record<string, HTMLButtonElement> = $state({});

  /** Selects or deselects an attendee, ending their icon's hover so the change shows. */
  function press(id: string) {
    if (!highlight) return;
    const target = personTarget(id);
    if (sameTarget(highlight.hovered, target)) highlight.unhover();
    highlight.toggle(target);
  }

  /** Clears the selection, moving focus to the cleared attendee's button before Clear goes. */
  function clearSelection() {
    if (!highlight || !selected) return;
    buttons[selected.id]?.focus();
    highlight.clearSelection();
  }
</script>

{#if highlight && attendees.length >= 2}
  <div class="picker">
    <span id={labelId} class="label">{t('plan.highlight.label')}</span>
    <div class="people" role="group" aria-labelledby={labelId}>
      {#each attendees as attendee, index (attendee.id)}
        <button
          bind:this={buttons[attendee.id]}
          type="button"
          class="person"
          aria-label={attendee.name}
          title={attendee.name}
          aria-pressed={sameTarget(highlight.selected, personTarget(attendee.id))
            ? 'true'
            : 'false'}
          onclick={() => press(attendee.id)}
        >
          <PersonIcon {attendee} {index} decorative />
        </button>
      {/each}
    </div>
    <!-- Always there, so screen readers hear the status change. -->
    <p class="status" aria-live="polite">
      {#if selected}{t('plan.highlight.status', { name: selected.name })}{/if}
    </p>
    {#if selected}
      <button type="button" class="clear" onclick={clearSelection}>
        {t('plan.highlight.clear')}
      </button>
    {/if}
  </div>
{/if}

<style>
  /* Phone first: the label, icons, status and Clear wrap onto as many lines as they need. */
  .picker {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--space-1) var(--space-2);
    color: var(--color-text);
    font-size: var(--font-size-sm);
  }

  .label {
    font-weight: var(--font-weight-bold);
  }

  .people {
    display: flex;
    flex-wrap: wrap;
    gap: var(--space-1);
  }

  /* No button chrome: the icon is the button. At least 44px to tap. */
  .person {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    min-inline-size: 2.75rem;
    min-block-size: 2.75rem;
    margin: 0;
    padding: 0;
    border: 0;
    border-radius: var(--radius-full);
    background: none;
    color: inherit;
    font: inherit;
    cursor: pointer;
  }

  .person:focus-visible,
  .clear:focus-visible {
    outline: var(--focus-ring-width) solid var(--color-focus-ring);
    outline-offset: var(--focus-ring-offset);
  }

  /* Shown even when empty: a hidden live region may not be announced. */
  .status {
    margin: 0;
  }

  .clear {
    min-block-size: 2.75rem;
    padding: var(--space-1) var(--space-3);
    border: 1px solid var(--color-border);
    border-radius: var(--radius-md);
    background: var(--color-surface);
    color: var(--color-text);
    font: inherit;
    cursor: pointer;
  }
</style>
