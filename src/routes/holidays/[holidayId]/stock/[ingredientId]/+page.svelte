<script lang="ts">
  import { goto } from '$app/navigation';
  import { page } from '$app/state';
  import StockHistory from '#lib/components/StockHistory.svelte';
  import UnfinishedTripsBanner from '#lib/components/UnfinishedTripsBanner.svelte';
  import { t } from '#lib/i18n/en.js';
  import { catalogue } from '#lib/stores/catalogue.svelte.js';
  import { holiday } from '#lib/stores/holiday.svelte.js';
  import { planStore } from '#lib/stores/plan.svelte.js';

  const ingredientId = $derived(page.params.ingredientId ?? '');
  const name = $derived(catalogue.ingredients.find((item) => item.id === ingredientId)?.name);

  /** The sheet has opened the linked change: drop it from the URL, so a reload doesn't reopen it. */
  function changeShown() {
    // eslint-disable-next-line svelte/no-navigation-without-resolve -- this page, less a parameter
    void goto(page.url.pathname, { replace: true, reset: false });
  }
</script>

<svelte:head>
  <title>
    {name
      ? t('stock.history.title', { ingredient: name, name: holiday.facts?.holiday.name ?? '' })
      : t('stock.title', { name: holiday.facts?.holiday.name ?? '' })}
  </title>
</svelte:head>

<!-- The layout renders this page only once the holiday and the catalogue are loaded. -->
<main>
  <UnfinishedTripsBanner
    holidayId={holiday.facts?.holiday.id ?? ''}
    warnings={planStore.plan?.warnings ?? []}
    trips={holiday.facts?.trips ?? []}
  />
  {#key ingredientId}
    <StockHistory
      {ingredientId}
      change={page.url.searchParams.get('change')}
      onchangeshown={changeShown}
    />
  {/key}
</main>

<style>
  main {
    max-inline-size: 40rem;
  }
</style>
