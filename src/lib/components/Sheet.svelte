<script lang="ts">
  import { untrack, type Snippet } from 'svelte';

  let {
    open = $bindable(false),
    title,
    onclose,
    children
  }: {
    /** Whether the sheet is shown. Escape sets it back to `false`. */
    open?: boolean;
    /** Already translated; names the dialog. */
    title: string;
    /** The sheet has closed, however it was closed, and given focus back. */
    onclose?: () => void;
    children: Snippet;
  } = $props();

  const id = $props.id();

  /** Where focus was when the sheet opened, to give it back. */
  let opener: HTMLElement | null = null;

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
</script>

<!-- A bottom sheet on phones, a centred dialog on wider screens. -->
<dialog class="sheet" {@attach modal} aria-labelledby="{id}-title" onclose={closed} {onkeydown}>
  {#if open}
    <div class="content">
      <h2 id="{id}-title">{title}</h2>
      {@render children()}
    </div>
  {/if}
</dialog>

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
