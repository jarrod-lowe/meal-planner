<!--
  @component
  The planner's wide view icon (WIDER_PLAN.md): two arrows on a line, pointing
  outward (expand) while the view is normal and inward (collapse) while it's
  wide. It's decorative: the words "Wide view" are always beside it, so it's
  hidden from assistive technology. Drawn in `currentColor`.
-->
<script lang="ts">
  let { wide = false }: { /** Whether wide view is on: arrows point inward. */ wide?: boolean } =
    $props();
</script>

<span class={['wide-view-icon', wide ? 'collapse' : 'expand']} aria-hidden="true">
  <svg
    viewBox="0 0 24 24"
    focusable="false"
    fill="none"
    stroke="currentColor"
    stroke-width="2"
    stroke-linecap="round"
    stroke-linejoin="round"
  >
    {#if wide}
      <!-- Inward: →| |← -->
      <path d="M2 12h7M6 8.5 9.5 12 6 15.5M22 12h-7M18 8.5 14.5 12l3.5 3.5M12 5v14" />
    {:else}
      <!-- Outward: ←|→ -->
      <path d="M3 12h18M6.5 8.5 3 12l3.5 3.5M17.5 8.5 21 12l-3.5 3.5M12 5v14" />
    {/if}
  </svg>
</span>

<style>
  .wide-view-icon {
    display: inline-flex;
    flex: none;
    align-items: center;
    justify-content: center;
    inline-size: var(--space-6);
    block-size: var(--space-6);
  }

  svg {
    inline-size: 100%;
    block-size: 100%;
  }
</style>
