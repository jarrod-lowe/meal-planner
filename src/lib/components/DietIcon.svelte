<!--
  @component
  A small decorative icon for a dietary need: a leaf for vegetarian, a milk
  bottle for lactose intolerant. Drawn in `currentColor`, sized to the text.
  `struck` draws a diagonal line across it (the recipe doesn't suit the need);
  `adaptable` draws a small `*` tucked into the icon's empty top-right corner
  (beside the bottle's neck, just off the leaf's tip). It is aria-hidden: give
  its meaning as text alongside it.

  The strike is haloed in `--diet-icon-halo` (default `--color-surface-raised`):
  set it to the surface the icon sits on.
-->
<script lang="ts">
  import type { DietaryNeed } from '#lib/model/diet.js';

  let {
    need,
    struck = false,
    adaptable = false
  }: { need: DietaryNeed; struck?: boolean; adaptable?: boolean } = $props();

  /** Where each icon's `*` sits: the centre of its empty top-right space. */
  const markAt: Record<DietaryNeed, { x: number; y: number }> = {
    vegetarian: { x: 22.5, y: 1.5 },
    'lactose-intolerant': { x: 19.75, y: 3.5 }
  };
  const MARK_RADIUS = 2.2;

  /** A six-armed asterisk: one upright stroke and two at ±60°. */
  const mark = $derived.by(() => {
    const { x, y } = markAt[need];
    const r = MARK_RADIUS;
    const dx = r * Math.cos(Math.PI / 6);
    const dy = r / 2;
    const n = (value: number) => Number(value.toFixed(2));
    return [
      `M${n(x)} ${n(y - r)}V${n(y + r)}`,
      `M${n(x - dx)} ${n(y - dy)}L${n(x + dx)} ${n(y + dy)}`,
      `M${n(x - dx)} ${n(y + dy)}L${n(x + dx)} ${n(y - dy)}`
    ].join('');
  });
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
  {#if adaptable}
    <path class="adaptable-mark" aria-hidden="true" d={mark} />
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
    /* The leaf's `*` reaches a touch past the box, clear of its tip. */
    overflow: visible;
  }

  /* Separates the strike from the lines it crosses, on the surface behind. */
  .strike-halo {
    stroke: var(--diet-icon-halo, var(--color-surface-raised));
    stroke-width: 5;
  }

  .strike {
    stroke-width: 2.25;
  }
</style>
