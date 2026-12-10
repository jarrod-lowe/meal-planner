<script lang="ts">
  import { tick } from 'svelte';
  import { t } from '#lib/i18n/en.js';
  import { canShare, shareOrCopy, type NavigatorLike } from './share-list.js';

  /** How long the ✓ shows after sharing or copying (COPY_SHOPPING_LIST.md, Feedback). */
  const TICK_MS = 2000;

  let {
    text,
    trip,
    variant = 'text',
    nav = globalThis.navigator,
    announce
  }: {
    /** Builds the list's text; called only when the button is pressed. */
    text: () => string;
    /** The trip, for the icon variant's name and its "List copied" message. */
    trip: string;
    /** A labelled button, or an icon-only one for a trip's row. */
    variant?: 'text' | 'icon';
    /** The browser's `navigator`; tests pass a fake. */
    nav?: NavigatorLike;
    /**
     * Announces a message through the page's live region. Without it, the
     * button announces through its own visually hidden one.
     */
    announce?: (message: string) => void;
  } = $props();

  const sharing = $derived(canShare(nav));
  const label = $derived(t(sharing ? 'shopping.shareList' : 'shopping.copyList'));
  const name = $derived(
    variant === 'icon'
      ? t(sharing ? 'shopping.shareListLabel' : 'shopping.copyListLabel', { trip })
      : undefined
  );

  let busy = false;
  let ticked = $state(false);
  let failed = $state(false);
  let message = $state('');
  let timer: ReturnType<typeof setTimeout> | undefined;
  let destroyed = false;

  $effect(() => () => {
    destroyed = true;
    clearTimeout(timer);
  });

  async function say(next: string) {
    if (announce) {
      announce(next);
      return;
    }
    // Clear first, so the same message is announced again.
    message = '';
    await tick();
    message = next;
  }

  async function press() {
    if (busy) return;
    busy = true;
    try {
      const result = await shareOrCopy(text(), nav);
      if (destroyed) return;
      failed = result === 'failed';
      if (result === 'shared' || result === 'copied') {
        ticked = true;
        clearTimeout(timer);
        timer = setTimeout(() => (ticked = false), TICK_MS);
      }
      if (result === 'copied') {
        await say(
          variant === 'icon' ? t('shopping.listCopiedTrip', { trip }) : t('shopping.listCopied')
        );
      } else if (result === 'failed') {
        await say(t('shopping.copyFailed'));
      }
    } finally {
      busy = false;
    }
  }
</script>

<!-- The share or copy icon, or a ✓ in its place after success. -->
{#snippet icon()}
  {#if ticked}
    <span class="tick" aria-hidden="true">{t('shopping.tick')}</span>
  {:else if sharing}
    <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false" data-icon="share">
      <path d="M12 3v12M7 8l5-5 5 5" />
      <path d="M5 12v7a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-7" />
    </svg>
  {:else}
    <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false" data-icon="copy">
      <rect x="9" y="9" width="11" height="11" rx="2" />
      <path d="M5 15H4a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1h10a1 1 0 0 1 1 1v1" />
    </svg>
  {/if}
{/snippet}

<span class="share">
  <button type="button" class={variant} aria-label={name} onclick={press}>
    {@render icon()}
    {#if variant === 'text'}{label}{/if}
  </button>
  {#if failed}
    <span class="error">{t('shopping.copyFailed')}</span>
  {/if}
  {#if !announce}
    <span class="visually-hidden" aria-live="polite">{message}</span>
  {/if}
</span>

<style>
  .share {
    display: inline-flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--space-2);
  }

  /* Matches the trips list's Edit button. */
  button {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: var(--space-1);
    font: inherit;
    cursor: pointer;
    min-block-size: 2.75rem;
    min-inline-size: 2.75rem;
    padding: var(--space-2) var(--space-4);
    border: 1px solid var(--color-border);
    border-radius: var(--radius-md);
    background: var(--color-surface);
    color: var(--color-text);
  }

  button.icon {
    padding: var(--space-2);
  }

  svg {
    flex-shrink: 0;
    inline-size: 1.25rem;
    block-size: 1.25rem;
    fill: none;
    stroke: currentColor;
    stroke-width: 2;
    stroke-linecap: round;
    stroke-linejoin: round;
  }

  /* Takes the icon's width, so the label doesn't shift. */
  .tick {
    flex-shrink: 0;
    inline-size: 1.25rem;
    text-align: center;
    color: var(--color-success);
    font-weight: var(--font-weight-bold);
  }

  .error {
    color: var(--color-danger);
    font-size: var(--font-size-sm);
  }

  .visually-hidden {
    position: absolute;
    inline-size: 1px;
    block-size: 1px;
    overflow: hidden;
    clip-path: inset(50%);
    white-space: nowrap;
  }
</style>
