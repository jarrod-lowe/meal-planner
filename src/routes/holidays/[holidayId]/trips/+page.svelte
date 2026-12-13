<script lang="ts">
  import { goto } from '$app/navigation';
  import { page } from '$app/state';
  import TripList from '#lib/components/TripList.svelte';
  import { t } from '#lib/i18n/en.js';
  import { holiday } from '#lib/stores/holiday.svelte.js';

  /** The sheet has opened for `?new=` (with `?sections=`) or `?edit=`: drop them from the URL, so a reload doesn't reopen it. */
  function paramShown() {
    // eslint-disable-next-line svelte/no-navigation-without-resolve -- this page, less a parameter
    void goto(page.url.pathname, { replace: true, reset: false });
  }
</script>

<svelte:head>
  <title>{t('trips.title', { name: holiday.facts?.holiday.name ?? '' })}</title>
</svelte:head>

<!-- The layout renders this page only once the holiday and the catalogue are loaded. -->
<main>
  <TripList
    newAt={page.url.searchParams.get('new')}
    newSections={page.url.searchParams.get('sections')}
    edit={page.url.searchParams.get('edit')}
    onparamshown={paramShown}
  />
</main>

<style>
  main {
    max-inline-size: 40rem;
  }
</style>
