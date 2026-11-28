<script lang="ts">
  import { formatDateRange } from '#lib/format/dates.js';
  import { t } from '#lib/i18n/en.js';
  import ShortfallList from '#lib/components/ShortfallList.svelte';
  import WarningList from '#lib/components/WarningList.svelte';
  import { catalogue } from '#lib/stores/catalogue.svelte.js';
  import { holiday } from '#lib/stores/holiday.svelte.js';
  import { planStore } from '#lib/stores/plan.svelte.js';

  // The layout renders this page only once the holiday's facts are loaded.
  const meta = $derived(holiday.facts?.holiday);
  const warnings = $derived(planStore.plan?.warnings ?? []);
  const shortfalls = $derived(planStore.plan?.shortfalls ?? []);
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
        ingredients={catalogue.ingredients}
      />
    </section>
    <section aria-labelledby="overview-warnings">
      <h2 id="overview-warnings">{t('overview.warnings.heading')}</h2>
      <WarningList
        holidayId={meta.id}
        {warnings}
        meals={holiday.facts?.meals ?? []}
        recipes={catalogue.recipes}
        ingredients={catalogue.ingredients}
        stockChanges={holiday.facts?.stockChanges ?? []}
      />
    </section>
    <p class="muted">{t('overview.laterPlaceholder')}</p>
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

  p {
    margin: 0;
  }

  .muted {
    color: var(--color-text-muted);
  }
</style>
