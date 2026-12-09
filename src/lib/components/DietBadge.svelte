<!--
  @component
  The diet note badge (DIET_NOTE_BADGES.md): a 13px circle that overhangs the
  top-right corner of a `PersonIcon` or `PersonIconOverflow`, which must be
  positioned. Adaptable is an outlined circle holding a six-armed `*`, as in
  `DietIcon`; doesn't suit is a solid circle holding a bar, like a no-entry
  sign. Filled against outlined tells them apart: no warning colour, as diet
  notes are notes, not warnings (DESIGN §2.3, §7.4).

  It is aria-hidden: the icon it sits on names the notes. It sits above the
  icon's highlight ring.
-->
<script lang="ts">
  import type { DietNote } from '#lib/model/diet.js';

  let { suitability }: { suitability: DietNote['suitability'] } = $props();

  const CENTRE = 6.5;
  const MARK_RADIUS = 3.25;

  /** A six-armed asterisk: one upright stroke and two at ±60°. */
  const mark = (() => {
    const c = CENTRE;
    const r = MARK_RADIUS;
    const dx = r * Math.cos(Math.PI / 6);
    const dy = r / 2;
    const n = (value: number) => Number(value.toFixed(2));
    return [
      `M${n(c)} ${n(c - r)}V${n(c + r)}`,
      `M${n(c - dx)} ${n(c - dy)}L${n(c + dx)} ${n(c + dy)}`,
      `M${n(c - dx)} ${n(c + dy)}L${n(c + dx)} ${n(c - dy)}`
    ].join('');
  })();
</script>

<svg
  class={['diet-badge', suitability]}
  data-suitability={suitability}
  viewBox="0 0 13 13"
  aria-hidden="true"
  focusable="false"
>
  {#if suitability === 'unsuitable'}
    <circle class="disc" cx={CENTRE} cy={CENTRE} r="6.5" />
    <rect class="bar" x="3" y="5.5" width="7" height="2" rx="0.5" />
  {:else}
    <circle class="ring" cx={CENTRE} cy={CENTRE} r="6" />
    <path class="mark" d={mark} />
  {/if}
</svg>

<style>
  /* Overhangs the corner without moving anything; above the outline ring. */
  .diet-badge {
    position: absolute;
    z-index: 1;
    inset-block-start: -4px;
    inset-inline-end: -4px;
    inline-size: 13px;
    block-size: 13px;
  }

  .ring {
    fill: var(--color-surface-raised);
    stroke: var(--color-text);
    stroke-width: 1;
  }

  .mark {
    fill: none;
    stroke: var(--color-text);
    stroke-width: 1.25;
    stroke-linecap: round;
  }

  .disc {
    fill: var(--color-text);
  }

  .bar {
    fill: var(--color-surface-raised);
  }
</style>
