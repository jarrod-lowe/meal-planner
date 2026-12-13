<script lang="ts">
  import { tick, untrack } from 'svelte';
  import { resolve } from '$app/paths';
  import type { LocalDateTime, Plan } from '#lib/engine/index.js';
  import { t } from '#lib/i18n/en.js';
  import { shoppingListText } from '#lib/plan/shopping-list.js';
  import { catalogue as appCatalogue, type CatalogueStore } from '#lib/stores/catalogue.svelte.js';
  import { holiday as appHoliday, type HolidayStore } from '#lib/stores/holiday.svelte.js';
  import { now as appNow } from '#lib/stores/now.svelte.js';
  import { planStore } from '#lib/stores/plan.svelte.js';
  import ShareListButton from './ShareListButton.svelte';
  import type { NavigatorLike } from './share-list.js';
  import type { TripSheetRequest } from './trip-draft.js';
  import { tripRows } from './trip-rows.js';
  import TripSheet from './TripSheet.svelte';

  let {
    store = appHoliday,
    catalogue = appCatalogue,
    plan = planStore,
    now = appNow,
    newAt = null,
    newSections = null,
    edit = null,
    onparamshown,
    nav = globalThis.navigator
  }: {
    store?: HolidayStore;
    catalogue?: CatalogueStore;
    plan?: { readonly plan: Plan | null };
    now?: { readonly current: LocalDateTime | null };
    /** A time to open a new trip at, from `?new=`. */
    newAt?: string | null;
    /** The sections a `?new=` trip covers, from `?sections=` (comma-separated). */
    newSections?: string | null;
    /** A trip to open, from `?edit=`; ignored if there's no such trip. */
    edit?: string | null;
    /** `newAt` or `edit` has been dealt with, so the route can drop it from the URL. */
    onparamshown?: () => void;
    /** The browser's `navigator`, for sharing or copying a list; tests pass a fake. */
    nav?: NavigatorLike;
  } = $props();

  const uid = $props.id();
  let request = $state<TripSheetRequest | null>(null);

  const holidayId = $derived(store.facts?.holiday.id ?? '');
  const list = $derived(
    tripRows(store.facts?.trips ?? [], plan.plan?.shoppingLists ?? new Map(), now.current, {
      ingredients: catalogue.ingredients,
      stockChanges: store.facts?.stockChanges
    })
  );

  /** The page's one live region, for "List copied: {trip}" from any row. */
  let announcement = $state('');

  async function announce(message: string) {
    // Clear first, so the same message is announced again.
    announcement = '';
    await tick();
    announcement = message;
  }

  /**
   * The parameters last dealt with, so a later change to the facts doesn't
   * reopen them. Forgotten once the URL drops them, so the same link works again.
   */
  let shownParams: string | null = null;

  // Open the sheet a link asked for, once the facts are there.
  $effect(() => {
    const at = newAt;
    const sections = newSections;
    const id = edit;
    const facts = store.facts;
    if (at === null && id === null) {
      shownParams = null;
      return;
    }
    const key = `${at ?? ''} ${sections ?? ''} ${id ?? ''}`;
    if (key === shownParams || !facts) return;
    shownParams = key;
    untrack(() => {
      if (id !== null) {
        if (facts.trips.some((trip) => trip.id === id)) request = { mode: 'edit', tripId: id };
      } else if (at !== null) {
        request = sections === null ? { mode: 'new', at } : { mode: 'new', at, sections };
      }
      onparamshown?.();
    });
  });
</script>

<div class="trips">
  <div class="title">
    <h1>{t('trips.heading')}</h1>
    {#if list.rows.length > 0}
      <button type="button" class="primary" onclick={() => (request = { mode: 'new' })}>
        {t('trips.add')}
      </button>
    {/if}
  </div>

  {#if list.rows.length === 0}
    <p class="muted">{t('trips.empty')}</p>
    <button type="button" class="primary empty-add" onclick={() => (request = { mode: 'new' })}>
      {t('trips.add')}
    </button>
  {:else}
    <h2 id="{uid}-caption" class="visually-hidden">{t('trips.caption')}</h2>
    <ol aria-labelledby="{uid}-caption">
      {#each list.rows as row, index (row.trip.id)}
        {#if index === list.nowIndex}
          {@render nowMarker()}
        {/if}
        <li>
          <a
            class="name"
            href={resolve('/holidays/[holidayId]/trips/[tripId]', {
              holidayId,
              tripId: row.trip.id
            })}
          >
            {row.trip.name}
          </a>
          <div class="actions">
            {#if row.canShare}
              <ShareListButton
                variant="icon"
                trip={row.label}
                text={() => shoppingListText(row.trip, row.groups)}
                {nav}
                {announce}
              />
            {/if}
            <button
              type="button"
              class="edit"
              aria-label={t('trips.editLabel', { trip: row.trip.name })}
              onclick={() => (request = { mode: 'edit', tripId: row.trip.id })}
            >
              {t('trips.edit')}
            </button>
          </div>
          <span class="at">{row.at}</span>
          <span class="sections">{row.sections}</span>
          <span class="size">{row.size}</span>
        </li>
      {/each}
      {#if list.nowIndex === list.rows.length}
        {@render nowMarker()}
      {/if}
    </ol>
  {/if}
  <p class="visually-hidden" aria-live="polite">{announcement}</p>
</div>

{#snippet nowMarker()}
  <li class="now">{t('trips.now')}</li>
{/snippet}

<TripSheet bind:request {store} {now} />

<style>
  .trips {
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

  button {
    font: inherit;
    cursor: pointer;
    min-block-size: 2.75rem;
    min-inline-size: 2.75rem;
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

  .empty-add {
    align-self: flex-start;
  }

  p {
    margin: 0;
  }

  .muted {
    color: var(--color-text-muted);
  }

  ol {
    list-style: none;
    margin: 0;
    padding: 0;
    border-block-start: 1px solid var(--color-border);
  }

  li {
    display: grid;
    grid-template-columns: 1fr auto;
    gap: var(--space-1) var(--space-3);
    align-items: center;
    padding: var(--space-3) var(--space-2);
    border-block-end: 1px solid var(--color-border);
  }

  .actions {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: flex-end;
    gap: var(--space-2);
  }

  .name {
    display: inline-flex;
    align-items: center;
    min-block-size: 2.75rem;
    color: var(--color-primary);
    font-weight: var(--font-weight-bold);
    overflow-wrap: anywhere;
  }

  .at,
  .sections,
  .size {
    grid-column: 1 / -1;
  }

  .at {
    font-weight: var(--font-weight-bold);
  }

  .sections,
  .size {
    color: var(--color-text-muted);
  }

  .now {
    display: block;
    padding: var(--space-1) var(--space-2);
    border-block-end: 2px solid var(--color-primary);
    color: var(--color-primary);
    font-weight: var(--font-weight-bold);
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
