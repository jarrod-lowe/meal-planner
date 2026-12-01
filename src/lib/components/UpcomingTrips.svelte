<script lang="ts">
  import { resolve } from '$app/paths';
  import type { Schemas } from '#lib/api/client.js';
  import type { LocalDateTime, ShoppingListLine } from '#lib/engine/index.js';
  import { formatDay } from '#lib/format/dates.js';
  import { t } from '#lib/i18n/en.js';
  import { listSizeText } from '#lib/plan/shopping-list.js';
  import { upcomingTrips } from '#lib/plan/upcoming-trips.js';

  let {
    holidayId,
    trips,
    shoppingLists,
    now
  }: {
    holidayId: string;
    trips: readonly Schemas['ShoppingTrip'][];
    /** The plan's lists, by trip ID. */
    shoppingLists: ReadonlyMap<string, readonly ShoppingListLine[]>;
    /** Holiday-local now; with none, nothing is upcoming. */
    now: LocalDateTime | null;
  } = $props();

  const upcoming = $derived(now === null ? [] : upcomingTrips(trips, now));

  const atText = (at: LocalDateTime) =>
    t('trip.at', { day: formatDay(at.slice(0, 10)), time: at.slice(11, 16) });
</script>

{#if upcoming.length === 0}
  <p class="none">{t('overview.trips.none')}</p>
{:else}
  <ul>
    {#each upcoming as trip (trip.id)}
      <li>
        <a
          class="name"
          href={resolve('/holidays/[holidayId]/trips/[tripId]', { holidayId, tripId: trip.id })}
        >
          {trip.name}
        </a>
        <span class="at">{atText(trip.at)}</span>
        <span class="size">{listSizeText(shoppingLists.get(trip.id)?.length ?? 0)}</span>
      </li>
    {/each}
  </ul>
{/if}
<a class="all" href={resolve('/holidays/[holidayId]/trips', { holidayId })}>
  {t('overview.trips.all')}
</a>

<style>
  p {
    margin: 0;
  }

  .none {
    color: var(--color-text-muted);
  }

  ul {
    display: flex;
    flex-direction: column;
    margin: 0;
    padding: 0;
    list-style: none;
    border-block-start: 1px solid var(--color-border);
  }

  li {
    display: grid;
    grid-template-columns: 1fr auto;
    align-items: baseline;
    gap: 0 var(--space-3);
    padding: var(--space-2) 0;
    border-block-end: 1px solid var(--color-border);
  }

  .name {
    font-weight: var(--font-weight-bold);
    overflow-wrap: anywhere;
  }

  .at {
    grid-row: 2;
    font-size: var(--font-size-sm);
    color: var(--color-text-muted);
  }

  .size {
    grid-row: 1 / span 2;
    grid-column: 2;
    white-space: nowrap;
  }

  a {
    color: var(--color-primary);
    min-block-size: 2.75rem;
    display: inline-flex;
    align-items: center;
  }

  .all {
    align-self: flex-start;
  }
</style>
