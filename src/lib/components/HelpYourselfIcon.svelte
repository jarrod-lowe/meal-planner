<!--
  @component
  The *Help yourself* icon (COOKS.md): a neutral circle the size of a
  `PersonIcon`, with a plate between a fork and a knife, so it sits in a row of
  person icons without reading as anyone's initials. It's decorative: the
  words "Help yourself" are always beside it or in its button's accessible
  name, so it's hidden from assistive technology.

  Set `highlighted` to ring it as `PersonIcon` rings a highlighted attendee, as
  in the planner's "Highlight cook" control (COOK_HIGHLIGHT.md).
-->
<script lang="ts">
  let { highlighted = false }: { highlighted?: boolean } = $props();
</script>

<span class={['help-yourself-icon', highlighted && 'highlighted']} aria-hidden="true">
  <svg
    viewBox="0 0 24 24"
    focusable="false"
    fill="none"
    stroke="currentColor"
    stroke-width="2"
    stroke-linecap="round"
    stroke-linejoin="round"
  >
    <circle cx="12" cy="12" r="5" />
    <path d="M3.5 4v5.5M2 4v4a1.5 1.5 0 0 0 3 0V4M3.5 9.5V20" />
    <path d="M20.5 20V4c-1.5 1-2.5 3-2.5 6v3h2.5" />
  </svg>
</span>

<style>
  .help-yourself-icon {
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
    .help-yourself-icon {
      transition: none;
    }
  }

  svg {
    inline-size: 75%;
    block-size: 75%;
  }
</style>
