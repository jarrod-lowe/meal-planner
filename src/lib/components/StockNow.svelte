<script lang="ts">
  import { tick, untrack } from 'svelte';
  import { resolve } from '$app/paths';
  import { isManual } from '#lib/engine/events.js';
  import type { LocalDateTime, Plan } from '#lib/engine/index.js';
  import { formatDay } from '#lib/format/dates.js';
  import { formatQuantity } from '#lib/format/quantity.js';
  import { t } from '#lib/i18n/en.js';
  import { catalogue as appCatalogue, type CatalogueStore } from '#lib/stores/catalogue.svelte.js';
  import { holiday as appHoliday, type HolidayStore } from '#lib/stores/holiday.svelte.js';
  import { now as appNow } from '#lib/stores/now.svelte.js';
  import { planStore } from '#lib/stores/plan.svelte.js';
  import type { RemoveQuery, SheetRequest } from './stock-change-draft.js';
  import { stockRows, type StockRow } from '#lib/plan/stock-rows.js';
  import StockChangeSheet from './StockChangeSheet.svelte';

  let {
    store = appHoliday,
    catalogue = appCatalogue,
    plan = planStore,
    now = appNow,
    change = null,
    remove = null,
    onchangeshown
  }: {
    store?: HolidayStore;
    catalogue?: CatalogueStore;
    plan?: { readonly plan: Plan | null };
    now?: { readonly current: LocalDateTime | null };
    /** A stock change to open, from `?change=`; ignored if there's no such change. */
    change?: string | null;
    /** A removal to open Remove for, from `?remove=`; ignored if there's no such ingredient. */
    remove?: RemoveQuery | null;
    /** `change` or `remove` has been dealt with, so the route can drop it from the URL. */
    onchangeshown?: () => void;
  } = $props();

  const uid = $props.id();
  let request = $state<SheetRequest | null>(null);

  const holidayId = $derived(store.facts?.holiday.id ?? '');
  const groups = $derived(
    plan.plan && now.current ? stockRows(plan.plan, catalogue.ingredients, now.current) : []
  );

  /**
   * When the row's stock may go off: its parts when they differ ("1 l may be
   * off", "2 l good through Sun 3 Jan"), or one good-through date. None when
   * all of it may be off (the pill says so) or it has no keep time.
   */
  function partsText({ parts, ingredient: { unit } }: StockRow): string[] {
    if (!parts || parts.length === 0) return [];
    const [only] = parts;
    if (parts.length === 1) {
      return only && !only.off
        ? [t('stock.goodThrough', { day: formatDay(only.goodThrough) })]
        : [];
    }
    return parts.map((part) => {
      const quantity = formatQuantity(part.quantity);
      return part.off
        ? t('stock.partOff', { quantity, unit })
        : t('stock.partGood', { quantity, unit, day: formatDay(part.goodThrough) });
    });
  }

  const linkId = (ingredientId: string) => `${uid}-link-${ingredientId}`;

  /** The ingredient whose Throw out opened the sheet, to find its row when it closes. */
  let thrownOut: string | null = null;

  /** Throw out: an ordinary removal of what may be off, now. */
  function throwOut(row: StockRow) {
    thrownOut = row.ingredient.id;
    request = {
      mode: 'remove',
      ingredientId: row.ingredient.id,
      quantity: row.stale ?? 0,
      note: t('stock.throwOutNote')
    };
  }

  /**
   * The sheet has closed and given focus back to Throw out, unless that has
   * gone: a saved throw-out removes the stale stock, and the button with it.
   * Then focus goes to the row's link or, if the row has gone too, the
   * heading. Focus that has moved on is left where it is.
   */
  async function sheetClosed() {
    const ingredientId = thrownOut;
    thrownOut = null;
    if (ingredientId === null) return;
    await tick();
    const active = document.activeElement;
    if (active && active !== document.body) return;
    (
      document.getElementById(linkId(ingredientId)) ?? document.getElementById(`${uid}-heading`)
    )?.focus();
  }

  /** The last `change` dealt with, so a later change to the facts doesn't reopen it. */
  let shownChange: string | null = null;

  // Open the change a link named, once the facts are there.
  $effect(() => {
    const id = change;
    const facts = store.facts;
    if (id === null || id === shownChange || !facts) return;
    shownChange = id;
    untrack(() => {
      // The sheet is for manual changes: a purchase's or a not getting change's id opens
      // nothing, like an unknown one.
      if (facts.stockChanges.some((item) => item.id === id && isManual(item)))
        request = { mode: 'edit', changeId: id };
      onchangeshown?.();
    });
  });

  /** The last `remove` dealt with, so a later change to the facts doesn't reopen it. */
  let shownRemove: RemoveQuery | null = null;

  // Open Remove prefilled from a link, once the facts are there.
  $effect(() => {
    const next = remove;
    const facts = store.facts;
    if (next === null || next === shownRemove || !facts) return;
    shownRemove = next;
    untrack(() => {
      // An unknown ingredient opens nothing, like an unknown change.
      if (catalogue.ingredients.some((item) => item.id === next.ingredientId))
        request = { mode: 'remove', ...next };
      onchangeshown?.();
    });
  });
</script>

<div class="stock">
  <div class="title">
    <h1 id="{uid}-heading" tabindex="-1">{t('stock.heading')}</h1>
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
            {@const parts = partsText(row)}
            <li>
              <a
                id={linkId(row.ingredient.id)}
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
                {#if row.out || row.shortfall || row.stale}
                  <span class="status">
                    {#if row.stale}
                      <span class="pill">
                        {t('stock.mayBeOff', {
                          quantity: formatQuantity(row.stale),
                          unit: row.ingredient.unit
                        })}
                      </span>
                    {/if}
                    {#if row.out}
                      <span class="pill">{t('stock.out')}</span>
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
                {#if parts.length > 0}
                  <!-- Each part wraps as a whole; the separator between them can break. -->
                  <span class="parts">
                    {#each parts as part, index (index)}{#if index > 0}{t(
                          'stock.partSeparator'
                        )}{/if}<span class="part">{part}</span>{/each}
                  </span>
                {/if}
              </a>
              {#if row.stale}
                <button
                  type="button"
                  class="throw-out"
                  aria-label={t('stock.throwOutLabel', { ingredient: row.ingredient.name })}
                  onclick={() => throwOut(row)}
                >
                  {t('stock.throwOut')}
                </button>
              {/if}
            </li>
          {/each}
        </ul>
      </section>
    {/each}
  {/if}
</div>

<StockChangeSheet bind:request {store} {catalogue} {now} onclose={sheetClosed} />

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

  /*
   * Throw out goes on its own line under the row's link (a button can't go
   * inside a link), so the balance keeps the column the other rows line up in.
   */
  .throw-out {
    display: block;
    margin: calc(-1 * var(--space-1)) var(--space-2) var(--space-3);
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

  /* The pills and the shortfall share one line, wrapping only when it's too narrow. */
  .status {
    grid-column: 1 / -1;
    display: flex;
    flex-wrap: wrap;
    align-items: baseline;
    gap: var(--space-1) var(--space-2);
  }

  .pill {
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

  .parts {
    grid-column: 1 / -1;
    color: var(--color-text-muted);
    font-size: var(--font-size-sm);
  }

  /* A part moves to the next line whole; one longer than the line still wraps. */
  .part {
    display: inline-block;
    max-inline-size: 100%;
  }

  p {
    margin: 0;
  }

  .muted {
    color: var(--color-text-muted);
  }
</style>
