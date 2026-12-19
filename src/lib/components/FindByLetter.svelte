<script lang="ts">
  import { t } from '#lib/i18n/en.js';

  let {
    letters,
    current,
    onPick
  }: {
    /** The letters on offer, sorted. */
    letters: readonly string[];
    /** The letter the list is filtered by, if any. */
    current: string | null;
    /** A letter was picked; `null` when it was the current one, to clear the filter. */
    onPick: (letter: string | null) => void;
  } = $props();

  const id = $props.id();

  let tab = $state<HTMLButtonElement>();
  let column = $state<HTMLDialogElement>();
  let open = $state(false);
  /** The letter with focus, or last with it: the one in the tab order. */
  let focused = $state<string | null>(null);

  /** The current letter if it's on offer, else the first. */
  const start = $derived(
    current !== null && letters.includes(current) ? current : (letters[0] ?? null)
  );
  const roving = $derived(focused !== null && letters.includes(focused) ? focused : start);

  /** Moves focus to the tab: for the page, when its chip clears the filter. */
  export function focusTab() {
    tab?.focus();
  }

  function show() {
    if (!column || column.open) return;
    focused = start;
    column.showModal();
    open = true;
    buttons()
      .find((button) => button.dataset.letter === start)
      ?.focus();
  }

  /** The dialog has closed, however it was closed: focus goes back to the tab. */
  function closed() {
    open = false;
    tab?.focus();
  }

  function pick(letter: string) {
    onPick(letter === current ? null : letter);
    column?.close();
  }

  // A tap on the dimmed page reaches the dialog itself; one inside reaches the letters.
  function onclick(event: MouseEvent) {
    if (event.target === event.currentTarget) column?.close();
  }

  function buttons() {
    return [...(column?.querySelectorAll<HTMLButtonElement>('.letters button') ?? [])];
  }

  /**
   * The letter the arrow key goes to from `from`, by where the letters are
   * laid out: the grid flows down columns and wraps to as many as it needs.
   * Up and down stay in the column; left and right go to the letter beside
   * it in the next column, or the nearest there when that column is shorter.
   */
  function target(all: HTMLButtonElement[], from: HTMLButtonElement, key: string) {
    const index = all.indexOf(from);
    const at = from.getBoundingClientRect();
    const sameColumn = (button: HTMLButtonElement | undefined) =>
      button && Math.abs(button.getBoundingClientRect().left - at.left) < 1 ? button : undefined;
    switch (key) {
      case 'ArrowUp':
        return sameColumn(all[index - 1]);
      case 'ArrowDown':
        return sameColumn(all[index + 1]);
      case 'Home':
        return all[0];
      case 'End':
        return all.at(-1);
      case 'ArrowLeft':
      case 'ArrowRight': {
        const step = key === 'ArrowRight' ? 1 : -1;
        const placed = all.map((button) => ({ button, rect: button.getBoundingClientRect() }));
        const lefts = [...new Set(placed.map(({ rect }) => rect.left))]
          .filter((left) => (left - at.left) * step >= 1)
          .sort((a, b) => (a - b) * step);
        const next = lefts[0];
        if (next === undefined) return undefined;
        let best: HTMLButtonElement | undefined;
        let distance = Infinity;
        for (const { button, rect } of placed) {
          if (rect.left !== next) continue;
          const away = Math.abs(rect.top - at.top);
          if (away < distance) [best, distance] = [button, away];
        }
        return best;
      }
    }
    return undefined;
  }

  function onkeydown(event: KeyboardEvent) {
    // The native Escape closes the dialog too; this does it everywhere alike.
    if (event.key === 'Escape') {
      event.preventDefault();
      column?.close();
      return;
    }
    const from = event.target;
    if (!(from instanceof HTMLButtonElement)) return;
    const all = buttons();
    if (!all.includes(from)) return;
    if (!['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key))
      return;
    // Also at an edge, so the key doesn't scroll the column instead.
    event.preventDefault();
    target(all, from, event.key)?.focus();
  }
</script>

<button
  bind:this={tab}
  type="button"
  class="tab"
  aria-label={t('findByLetter.tabName')}
  aria-haspopup="dialog"
  aria-expanded={open}
  aria-controls="{id}-column"
  onclick={show}
>
  <span>{t('findByLetter.tab')}</span>
</button>

<dialog
  bind:this={column}
  id="{id}-column"
  class="column"
  aria-label={t('findByLetter.dialog')}
  onclose={closed}
  {onclick}
  {onkeydown}
>
  <div class="letters" role="group" aria-label={t('findByLetter.letters')}>
    {#each letters as letter (letter)}
      <button
        type="button"
        data-letter={letter}
        aria-pressed={letter === current}
        tabindex={letter === roving ? 0 : -1}
        onfocus={() => (focused = letter)}
        onclick={() => pick(letter)}
      >
        {letter}
      </button>
    {/each}
  </div>
</dialog>

<style>
  /* Phones: the bottom navigation (a 3rem bar) is fixed below. */
  .tab,
  .column {
    --nav-clearance: var(--space-12);
    --column-top: var(--space-12);
  }

  /* Wider screens: the navigation is a sidebar, and nothing is below. */
  @media (min-width: 48rem) {
    .tab,
    .column {
      --nav-clearance: 0rem;
    }
  }

  .tab {
    position: fixed;
    inset-inline-end: 0;
    inset-block-end: calc(var(--nav-clearance) + 7.5rem);
    z-index: 4;
    display: flex;
    align-items: center;
    justify-content: center;
    inline-size: 2.75rem;
    block-size: 5.5rem;
    padding: 0;
    border: 0;
    border-start-start-radius: var(--radius-md);
    border-end-start-radius: var(--radius-md);
    background: var(--color-primary);
    /* It floats over the list, so a soft shadow lifts it off the lines below. */
    box-shadow: calc(-1 * var(--space-1)) var(--space-1) var(--space-3)
      color-mix(in srgb, var(--color-text) 35%, transparent);
    color: var(--color-primary-text);
    font: inherit;
    font-size: var(--font-size-sm);
    font-weight: var(--font-weight-bold);
    cursor: pointer;
  }

  .tab span {
    writing-mode: vertical-rl;
  }

  .column {
    /* Above the navigation, below the top offset: the letters' height. */
    --column-room: calc(100dvh - var(--column-top) - var(--nav-clearance) - var(--space-4));

    box-sizing: border-box;
    position: fixed;
    inset-inline: auto 0;
    inset-block: auto calc(var(--nav-clearance) + var(--space-4));
    margin: 0;
    padding: 0;
    max-inline-size: 100vw;
    max-block-size: var(--column-room);
    overflow: auto;
    border: 1px solid var(--color-border);
    border-inline-end: 0;
    border-start-start-radius: var(--radius-lg);
    border-end-start-radius: var(--radius-lg);
    background: var(--color-surface-raised);
    color: var(--color-text);
  }

  .column::backdrop {
    background: var(--color-text);
    opacity: 0.4;
  }

  @media (prefers-reduced-motion: no-preference) {
    .column[open] {
      transition: translate 150ms ease-out;

      @starting-style {
        translate: 100% 0;
      }
    }
  }

  /*
   * Down the columns, adding one when the letters don't fit the height:
   * auto-fit makes as many rows as fit the column's room and drops the empty
   * ones, so a short list is a short column.
   */
  .letters {
    box-sizing: border-box;
    display: grid;
    grid-auto-flow: column;
    grid-template-rows: repeat(auto-fit, 2.75rem);
    grid-auto-columns: 2.75rem;
    gap: var(--space-2);
    max-block-size: calc(var(--column-room) - 2px);
    padding: var(--space-3);
  }

  .letters button {
    min-inline-size: 2.75rem;
    min-block-size: 2.75rem;
    padding: 0;
    border: 1px solid var(--color-border);
    border-radius: var(--radius-md);
    background: var(--color-surface);
    color: var(--color-text);
    font: inherit;
    font-weight: var(--font-weight-bold);
    cursor: pointer;
  }

  .letters button[aria-pressed='true'] {
    border-color: var(--color-primary);
    background: var(--color-primary);
    color: var(--color-primary-text);
  }
</style>
