<script lang="ts">
  import { resolve } from '$app/paths';
  import type { Plan } from '#lib/engine/index.js';
  import { formatDay } from '#lib/format/dates.js';
  import { t } from '#lib/i18n/en.js';
  import { catalogue as appCatalogue, type CatalogueStore } from '#lib/stores/catalogue.svelte.js';
  import { holiday as appHoliday, type HolidayStore } from '#lib/stores/holiday.svelte.js';
  import { planStore } from '#lib/stores/plan.svelte.js';
  import { shoppingListGroups, tripSectionsText } from './shopping-list.js';

  let {
    tripId,
    store = appHoliday,
    catalogue = appCatalogue,
    plan = planStore
  }: {
    tripId: string;
    store?: HolidayStore;
    catalogue?: CatalogueStore;
    plan?: { readonly plan: Plan | null };
  } = $props();

  const uid = $props.id();

  const holidayId = $derived(store.facts?.holiday.id ?? '');
  const trip = $derived(store.facts?.trips.find((item) => item.id === tripId));
  const groups = $derived(
    shoppingListGroups(plan.plan?.shoppingLists.get(tripId) ?? [], catalogue.ingredients)
  );
  const tripsHref = $derived(resolve('/holidays/[holidayId]/trips', { holidayId }));
</script>

<div class="trip">
  <a class="back" href={tripsHref}>{t('trip.back')}</a>

  {#if !trip}
    <h1>{t('trip.notFoundHeading')}</h1>
    <p role="alert" class="error">{t('trip.notFound')}</p>
  {:else}
    <header>
      <div class="title">
        <h1>{trip.name}</h1>
        <a class="edit" href="{tripsHref}?edit={encodeURIComponent(trip.id)}">{t('trip.edit')}</a>
      </div>
      <dl>
        <div>
          <dt>{t('trip.when')}</dt>
          <dd>
            {t('trip.at', { day: formatDay(trip.at.slice(0, 10)), time: trip.at.slice(11, 16) })}
          </dd>
        </div>
        <div>
          <dt>{t('trip.sections')}</dt>
          <dd>{tripSectionsText(trip.sections)}</dd>
        </div>
      </dl>
    </header>

    <h2 class="visually-hidden">{t('trip.listHeading')}</h2>
    {#if groups.length === 0}
      <p class="muted">{t('trip.empty')}</p>
    {:else}
      {#each groups as group (group.section)}
        <section aria-labelledby="{uid}-{group.section}">
          <h3 id="{uid}-{group.section}">{t(`shopSections.${group.section}`)}</h3>
          <ul>
            {#each group.lines as row (row.ingredient.id)}
              <li>
                <span class="name">{row.ingredient.name}</span>
                <span class="quantity">{row.quantity}</span>
              </li>
            {/each}
          </ul>
        </section>
      {/each}
    {/if}
  {/if}
</div>

<style>
  .trip {
    display: flex;
    flex-direction: column;
    gap: var(--space-4);
  }

  a {
    color: var(--color-primary);
    min-block-size: 2.75rem;
    display: inline-flex;
    align-items: center;
  }

  .back {
    align-self: flex-start;
  }

  header {
    display: flex;
    flex-direction: column;
    gap: var(--space-2);
  }

  .title {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-3);
  }

  h1 {
    font-size: var(--font-size-2xl);
    line-height: var(--line-height-tight);
    margin: 0;
    overflow-wrap: anywhere;
  }

  .edit {
    padding-inline: var(--space-4);
    border: 1px solid var(--color-border);
    border-radius: var(--radius-md);
    background: var(--color-surface);
  }

  dl {
    display: flex;
    flex-direction: column;
    gap: var(--space-1);
    margin: 0;
  }

  dl div {
    display: flex;
    gap: var(--space-2);
  }

  dt {
    color: var(--color-text-muted);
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

  .error {
    color: var(--color-danger);
  }

  section {
    display: flex;
    flex-direction: column;
    gap: var(--space-2);
  }

  h3 {
    font-size: var(--font-size-lg);
    margin: 0;
  }

  ul {
    list-style: none;
    margin: 0;
    padding: 0;
    border-block-start: 1px solid var(--color-border);
  }

  li {
    display: flex;
    justify-content: space-between;
    align-items: baseline;
    gap: var(--space-3);
    min-block-size: 2.75rem;
    box-sizing: border-box;
    padding: var(--space-3) var(--space-2);
    border-block-end: 1px solid var(--color-border);
  }

  .name {
    font-weight: var(--font-weight-bold);
    overflow-wrap: anywhere;
  }

  .quantity {
    white-space: nowrap;
  }

  .visually-hidden {
    position: absolute;
    inline-size: 1px;
    block-size: 1px;
    overflow: hidden;
    clip-path: inset(50%);
    white-space: nowrap;
  }
</style>
