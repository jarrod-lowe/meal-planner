<script lang="ts">
  import { untrack } from 'svelte';
  import { resolve } from '$app/paths';
  import type { LocalDateTime, Plan } from '#lib/engine/index.js';
  import { formatDay } from '#lib/format/dates.js';
  import { formatQuantity } from '#lib/format/quantity.js';
  import { t } from '#lib/i18n/en.js';
  import { catalogue as appCatalogue, type CatalogueStore } from '#lib/stores/catalogue.svelte.js';
  import { holiday as appHoliday, type HolidayStore } from '#lib/stores/holiday.svelte.js';
  import { now as appNow } from '#lib/stores/now.svelte.js';
  import { planStore } from '#lib/stores/plan.svelte.js';
  import type { SheetRequest } from './stock-change-draft.js';
  import { stockRows } from '#lib/plan/stock-rows.js';
  import StockChangeSheet from './StockChangeSheet.svelte';

  let {
    store = appHoliday,
    catalogue = appCatalogue,
    plan = planStore,
    now = appNow,
    change = null,
    onchangeshown
  }: {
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

  const holidayId = $derived(store.facts?.holiday.id ?? '');
  const groups = $derived(
    plan.plan && now.current ? stockRows(plan.plan, catalogue.ingredients, now.current) : []
  );

  /** The last `change` dealt with, so a later change to the facts doesn't reopen it. */
  let shownChange: string | null = null;

  // Open the change a link named, once the facts are there.
  $effect(() => {
    const id = change;
    const facts = store.facts;
    if (id === null || id === shownChange || !facts) return;
    shownChange = id;
    untrack(() => {
      // The sheet is for manual changes: a purchase's id opens nothing, like an unknown one.
      if (facts.stockChanges.some((item) => item.id === id && item.kind !== 'purchase'))
        request = { mode: 'edit', changeId: id };
      onchangeshown?.();
    });
  });
</script>

<div class="stock">
  <div class="title">
    <h1>{t('stock.heading')}</h1>
    <div class="actions">
      <button
        type="button"
        class="primary"
        aria-label={t('stock.addLabel')}
        onclick={() => (request = { mode: 'add' })}
      >
        {t('stock.add')}
      </button>
      <button
        type="button"
        aria-label={t('stock.removeLabel')}
        onclick={() => (request = { mode: 'remove' })}
      >
        {t('stock.remove')}
      </button>
    </div>
  </div>

  <h2>{t('stock.nowHeading')}</h2>
  {#if groups.length === 0}
    <p class="muted">{t('stock.empty')}</p>
  {:else}
    {#each groups as group (group.section)}
      <section aria-labelledby="{uid}-{group.section}">
        <h3 id="{uid}-{group.section}">{t(`shopSections.${group.section}`)}</h3>
        <ul>
          {#each group.rows as row (row.ingredient.id)}
            <li>
              <a
                href={resolve('/holidays/[holidayId]/stock/[ingredientId]', {
                  holidayId,
                  ingredientId: row.ingredient.id
                })}
              >
                <span class="name">{row.ingredient.name}</span>
                <span class="balance">
                  {t('stock.quantity', {
                    quantity: formatQuantity(row.balance),
                    unit: row.ingredient.unit
                  })}
                </span>
                {#if row.out || row.shortfall}
                  <span class="status">
                    {#if row.out}
                      <span class="out">{t('stock.out')}</span>
                    {/if}
                    {#if row.shortfall}
                      <span class="short">
                        {t('stock.shortBy', {
                          missing: formatQuantity(row.shortfall.missing),
                          unit: row.ingredient.unit,
                          day: formatDay(row.shortfall.at.slice(0, 10))
                        })}
                      </span>
                    {/if}
                  </span>
                {/if}
              </a>
            </li>
          {/each}
        </ul>
      </section>
    {/each}
  {/if}
</div>

<StockChangeSheet bind:request {store} {catalogue} {now} />

<style>
  .stock {
    display: flex;
    flex-direction: column;
    gap: var(--space-4);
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

  h2 {
    font-size: var(--font-size-lg);
    line-height: var(--line-height-tight);
    margin: 0;
  }

  h3 {
    font-size: var(--font-size-base);
    color: var(--color-text-muted);
    margin: 0 0 var(--space-2);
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

  ul {
    list-style: none;
    margin: 0;
    padding: 0;
    border-block-start: 1px solid var(--color-border);
  }

  li {
    border-block-end: 1px solid var(--color-border);
  }

  a {
    display: grid;
    grid-template-columns: 1fr auto;
    gap: var(--space-1) var(--space-3);
    align-items: baseline;
    min-block-size: 2.75rem;
    padding: var(--space-3) var(--space-2);
    color: var(--color-text);
    text-decoration: none;
  }

  a:hover .name {
    text-decoration: underline;
  }

  .name {
    font-weight: var(--font-weight-bold);
    overflow-wrap: anywhere;
  }

  .balance {
    white-space: nowrap;
  }

  /* Out of stock and the shortfall share one line, wrapping only when it's too narrow. */
  .status {
    grid-column: 1 / -1;
    display: flex;
    flex-wrap: wrap;
    align-items: baseline;
    gap: var(--space-1) var(--space-2);
  }

  .out {
    padding: 0 var(--space-2);
    border: 1px solid var(--color-warning);
    border-radius: var(--radius-full);
    color: var(--color-warning);
    font-size: var(--font-size-sm);
    font-weight: var(--font-weight-bold);
    white-space: nowrap;
  }

  .short {
    color: var(--color-danger);
  }

  p {
    margin: 0;
  }

  .muted {
    color: var(--color-text-muted);
  }
</style>
