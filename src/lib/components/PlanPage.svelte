<!--
  @component
  The plan page's content: the "Plan" heading with the Wide view toggle at its
  right (WIDER_PLAN.md), then the planner grid. Wide view is shared state, so
  the holiday layout can widen its frame to match.
-->
<script lang="ts">
  import type { Schemas } from '#lib/api/client.js';
  import type { Shortfall } from '#lib/engine/index.js';
  import { t } from '#lib/i18n/en.js';
  import { wideView, type WideViewStore } from '#lib/stores/wide-view.svelte.js';
  import PlannerGrid from './PlannerGrid.svelte';
  import WideViewToggle from './WideViewToggle.svelte';

  let {
    holidayId,
    facts,
    recipes,
    shortfalls = [],
    view = wideView
  }: {
    holidayId: string;
    facts: Schemas['HolidayFacts'];
    recipes: readonly Schemas['Recipe'][];
    shortfalls?: readonly Shortfall[];
    /** Wide view's state; tests pass their own. */
    view?: WideViewStore;
  } = $props();
</script>

<main>
  <div class="heading">
    <h1>{t('plan.heading')}</h1>
    <WideViewToggle bind:wide={view.wide} />
  </div>
  <PlannerGrid {holidayId} {facts} {recipes} {shortfalls} wide={view.wide} />
</main>

<style>
  main {
    display: flex;
    flex-direction: column;
    gap: var(--space-4);
  }

  .heading {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-2) var(--space-4);
  }

  h1 {
    font-size: var(--font-size-lg);
    line-height: var(--line-height-tight);
    margin: 0;
  }
</style>
