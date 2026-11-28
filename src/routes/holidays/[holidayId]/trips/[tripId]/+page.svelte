<script lang="ts">
  import { page } from '$app/state';
  import TripPage from '#lib/components/TripPage.svelte';
  import { t } from '#lib/i18n/en.js';
  import { holiday } from '#lib/stores/holiday.svelte.js';

  const tripId = $derived(page.params.tripId ?? '');
  const holidayName = $derived(holiday.facts?.holiday.name ?? '');
  const tripName = $derived(holiday.facts?.trips.find((trip) => trip.id === tripId)?.name);
</script>

<svelte:head>
  <title>
    {tripName
      ? t('trip.title', { trip: tripName, name: holidayName })
      : t('trip.notFoundTitle', { name: holidayName })}
  </title>
</svelte:head>

<!-- The layout renders this page only once the holiday and the catalogue are loaded. -->
<main>
  <TripPage {tripId} />
</main>

<style>
  main {
    max-inline-size: 40rem;
  }
</style>
