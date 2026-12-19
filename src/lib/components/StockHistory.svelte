<script lang="ts">
  import { untrack } from 'svelte';
  import { resolve } from '$app/paths';
  import { isManual } from '#lib/engine/events.js';
  import { stockAt, type LocalDateTime, type Plan, type StockEntry } from '#lib/engine/index.js';
  import { formatDay } from '#lib/format/dates.js';
  import { formatQuantity } from '#lib/format/quantity.js';
  import { t } from '#lib/i18n/en.js';
  import { catalogue as appCatalogue, type CatalogueStore } from '#lib/stores/catalogue.svelte.js';
  import { holiday as appHoliday, type HolidayStore } from '#lib/stores/holiday.svelte.js';
  import { now as appNow } from '#lib/stores/now.svelte.js';
  import { planStore } from '#lib/stores/plan.svelte.js';
  import { mealLabel } from '#lib/plan/meal-label.js';
  import type { SheetRequest } from './stock-change-draft.js';
  import NoteText from './NoteText.svelte';
  import StockChangeSheet from './StockChangeSheet.svelte';

  let {
    ingredientId,
    store = appHoliday,
    catalogue = appCatalogue,
    plan = planStore,
    now = appNow,
    change = null,
    onchangeshown
  }: {
    ingredientId: string;
    store?: HolidayStore;
    catalogue?: CatalogueStore;
    plan?: { readonly plan: Plan | null };
    now?: { readonly current: LocalDateTime | null };
    /** A stock change to open, from `?change=`; ignored if there's no such change. */
    change?: string | null;
    /** `change` has been dealt with, so the route can drop it from the URL. */
    onchangeshown?: () => void;
  } = $props();

  const uid = $props.id();
  let request = $state<SheetRequest | null>(null);

  const facts = $derived(store.facts);
  const holidayId = $derived(facts?.holiday.id ?? '');
  const ingredient = $derived(catalogue.ingredients.find((item) => item.id === ingredientId));
  const unit = $derived(ingredient?.unit ?? '');
  const entries = $derived(plan.plan?.stock.get(ingredientId) ?? []);
  /** Manual changes only: a purchase shows through its trip's entry, and not getting isn't a change in quantity. */
  const changesById = $derived(
    new Map(facts?.stockChanges.filter(isManual).map((item) => [item.id, item]))
  );
  const mealsById = $derived(new Map(facts?.meals.map((meal) => [meal.id, meal])));
  const tripsById = $derived(new Map(facts?.trips.map((trip) => [trip.id, trip])));
  const recipesById = $derived(new Map(catalogue.recipes.map((recipe) => [recipe.id, recipe])));
  const balanceNow = $derived(
    plan.plan && now.current ? stockAt(plan.plan, ingredientId, now.current) : 0
  );
  /** The meal's label (its entry already shows its time). */
  function mealText(mealId: string): string {
    const meal = mealsById.get(mealId);
    return meal ? mealLabel(meal, recipesById) : t('stock.history.unknownMeal');
  }

  /**
   * Where the Now marker goes: after every entry at or before now, as
   * `stockAt(now)` counts them.
   */
  const nowIndex = $derived.by(() => {
    const at = now.current;
    if (at === null) return entries.length;
    const index = entries.findIndex((entry) => entry.at > at);
    return index === -1 ? entries.length : index;
  });

  /** The last `change` dealt with, so a later change to the facts doesn't reopen it. */
  let shownChange: string | null = null;

  // Open the change a link named, once the facts are there.
  $effect(() => {
    const id = change;
    const loaded = store.facts;
    if (id === null || id === shownChange || !loaded) return;
    shownChange = id;
    untrack(() => {
      // The sheet is for manual changes: a purchase's id opens nothing, like an unknown one.
      if (changesById.has(id)) {
        request = { mode: 'edit', changeId: id };
      }
      onchangeshown?.();
    });
  });

  const atText = (at: LocalDateTime) =>
    t('stock.at', { day: formatDay(at.slice(0, 10)), time: at.slice(11, 16) });

  function deltaText(delta: number): string {
    const sign = delta > 0 ? t('stock.history.plus') : delta < 0 ? t('stock.history.minus') : '';
    return t('stock.history.delta', { sign, quantity: formatQuantity(Math.abs(delta)), unit });
  }

  const balanceText = (entry: StockEntry) =>
    t('stock.history.balance', { quantity: formatQuantity(entry.balance), unit });

  function manualWhat(stockChangeId: string): string {
    const kind = changesById.get(stockChangeId)?.kind;
    return kind === 'remove' ? t('stock.history.removed') : t('stock.history.added');
  }
</script>

<div class="history">
  <a class="back" href={resolve('/holidays/[holidayId]/stock', { holidayId })}>
    {t('stock.history.back')}
  </a>

  {#if !ingredient}
    <h1>{t('stock.history.notFoundHeading')}</h1>
    <p role="alert" class="error">{t('stock.history.notFound')}</p>
  {:else}
    <div class="title">
      <h1>{t('stock.history.heading', { ingredient: ingredient.name })}</h1>
      <div class="actions">
        <button
          type="button"
          class="primary"
          aria-label={t('stock.addLabel')}
          onclick={() => (request = { mode: 'add', ingredientId })}
        >
          {t('stock.add')}
        </button>
        <button
          type="button"
          aria-label={t('stock.removeLabel')}
          onclick={() => (request = { mode: 'remove', ingredientId })}
        >
          {t('stock.remove')}
        </button>
      </div>
    </div>
    <p class="now-balance">
      {t('stock.history.nowBalance', { quantity: formatQuantity(balanceNow), unit })}
    </p>

    {#if entries.length === 0}
      <p class="muted">{t('stock.history.empty')}</p>
    {:else}
      <h2 id="{uid}-caption" class="visually-hidden">{t('stock.history.caption')}</h2>
      <ol aria-labelledby="{uid}-caption">
        {#each entries as entry, index (index)}
          {#if index === nowIndex}
            {@render nowMarker()}
          {/if}
          <li class={{ upcoming: index >= nowIndex }}>
            {#if entry.source.type === 'manual'}
              {@const stockChangeId = entry.source.stockChangeId}
              {@const note = changesById.get(stockChangeId)?.note}
              <button
                type="button"
                class="entry"
                onclick={() => (request = { mode: 'edit', changeId: stockChangeId })}
              >
                {@render row(entry, manualWhat(stockChangeId))}
              </button>
              <!-- Outside the button: a note can hold lists and tick-boxes. -->
              {#if note}
                <div class="note"><NoteText text={note} /></div>
              {/if}
            {:else if entry.source.type === 'mealtime'}
              {@const mealId = entry.source.mealId}
              <div class="entry">
                <span class="at">{atText(entry.at)}</span>
                <a
                  class="what"
                  href={resolve('/holidays/[holidayId]/meals/[mealId]', { holidayId, mealId })}
                >
                  {mealText(mealId)}
                </a>
                <span class="delta">{deltaText(entry.delta)}</span>
                <span class="balance">{balanceText(entry)}</span>
              </div>
            {:else}
              {@const tripId = entry.source.tripId}
              {@const trip = tripsById.get(tripId)?.name ?? t('stock.history.unknownTrip')}
              <div class="entry">
                <span class="at">{atText(entry.at)}</span>
                <a
                  class="what"
                  href={resolve('/holidays/[holidayId]/trips/[tripId]', { holidayId, tripId })}
                >
                  {entry.source.assumed
                    ? t('stock.history.plannedTrip', { trip })
                    : t('stock.history.trip', { trip })}
                </a>
                <span class="delta">{deltaText(entry.delta)}</span>
                <span class="balance">{balanceText(entry)}</span>
              </div>
            {/if}
          </li>
        {/each}
        {#if nowIndex === entries.length}
          {@render nowMarker()}
        {/if}
      </ol>
    {/if}
  {/if}
</div>

{#snippet nowMarker()}
  <li class="now">{t('stock.history.now')}</li>
{/snippet}

{#snippet row(entry: StockEntry, what: string)}
  <span class="at">{atText(entry.at)}</span>
  <span class="what">{what}</span>
  <span class="delta">{deltaText(entry.delta)}</span>
  <span class="balance">{balanceText(entry)}</span>
{/snippet}

<StockChangeSheet bind:request {store} {catalogue} {now} />

<style>
  .history {
    display: flex;
    flex-direction: column;
    gap: var(--space-4);
  }

  .back {
    align-self: flex-start;
    color: var(--color-primary);
    min-block-size: 2.75rem;
    display: inline-flex;
    align-items: center;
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
  }

  .actions {
    display: flex;
    gap: var(--space-3);
  }

  button {
    font: inherit;
    cursor: pointer;
    min-block-size: 2.75rem;
    min-inline-size: 5rem;
    padding: var(--space-2) var(--space-4);
    border: 1px solid var(--color-border);
    border-radius: var(--radius-md);
    background: var(--color-surface);
    color: var(--color-text);
  }

  .primary {
    border-color: var(--color-primary);
    background: var(--color-primary);
    color: var(--color-primary-text);
    font-weight: var(--font-weight-bold);
  }

  p {
    margin: 0;
  }

  .now-balance {
    font-weight: var(--font-weight-bold);
  }

  .muted {
    color: var(--color-text-muted);
  }

  .error {
    color: var(--color-danger);
  }

  ol {
    list-style: none;
    margin: 0;
    padding: 0;
    border-block-start: 1px solid var(--color-border);
  }

  li {
    border-block-end: 1px solid var(--color-border);
  }

  .entry {
    box-sizing: border-box;
    inline-size: 100%;
    display: grid;
    grid-template-columns: 1fr auto;
    gap: var(--space-1) var(--space-3);
    align-items: baseline;
    min-block-size: 2.75rem;
    padding: var(--space-3) var(--space-2);
    text-align: start;
  }

  button.entry {
    border: none;
    border-radius: 0;
    background: transparent;
  }

  button.entry:hover .what {
    text-decoration: underline;
  }

  .at {
    grid-column: 1 / -1;
    font-size: var(--font-size-sm);
    color: var(--color-text-muted);
  }

  .what {
    font-weight: var(--font-weight-bold);
    overflow-wrap: anywhere;
  }

  a.what {
    color: var(--color-primary);
  }

  .delta {
    text-align: end;
    white-space: nowrap;
  }

  .balance {
    grid-column: 1 / -1;
    color: var(--color-text-muted);
  }

  /* Under its entry's button, lined up with the entry's text. */
  .entry:has(+ .note) {
    padding-block-end: var(--space-1);
  }

  .note {
    padding: 0 var(--space-2) var(--space-3);
    font-style: italic;
  }

  .now {
    padding: var(--space-1) var(--space-2);
    border-block-end: 2px solid var(--color-primary);
    color: var(--color-primary);
    font-weight: var(--font-weight-bold);
  }

  .upcoming .what {
    font-weight: var(--font-weight-normal);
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
