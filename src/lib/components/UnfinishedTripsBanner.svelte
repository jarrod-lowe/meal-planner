<script lang="ts">
  import { resolve } from '$app/paths';
  import type { Schemas } from '#lib/api/client.js';
  import type { Warning } from '#lib/engine/index.js';
  import { t } from '#lib/i18n/en.js';

  let {
    holidayId,
    warnings,
    trips
  }: {
    holidayId: string;
    /** In the plan's order. */
    warnings: readonly Warning[];
    trips: readonly Schemas['ShoppingTrip'][];
  } = $props();

  const tripsById = $derived(new Map(trips.map((trip) => [trip.id, trip])));

  /** Each unfinished trip once, in the warnings' order. */
  const unfinished = $derived([
    ...new Set(
      warnings.flatMap((warning) => (warning.code === 'trip-not-finished' ? [warning.tripId] : []))
    )
  ]);

  /** The message around its `{trips}` placeholder, where the linked names go. */
  const parts = $derived(
    (unfinished.length === 1 ? t('stock.unfinished.one') : t('stock.unfinished.many')).split(
      '{trips}'
    )
  );

  /** What goes before the trip at `index`: nothing, a comma, or "and". */
  const separator = (index: number) =>
    index === 0
      ? ''
      : index === unfinished.length - 1
        ? t('stock.unfinished.lastSeparator')
        : t('stock.unfinished.separator');
</script>

{#if unfinished.length > 0}
  <aside aria-label={t('stock.unfinished.label')}>
    <span class="icon" aria-hidden="true">⚠</span>
    <p>
      {parts[0]}{#each unfinished as tripId, index (tripId)}{separator(index)}<a
          href={resolve('/holidays/[holidayId]/trips/[tripId]', { holidayId, tripId })}
        >
          {tripsById.get(tripId)?.name ?? t('stock.unfinished.unknownTrip')}
        </a>{/each}{parts.slice(1).join('')}
    </p>
  </aside>
{/if}

<style>
  aside {
    display: flex;
    align-items: baseline;
    gap: var(--space-2);
    padding: var(--space-3);
    margin-block-end: var(--space-4);
    border: 1px solid var(--color-warning);
    border-radius: var(--radius-md);
    background: var(--color-surface-raised);
    color: var(--color-text);
  }

  .icon {
    color: var(--color-warning);
    font-weight: var(--font-weight-bold);
  }

  p {
    margin: 0;
    overflow-wrap: anywhere;
  }

  a {
    color: var(--color-primary);
    /* Inline in the sentence; padding keeps the target near 44 px tall. */
    display: inline-block;
    padding-block: var(--space-2);
  }
</style>
