<script lang="ts">
  import { t } from '#lib/i18n/en.js';
  import { holiday } from '#lib/stores/holiday.svelte.js';
</script>

<svelte:head>
  <title>{t('trips.title', { name: holiday.facts?.holiday.name ?? '' })}</title>
</svelte:head>

<main>
  <h1>{t('trips.heading')}</h1>
</main>
