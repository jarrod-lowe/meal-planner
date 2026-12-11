<!--
  @component
  The planner's highlight control (PERSON_HIGHLIGHT_CONTROL.md,
  COOK_HIGHLIGHT.md): two groups of buttons on one line, each kept whole with
  its label.

  - "Highlight person": the holiday's attendees, in holiday order, as
    `PersonIcon` buttons. Shown with two or more attendees.
  - "Highlight cook": a help yourself button, while some mealtime is help
    yourself, a "No cook" button, while some mealtime has no cooks and isn't
    help yourself (UNASSIGNED_HIGHLIGHT.md), then the attendees who cook some
    mealtime, in holiday order. Shown while it has a button.

  Pressing a button selects its target (a person, a cook, help yourself or no
  cook) in the planner's highlight, replacing any other; pressing the selected
  one again clears it. The selected button is pressed (`aria-pressed`) and
  ringed. After the groups, a status names what's shown now, the hover else
  the selection ("Highlighting {name}", "Highlighting {name}'s cooking",
  "Highlighting help yourself" or "Highlighting mealtimes with no cook"), and
  one "Clear" shows while something is selected. Hovering with
  a mouse previews over the selection, without pressing a button: a person
  icon its attendee, a cook-group button its target. Clicking a button ends
  its own hover, so the change shows at once; the next pointerenter hovers
  again. Clear moves focus to the cleared target's button, as Clear itself
  goes away.

  Renders nothing when neither group shows, or outside a highlight (there's
  nothing for it to set).
-->
<script lang="ts">
  import type { Attachment } from 'svelte/attachments';
  import type { Schemas } from '#lib/api/client.js';
  import { t } from '#lib/i18n/en.js';
  import HelpYourselfIcon from './HelpYourselfIcon.svelte';
  import {
    cookTarget,
    HELP_YOURSELF,
    NO_COOK,
    personTarget,
    readHighlight,
    sameTarget,
    type HighlightTarget
  } from './highlight.svelte.js';
  import NoCookIcon from './NoCookIcon.svelte';
  import PersonIcon from './PersonIcon.svelte';

  type Attendee = Pick<Schemas['Attendee'], 'id' | 'name' | 'initials'>;

  let {
    attendees,
    cookIds = new Set(),
    helpYourself = false,
    noCook = false
  }: {
    /** The holiday's attendees, in holiday order, which sets their colours. */
    attendees: readonly Attendee[];
    /** The attendees who cook some mealtime; listed in holiday order whatever this order. */
    cookIds?: ReadonlySet<string>;
    /** Whether some mealtime is help yourself. */
    helpYourself?: boolean;
    /** Whether some mealtime has no cooks and isn't help yourself. */
    noCook?: boolean;
  } = $props();

  const highlight = readHighlight();
  const peopleLabelId = $props.id();
  const cooksLabelId = `${peopleLabelId}-cooks`;

  /** Each attendee with their place in holiday order, which sets their colour. */
  const indexed = $derived(attendees.map((attendee, index) => ({ attendee, index })));
  const cooks = $derived(indexed.filter(({ attendee }) => cookIds.has(attendee.id)));
  const showPeople = $derived(attendees.length >= 2);
  const showCooks = $derived(helpYourself || noCook || cooks.length > 0);

  /** The key of a target's button, to move focus to it. */
  function keyOf(target: HighlightTarget): string {
    return 'id' in target ? `${target.kind}:${target.id}` : target.kind;
  }

  /** The selected target, if it has a button here: Clear clears it. */
  const selected = $derived.by(() => {
    const target = highlight?.selected;
    if (!target) return undefined;
    if (target.kind === 'helpYourself') return helpYourself ? target : undefined;
    if (target.kind === 'noCook') return noCook ? target : undefined;
    const among = target.kind === 'person' ? (showPeople ? indexed : []) : cooks;
    return among.some(({ attendee }) => attendee.id === target.id) ? target : undefined;
  });

  /**
   * The status: what's shown now, the hover else the selection, worded for
   * its kind. Empty when nothing is shown.
   */
  const status = $derived.by(() => {
    const target = highlight?.hovered ?? selected;
    if (!target) return '';
    if (target.kind === 'helpYourself') return t('plan.highlight.helpYourselfStatus');
    if (target.kind === 'noCook') return t('plan.highlight.noCookStatus');
    const found = attendees.find((attendee) => attendee.id === target.id);
    if (!found) return '';
    const key = target.kind === 'person' ? 'plan.highlight.status' : 'plan.highlight.cookStatus';
    return t(key, { name: found.name });
  });

  /** Each button, by its target's key, to move focus to. */
  const buttons: Record<string, HTMLButtonElement> = $state({});

  /** Selects or deselects a target, ending its hover so the change shows. */
  function press(target: HighlightTarget) {
    if (!highlight) return;
    if (sameTarget(highlight.hovered, target)) highlight.unhover();
    highlight.toggle(target);
  }

  /** Clears the selection, moving focus to the cleared target's button before Clear goes. */
  function clearSelection() {
    if (!highlight || !selected) return;
    buttons[keyOf(selected)]?.focus();
    highlight.clearSelection();
  }

  /**
   * Previews a target while a mouse is over the button (touch and pen do
   * nothing). Removed while hovered, the button gets no pointerleave, so it
   * ends the hover itself.
   */
  function hovers(target: HighlightTarget): Attachment<HTMLElement> {
    return (node) => {
      let over = false;
      const enter = (event: PointerEvent) => {
        if (event.pointerType !== 'mouse') return;
        over = true;
        highlight?.hover(target);
      };
      const leave = (event: PointerEvent) => {
        if (event.pointerType !== 'mouse') return;
        over = false;
        highlight?.unhover();
      };
      node.addEventListener('pointerenter', enter);
      node.addEventListener('pointerleave', leave);
      return () => {
        node.removeEventListener('pointerenter', enter);
        node.removeEventListener('pointerleave', leave);
        if (over) highlight?.unhover();
      };
    };
  }

  const isPressed = (target: HighlightTarget) =>
    sameTarget(highlight?.selected ?? null, target) ? 'true' : 'false';
</script>

{#if highlight && (showPeople || showCooks)}
  <div class="picker">
    {#if showPeople}
      <div class="section">
        <span id={peopleLabelId} class="label">{t('plan.highlight.label')}</span>
        <div class="buttons" role="group" aria-labelledby={peopleLabelId}>
          {#each indexed as { attendee, index } (attendee.id)}
            {@const target = personTarget(attendee.id)}
            <button
              bind:this={buttons[keyOf(target)]}
              type="button"
              class="target"
              aria-label={attendee.name}
              title={attendee.name}
              aria-pressed={isPressed(target)}
              onclick={() => press(target)}
            >
              <PersonIcon {attendee} {index} decorative />
            </button>
          {/each}
        </div>
      </div>
    {/if}
    {#if showCooks}
      <div class="section">
        <span id={cooksLabelId} class="label">{t('plan.highlight.cookLabel')}</span>
        <div class="buttons" role="group" aria-labelledby={cooksLabelId}>
          {#if helpYourself}
            <button
              bind:this={buttons[keyOf(HELP_YOURSELF)]}
              type="button"
              class="target"
              aria-label={t('plan.highlight.helpYourself')}
              title={t('plan.highlight.helpYourself')}
              aria-pressed={isPressed(HELP_YOURSELF)}
              onclick={() => press(HELP_YOURSELF)}
              {@attach hovers(HELP_YOURSELF)}
            >
              <HelpYourselfIcon highlighted={sameTarget(highlight.shown, HELP_YOURSELF)} />
            </button>
          {/if}
          {#if noCook}
            <button
              bind:this={buttons[keyOf(NO_COOK)]}
              type="button"
              class="target"
              aria-label={t('plan.highlight.noCook')}
              title={t('plan.highlight.noCook')}
              aria-pressed={isPressed(NO_COOK)}
              onclick={() => press(NO_COOK)}
              {@attach hovers(NO_COOK)}
            >
              <NoCookIcon highlighted={sameTarget(highlight.shown, NO_COOK)} />
            </button>
          {/if}
          {#each cooks as { attendee, index } (attendee.id)}
            {@const target = cookTarget(attendee.id)}
            <button
              bind:this={buttons[keyOf(target)]}
              type="button"
              class="target"
              aria-label={attendee.name}
              title={attendee.name}
              aria-pressed={isPressed(target)}
              onclick={() => press(target)}
              {@attach hovers(target)}
            >
              <!-- The button previews the cook; the icon would preview the person. -->
              <PersonIcon {attendee} {index} {target} hoverable={false} decorative />
            </button>
          {/each}
        </div>
      </div>
    {/if}
    <!-- Always there, so screen readers hear the status change. -->
    <p class="status" aria-live="polite">
      {status}
    </p>
    {#if selected}
      <button type="button" class="clear" onclick={clearSelection}>
        {t('plan.highlight.clear')}
      </button>
    {/if}
  </div>
{/if}

<style>
  /*
   * Phone first: the groups, status and Clear wrap onto as many lines as they
   * need. Each group wraps whole, keeping its label with its buttons.
   */
  .picker {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--space-1) var(--space-3);
    color: var(--color-text);
    font-size: var(--font-size-sm);
  }

  .section {
    display: flex;
    align-items: center;
    gap: var(--space-2);
    min-inline-size: 0;
  }

  .label {
    flex: none;
    font-weight: var(--font-weight-bold);
  }

  .buttons {
    display: flex;
    flex-wrap: wrap;
    gap: var(--space-1);
    min-inline-size: 0;
  }

  /* No button chrome: the icon is the button. At least 44px to tap. */
  .target {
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

  .target:focus-visible,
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
