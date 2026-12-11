<script lang="ts">
  import type { Snippet } from 'svelte';
  import { page } from '$app/state';
  import HolidayFrame from '#lib/components/HolidayFrame.svelte';
  import { sectionForRoute } from '#lib/components/holiday-sections.js';
  import { wideView } from '#lib/stores/wide-view.svelte.js';

  let { children }: { children: Snippet } = $props();

  const holidayId = $derived(page.params.holidayId ?? '');
  const current = $derived(sectionForRoute(page.route.id));
  // The plan's grid is the one width-hungry page: roomy, or fitted to its
  // meals in wide view (WIDER_PLAN.md).
  const measure = $derived(current === 'plan' ? (wideView.wide ? 'fit' : 'roomy') : 'normal');
</script>

<HolidayFrame {holidayId} {current} {measure}>
  {@render children()}
</HolidayFrame>
