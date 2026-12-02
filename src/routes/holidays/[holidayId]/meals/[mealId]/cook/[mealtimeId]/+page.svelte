<script lang="ts">
  import { onMount } from 'svelte';
  import { page } from '$app/state';
  import CookingView from '#lib/components/CookingView.svelte';
  import { catalogue } from '#lib/stores/catalogue.svelte.js';
  import { holiday } from '#lib/stores/holiday.svelte.js';
  import { planStore } from '#lib/stores/plan.svelte.js';
  import { keepAwake } from '#lib/wake-lock.js';

  const holidayId = $derived(page.params.holidayId ?? '');
  const mealId = $derived(page.params.mealId ?? '');
  const mealtimeId = $derived(page.params.mealtimeId ?? '');
  const facts = $derived(holiday.facts);

  // The cook's phone stays awake while the page is open; released on leaving.
  onMount(() => keepAwake());
</script>

<!-- The layout renders this page only once the holiday and the catalogue are loaded. -->
<main>
  <CookingView
    {holidayId}
    holidayName={facts?.holiday.name ?? ''}
    {mealId}
    {mealtimeId}
    meal={facts?.meals.find((meal) => meal.id === mealId)}
    recipes={catalogue.recipes}
    ingredients={catalogue.ingredients}
    attendees={facts?.attendees ?? []}
    plan={planStore.plan}
  />
</main>

<style>
  main {
    max-inline-size: 40rem;
  }
</style>
