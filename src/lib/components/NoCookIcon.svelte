<!--
  @component
  The *No cook* icon (UNASSIGNED_HIGHLIGHT.md): a neutral circle the size of a
  `PersonIcon`, with an outlined circle and a diagonal slash, so it sits in the
  planner's "Highlight cook" row without reading as anyone's initials. It's
  decorative: the words "No cook" are in its button's accessible name, so it's
  hidden from assistive technology.

  Set `highlighted` to ring it as `PersonIcon` rings a highlighted attendee.
-->
<script lang="ts">
  let { highlighted = false }: { highlighted?: boolean } = $props();
</script>

<span class={['no-cook-icon', highlighted && 'highlighted']} aria-hidden="true">
  <svg
    viewBox="0 0 24 24"
    focusable="false"
    fill="none"
    stroke="currentColor"
    stroke-width="2"
    stroke-linecap="round"
    stroke-linejoin="round"
  >
    <circle cx="12" cy="12" r="8" />
    <path d="M6.35 17.65 17.65 6.35" />
  </svg>
</span>

<style>
  .no-cook-icon {
    display: inline-flex;
    flex: none;
    align-items: center;
    justify-content: center;
    box-sizing: border-box;
    inline-size: var(--space-6);
    block-size: var(--space-6);
    border: 1px solid var(--color-border);
    border-radius: 50%;
    background: var(--color-surface-raised);
    color: var(--color-text);
    outline: 2px solid transparent;
    outline-offset: 1px;
    transition: outline-color 120ms;
  }

  /* Highlighted: an outline, as on a person icon, so nothing moves. */
  .highlighted {
    outline-color: var(--color-text);
  }

  @media (prefers-reduced-motion: reduce) {
    .no-cook-icon {
      transition: none;
    }
  }

  svg {
    inline-size: 75%;
    block-size: 75%;
  }
</style>
