<script lang="ts">
  import { goto } from '$app/navigation';
  import { page } from '$app/state';
  import StockNow from '#lib/components/StockNow.svelte';
  import UnfinishedTripsBanner from '#lib/components/UnfinishedTripsBanner.svelte';
  import { removeFromQuery } from '#lib/components/stock-change-draft.js';
  import { t } from '#lib/i18n/en.js';
  import { holiday } from '#lib/stores/holiday.svelte.js';
  import { planStore } from '#lib/stores/plan.svelte.js';

  /** `?remove=`'s removal, for the Remove sheet (unknown values are ignored). */
  const remove = $derived(removeFromQuery(page.url.searchParams));

  /** The sheet has opened the linked change or removal: drop it from the URL, so a reload doesn't reopen it. */
  function changeShown() {
    // eslint-disable-next-line svelte/no-navigation-without-resolve -- this page, less a parameter
    void goto(page.url.pathname, { replace: true, reset: false });
  }
</script>

<svelte:head>
  <title>{t('stock.title', { name: holiday.facts?.holiday.name ?? '' })}</title>
</svelte:head>

<!-- The layout renders this page only once the holiday and the catalogue are loaded. -->
<main>
  <UnfinishedTripsBanner
    holidayId={holiday.facts?.holiday.id ?? ''}
    warnings={planStore.plan?.warnings ?? []}
    trips={holiday.facts?.trips ?? []}
  />
  <StockNow change={page.url.searchParams.get('change')} {remove} onchangeshown={changeShown} />
</main>

<style>
  main {
    max-inline-size: 40rem;
  }
</style>
