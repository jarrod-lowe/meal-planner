<script lang="ts">
  import type { Snippet } from 'svelte';
  import { page } from '$app/state';
  import HolidayFrame from '#lib/components/HolidayFrame.svelte';
  import { sectionForRoute } from '#lib/components/holiday-sections.js';

  let { children }: { children: Snippet } = $props();

  const holidayId = $derived(page.params.holidayId ?? '');
  const current = $derived(sectionForRoute(page.route.id));
</script>

<HolidayFrame {holidayId} {current} wide={current === 'plan'}>
  {@render children()}
</HolidayFrame>
