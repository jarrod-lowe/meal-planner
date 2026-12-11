<!--
  @component
  The planner's "Wide view" toggle (WIDER_PLAN.md): a native button, pressed
  (`aria-pressed`) and ringed while wide view is on. Pressing it flips the
  bindable `wide`. Its icon shows outward arrows while off and inward while on.

  Hidden below 48rem: the phone layout has no wide view.
-->
<script lang="ts">
  import { t } from '#lib/i18n/en.js';
  import WideViewIcon from './WideViewIcon.svelte';

  let { wide = $bindable(false) }: { /** Whether wide view is on. */ wide?: boolean } = $props();
</script>

<button
  type="button"
  class="wide-view-toggle"
  title={t('plan.wideView')}
  aria-pressed={wide ? 'true' : 'false'}
  onclick={() => (wide = !wide)}
>
  <WideViewIcon {wide} />
  <span>{t('plan.wideView')}</span>
</button>

<style>
  /* At least 44px to tap, styled as the planner's other secondary buttons. */
  .wide-view-toggle {
    display: inline-flex;
    flex: none;
    align-items: center;
    gap: var(--space-2);
    min-block-size: 2.75rem;
    min-inline-size: 2.75rem;
    padding: var(--space-1) var(--space-3);
    border: 1px solid var(--color-border);
    border-radius: var(--radius-md);
    background: var(--color-surface);
    color: var(--color-text);
    font: inherit;
    font-size: var(--font-size-sm);
    cursor: pointer;
    transition:
      border-color 120ms,
      box-shadow 120ms;
  }

  /*
   * Pressed: ringed in the text colour, as a highlighted person icon is, so
   * nothing moves. An inset ring, so the focus outline shows with it.
   */
  .wide-view-toggle[aria-pressed='true'] {
    border-color: var(--color-text);
    box-shadow: inset 0 0 0 1px var(--color-text);
  }

  .wide-view-toggle:focus-visible {
    outline: var(--focus-ring-width) solid var(--color-focus-ring);
    outline-offset: var(--focus-ring-offset);
  }

  @media (prefers-reduced-motion: reduce) {
    .wide-view-toggle {
      transition: none;
    }
  }

  @media (max-width: 47.99rem) {
    .wide-view-toggle {
      display: none;
    }
  }
</style>
