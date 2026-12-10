<script lang="ts">
  import { untrack, type Snippet } from 'svelte';
  import UnsavedGuard from './UnsavedGuard.svelte';
  import { collectGuards } from './unsaved-guards.js';

  let {
    open = $bindable(false),
    title,
    unsaved = false,
    unsavedMessage = '',
    onclose,
    children
  }: {
    /** Whether the sheet is shown. Escape sets it back to `false`. */
    open?: boolean;
    /** Already translated; names the dialog. */
    title: string;
    /**
     * Whether closing now would lose the sheet's own edits. Leaving the page,
     * or Android's Back, then asks first; Escape and the owner closing it
     * don't. Back also asks while a guarded form inside is unsaved.
     */
    unsaved?: boolean;
    /** What would be lost, already translated: for the question `unsaved` asks. */
    unsavedMessage?: string;
    /** The sheet has closed, however it was closed, and given focus back. */
    onclose?: () => void;
    children: Snippet;
  } = $props();

  const id = $props.id();

  /** Where focus was when the sheet opened, to give it back. */
  let opener: HTMLElement | null = null;
  /** The leave guard, rendered while open with unsaved edits. */
  let guard = $state<{ confirmLeave(then: () => void): void }>();
  /** The leave guards rendered inside the sheet (an ingredient form's), and its own. */
  const guards = collectGuards();
  /** An Escape keydown is under way: the `cancel` after it isn't Back. */
  let escaping = false;

  /**
   * Opens the native modal dialog, which keeps focus inside it and makes the
   * page behind inert, and closes it when `open` goes.
   */
  function modal(dialog: HTMLDialogElement) {
    const show = open;
    untrack(() => {
      if (show && !dialog.open) {
        opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
        dialog.showModal();
      } else if (!show && dialog.open) dialog.close();
    });
  }

  /**
   * Gives focus back to the opener, unless it has already moved on outside
   * the sheet: `close` comes a task after the dialog shuts, and a quick Tab
   * mustn't be pulled back.
   */
  function closed(event: Event) {
    open = false;
    const dialog = event.currentTarget as HTMLDialogElement;
    const active = document.activeElement;
    const movedOn =
      active instanceof HTMLElement &&
      active !== document.body &&
      active !== opener &&
      !dialog.contains(active);
    if (!movedOn && opener?.isConnected) opener.focus();
    opener = null;
    onclose?.();
  }

  // Escape closes the sheet. One that something inside has used (a picker
  // closing its list) is left to it.
  function onkeydown(event: KeyboardEvent) {
    if (event.key !== 'Escape' || event.defaultPrevented) return;
    event.preventDefault();
    open = false;
  }

  /**
   * Notes an Escape on its way, wherever focus is, until the browser's
   * `cancel` that may follow it (some browsers send one even when it's used).
   */
  function noteEscape(event: KeyboardEvent) {
    if (event.key !== 'Escape') return;
    escaping = true;
    setTimeout(() => (escaping = false));
  }

  /**
   * The browser asks to close the dialog. After an Escape, `onkeydown` has
   * already dealt with it. Without one it's Android's Back gesture (Chrome's
   * close watcher): while the sheet, or a form inside it, is unsaved, that
   * asks first, once. The sheet's own question comes first, since closing
   * loses its edits and the form's; else the form's.
   */
  function oncancel(event: Event) {
    if (escaping) return event.preventDefault();
    const asking = unsaved && guard ? guard : [...guards].find((inside) => inside.unsaved);
    if (asking && event.cancelable) {
      event.preventDefault();
      asking.confirmLeave(() => (open = false));
      return;
    }
    open = false;
  }
</script>

<svelte:window onkeydowncapture={noteEscape} />

<!-- A bottom sheet on phones, a centred dialog on wider screens. -->
<dialog
  class="sheet"
  {@attach modal}
  aria-labelledby="{id}-title"
  onclose={closed}
  {oncancel}
  {onkeydown}
>
  {#if open}
    <div class="content">
      <h2 id="{id}-title">{title}</h2>
      {@render children()}
    </div>
  {/if}
</dialog>

<!-- Outside the sheet, so an Escape in its question doesn't reach the sheet. -->
{#if open && unsaved}
  <UnsavedGuard bind:this={guard} {unsaved} message={unsavedMessage} />
{/if}

<style>
  .sheet {
    box-sizing: border-box;
    inline-size: min(32rem, calc(100vw - 2 * var(--space-4)));
    max-inline-size: none;
    max-block-size: calc(100dvh - 2 * var(--space-4));
    padding: var(--space-6);
    border: 1px solid var(--color-border);
    border-radius: var(--radius-lg);
    background: var(--color-surface-raised);
    color: var(--color-text);
  }

  .sheet::backdrop {
    background: var(--color-text);
    opacity: 0.4;
  }

  /* A bottom sheet on phones. */
  @media (max-width: 47.99rem) {
    .sheet {
      inline-size: 100%;
      max-block-size: 90dvh;
      margin: auto 0 0;
      padding: var(--space-4);
      border-end-start-radius: 0;
      border-end-end-radius: 0;
      border-block-end: none;
    }
  }

  .content {
    display: flex;
    flex-direction: column;
    gap: var(--space-4);
  }

  h2 {
    font-size: var(--font-size-lg);
    line-height: var(--line-height-tight);
    margin: 0;
  }
</style>
