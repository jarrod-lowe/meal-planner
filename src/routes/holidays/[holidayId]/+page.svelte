<script lang="ts">
  import { formatDateRange } from '#lib/format/dates.js';
  import { t } from '#lib/i18n/en.js';
  import GoingOffList from '#lib/components/GoingOffList.svelte';
  import Next48Hours from '#lib/components/Next48Hours.svelte';
  import ShortfallList from '#lib/components/ShortfallList.svelte';
  import UpcomingTrips from '#lib/components/UpcomingTrips.svelte';
  import WarningList from '#lib/components/WarningList.svelte';
  import { catalogue } from '#lib/stores/catalogue.svelte.js';
  import { holiday } from '#lib/stores/holiday.svelte.js';
  import { now } from '#lib/stores/now.svelte.js';
  import { planStore } from '#lib/stores/plan.svelte.js';

  // The layout renders this page only once the holiday's facts are loaded.
  const meta = $derived(holiday.facts?.holiday);
  const warnings = $derived(planStore.plan?.warnings ?? []);
  const shortfalls = $derived(planStore.plan?.shortfalls ?? []);
  const shoppingLists = $derived(planStore.plan?.shoppingLists ?? new Map());
</script>

<svelte:head>
  <title>{t('overview.title', { name: meta?.name ?? '' })}</title>
</svelte:head>

{#if meta}
  <main>
    <h1>{meta.name}</h1>
    <dl>
      <div>
        <dt>{t('overview.dates')}</dt>
        <dd>{formatDateRange(meta.startDate, meta.endDate)}</dd>
      </div>
      <div>
        <dt>{t('overview.timeZone')}</dt>
        <dd>{meta.timeZone}</dd>
      </div>
    </dl>
    <section aria-labelledby="overview-shortfalls">
      <h2 id="overview-shortfalls">{t('overview.shortfalls.heading')}</h2>
      <ShortfallList
        holidayId={meta.id}
        {shortfalls}
        meals={holiday.facts?.meals ?? []}
        recipes={catalogue.recipes}
        ingredients={catalogue.ingredients}
      />
    </section>
    <GoingOffList
      holidayId={meta.id}
      staleUses={planStore.plan?.staleUses ?? []}
      goesOff={planStore.plan?.goesOff ?? []}
      batches={planStore.plan?.batches ?? new Map()}
      trips={holiday.facts?.trips ?? []}
      meals={holiday.facts?.meals ?? []}
      recipes={catalogue.recipes}
      ingredients={catalogue.ingredients}
      now={now.current}
    />
    <section aria-labelledby="overview-warnings">
      <h2 id="overview-warnings">{t('overview.warnings.heading')}</h2>
      <WarningList
        holidayId={meta.id}
        {warnings}
        meals={holiday.facts?.meals ?? []}
        recipes={catalogue.recipes}
        ingredients={catalogue.ingredients}
        stockChanges={holiday.facts?.stockChanges ?? []}
        trips={holiday.facts?.trips ?? []}
        now={now.current}
      />
    </section>
    <section aria-labelledby="overview-trips">
      <h2 id="overview-trips">{t('overview.trips.heading')}</h2>
      <UpcomingTrips
        holidayId={meta.id}
        trips={holiday.facts?.trips ?? []}
        {shoppingLists}
        now={now.current}
      />
    </section>
    <section aria-labelledby="overview-next48">
      <h2 id="overview-next48">{t('overview.next48.heading')}</h2>
      <Next48Hours
        holidayId={meta.id}
        meals={holiday.facts?.meals ?? []}
        trips={holiday.facts?.trips ?? []}
        attendees={holiday.facts?.attendees ?? []}
        recipes={catalogue.recipes}
        {shortfalls}
        {shoppingLists}
        now={now.current}
      />
    </section>
  </main>
{/if}

<style>
  main {
    display: flex;
    flex-direction: column;
    gap: var(--space-4);
  }

  h1 {
    font-size: var(--font-size-2xl);
    line-height: var(--line-height-tight);
    margin: 0;
  }

  section {
    display: flex;
    flex-direction: column;
    gap: var(--space-3);
  }

  h2 {
    font-size: var(--font-size-lg);
    line-height: var(--line-height-tight);
    margin: 0;
  }

  dl {
    display: flex;
    flex-wrap: wrap;
    gap: var(--space-4) var(--space-8);
    margin: 0;
  }

  dt {
    font-weight: var(--font-weight-bold);
  }

  dd {
    margin: 0;
  }
</style>
