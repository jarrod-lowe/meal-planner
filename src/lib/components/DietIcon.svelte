<!--
  @component
  A small decorative icon for a dietary need: a leaf for vegetarian, a milk
  bottle for lactose intolerant. Drawn in `currentColor`, sized to the text.
  `struck` draws a diagonal line across it (the recipe doesn't suit the need).
  It is aria-hidden: give its meaning as text alongside it.
-->
<script lang="ts">
  import type { DietaryNeed } from '#lib/model/diet.js';

  let { need, struck = false }: { need: DietaryNeed; struck?: boolean } = $props();
</script>

<svg
  class="diet-icon"
  viewBox="0 0 24 24"
  aria-hidden="true"
  focusable="false"
  fill="none"
  stroke="currentColor"
  stroke-width="2"
  stroke-linecap="round"
  stroke-linejoin="round"
>
  {#if need === 'vegetarian'}
    <path d="M5 19C5 10 10 5 19 5c0 9-5 14-14 14Z" />
    <path d="M5 19 13 11" />
  {:else if need === 'lactose-intolerant'}
    <path d="M9.5 3h5v3.5L17 10v11H7V10l2.5-3.5Z" />
    <path d="M7 14h10" />
  {/if}
  {#if struck}
    <path class="strike-halo" d="M3.5 3.5 20.5 20.5" />
    <path class="strike" d="M3.5 3.5 20.5 20.5" />
  {/if}
</svg>

<style>
  .diet-icon {
    display: inline-block;
    inline-size: 1.25em;
    block-size: 1.25em;
    flex: none;
    vertical-align: -0.25em;
  }

  /* Separates the strike from the lines it crosses, on the list's surface. */
  .strike-halo {
    stroke: var(--color-surface-raised);
    stroke-width: 5;
  }

  .strike {
    stroke-width: 2.25;
  }
</style>
