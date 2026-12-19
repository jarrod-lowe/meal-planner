<script lang="ts">
  import { onMount, tick } from 'svelte';
  import { SvelteMap, SvelteSet } from 'svelte/reactivity';
  import { resolve } from '$app/paths';
  import type { Schemas } from '#lib/api/client.js';
  import type { LocalDateTime, Plan } from '#lib/engine/index.js';
  import { formatDay } from '#lib/format/dates.js';
  import { formatQuantity } from '#lib/format/quantity.js';
  import { t } from '#lib/i18n/en.js';
  import { catalogue as appCatalogue, type CatalogueStore } from '#lib/stores/catalogue.svelte.js';
  import { holiday as appHoliday, type HolidayStore } from '#lib/stores/holiday.svelte.js';
  import { now as appNow } from '#lib/stores/now.svelte.js';
  import { engineCatalogue, engineFacts } from '#lib/engine/inputs.js';
  import { planStore } from '#lib/stores/plan.svelte.js';
  import { users as appUsers, type Users } from '#lib/stores/users.svelte.js';
  import { tripView as appTripView, type TripViewStore } from '#lib/stores/trip-view.svelte.js';
  import {
    laterNeedLabel,
    laterNeeds,
    type LaterNeed,
    type LaterNeedLabel
  } from '#lib/plan/later-needs.js';
  import { finishSummary, type FinishSummary } from './finish-summary.js';
  import FindByLetter from './FindByLetter.svelte';
  import { letterKey } from './letter-key.js';
  import type { PurchaseRequest } from './purchase-draft.js';
  import PurchaseSheet from './PurchaseSheet.svelte';
  import SegmentedChoice from './SegmentedChoice.svelte';
  import Sheet from './Sheet.svelte';
  import ShareListButton from './ShareListButton.svelte';
  import type { NavigatorLike } from './share-list.js';
  import {
    arrangeRows,
    hasSomethingToBuy,
    nameParts,
    offeredLetters,
    shoppingListGroups,
    shoppingListText,
    tripSectionsText,
    type ShoppingListRow
  } from '#lib/plan/shopping-list.js';

  type Trip = Schemas['ShoppingTrip'];

  let {
    tripId,
    store = appHoliday,
    catalogue = appCatalogue,
    plan = planStore,
    now = appNow,
    users = appUsers,
    tripView = appTripView,
    nav
  }: {
    tripId: string;
    store?: HolidayStore;
    catalogue?: CatalogueStore;
    plan?: { readonly plan: Plan | null };
    now?: { readonly current: LocalDateTime | null };
    users?: Pick<Users, 'nameOf' | 'load'>;
    /** How the list is shown (TRIP_VIEW.md); tests pass their own. */
    tripView?: TripViewStore;
    /** The browser's `navigator`, for sharing or copying the list; tests pass a fake. */
    nav?: NavigatorLike;
  } = $props();

  const uid = $props.id();

  const holidayId = $derived(store.facts?.holiday.id ?? '');
  const trip = $derived(store.facts?.trips.find((item) => item.id === tripId));
  const done = $derived(trip?.status === 'done');
  const groups = $derived(
    shoppingListGroups(plan.plan?.shoppingLists.get(tripId) ?? [], catalogue.ingredients, {
      tripId,
      status: trip?.status ?? 'planned',
      stockChanges: store.facts?.stockChanges,
      later:
        plan.plan && store.facts
          ? laterNeeds(plan.plan, store.facts.trips, tripId, catalogue.ingredients)
          : undefined,
      sections: trip?.sections,
      at: trip?.at,
      batches: plan.plan?.batches
    })
  );
  /** Only a planned trip with something left to buy has a list to send. */
  const canSend = $derived(trip !== undefined && !done && hasSomethingToBuy(groups));

  /**
   * Lines this page recorded a purchase for in this visit. With **To get**, a
   * line got that way stays shown, in place, so it doesn't vanish under the
   * shopper's thumb and focus can return to it. Changing either selector
   * clears it.
   */
  const keep = new SvelteSet<string>();
  /** The view's options, before find by letter: a done trip shows every line, in its order. */
  const viewOptions = $derived(
    done
      ? { showGot: true, bySection: tripView.bySection, keep, sink: false }
      : { showGot: tripView.showGot, bySection: tripView.bySection, keep }
  );

  /**
   * Find by letter (FIND_BY_LETTER.md): the letter the list is filtered by.
   * Page state only, kept as a selector changes. A done trip has none.
   */
  let letter = $state<string | null>(null);
  const filter = $derived(done ? null : letter);
  /** On a planned trip with lines: the key listener, and the tab if there are letters. */
  const findable = $derived(trip !== undefined && !done && groups.length > 0);
  /** The letters of the lines the view shows, before the letter. */
  const offered = $derived(findable ? offeredLetters(arrangeRows(groups, viewOptions)) : []);
  /** The tab and the room below the list: no empty column, but kept while a letter is set to clear. */
  const tabShown = $derived(findable && (offered.length > 0 || filter !== null));
  /** What the list draws. */
  const arranged = $derived(arrangeRows(groups, { ...viewOptions, letter: filter }));
  /** The tab's owner, for the chip to move focus to the tab. */
  let finder = $state<{ focusTab: () => void }>();

  /** What the live region says; cleared first, so the same message is said again. */
  let announcement = $state('');
  async function announce(message: string) {
    announcement = '';
    await tick();
    announcement = message;
  }

  /** Sets or clears the letter, and says what it shows. */
  function setLetter(next: string | null) {
    letter = next;
    if (next === null) {
      void announce(t('findByLetter.cleared'));
      return;
    }
    const count = arrangeRows(groups, { ...viewOptions, letter: next }).reduce(
      (sum, group) => sum + group.lines.length,
      0
    );
    void announce(
      count === 1
        ? t('findByLetter.foundOne', { letter: next })
        : t('findByLetter.found', { letter: next, count })
    );
  }

  /**
   * The chip: clears the letter and, as the chip goes, gives focus to the tab,
   * or to Add something else when no letters are left and the tab goes too.
   */
  function clearLetter() {
    setLetter(null);
    if (offered.length > 0) finder?.focusTab();
    else addButton?.focus();
  }

  /** A letter typed anywhere on the page sets it; Escape clears it (`letterKey`). */
  function onkeydown(event: KeyboardEvent) {
    // A dialog that used the key (the column closing on Escape) has dealt with it.
    if (!findable || event.defaultPrevented) return;
    const action = letterKey(event, {
      offered,
      dialogOpen: document.querySelector('dialog[open]') !== null,
      target: event.target instanceof Element ? event.target : null
    });
    if (action === null) return;
    if ('set' in action) {
      event.preventDefault();
      setLetter(action.set);
    } else if (letter !== null) {
      event.preventDefault();
      setLetter(null);
    }
  }

  const getShow = () => (tripView.showGot ? 'all' : 'toGet');
  function setShow(value: string) {
    tripView.showGot = value === 'all';
    keep.clear();
  }
  const getOrder = () => (tripView.bySection ? 'sections' : 'name');
  function setOrder(value: string) {
    tripView.bySection = value === 'sections';
    keep.clear();
  }
  const tripLabel = $derived(
    trip
      ? t('shopping.listHeader', {
          trip: trip.name,
          at: t('trip.at', { day: formatDay(trip.at.slice(0, 10)), time: trip.at.slice(11, 16) })
        })
      : ''
  );
  const tripsHref = $derived(resolve('/holidays/[holidayId]/trips', { holidayId }));

  // Names who recorded each purchase in a line's sheet; a failed fetch just leaves them out.
  onMount(() => {
    users.load().catch(() => {});
  });

  /** The Got it sheet's request; `null` while it's closed. */
  let purchaseRequest = $state<PurchaseRequest | null>(null);

  /**
   * The line whose control opened the sheet. Saving or removing can swap Got it
   * for the recorded line (or back), so the opener the sheet would refocus is gone.
   */
  let returnTo: string | null = null;
  let addButton = $state<HTMLButtonElement>();

  /** One id for a line's control, whichever it is, so focus can find it after a swap. */
  const lineControlId = (ingredientId: string) => `${uid}-line-${ingredientId}`;

  /** Back to the line's control, or Add something else if the line has gone. */
  async function restoreFocus() {
    const ingredientId = returnTo;
    returnTo = null;
    if (ingredientId === null) return;
    await tick();
    (document.getElementById(lineControlId(ingredientId)) ?? addButton)?.focus();
  }

  /** Writes in flight, by ingredient: their lines show a spinner and take no taps. */
  const pending = new SvelteMap<string, number>();
  /** The same writes, for Finish trip to wait on: a refetch keeps pending writes, so it can't tell they saved. */
  const inFlight = new SvelteSet<Promise<unknown>>();

  function onwrite(ingredientId: string, write: Promise<unknown>) {
    keep.add(ingredientId);
    pending.set(ingredientId, (pending.get(ingredientId) ?? 0) + 1);
    inFlight.add(write);
    void write.finally(() => {
      inFlight.delete(write);
      const left = (pending.get(ingredientId) ?? 1) - 1;
      if (left > 0) pending.set(ingredientId, left);
      else pending.delete(ingredientId);
    });
  }

  function gotIt(row: ShoppingListRow) {
    if (pending.has(row.ingredient.id)) return;
    returnTo = row.ingredient.id;
    purchaseRequest = {
      mode: 'new',
      tripId,
      ingredientId: row.ingredient.id,
      line: row.line,
      later: row.later
    };
  }

  /** A new purchase of an ingredient only later trips want, bought ahead on this trip. */
  function buyNow(row: ShoppingListRow) {
    if (pending.has(row.ingredient.id)) return;
    returnTo = row.ingredient.id;
    purchaseRequest = {
      mode: 'new',
      tripId,
      ingredientId: row.ingredient.id,
      later: row.later,
      buyNow: true
    };
  }

  /** "2 l": a later quantity in the display format, with the unit. */
  const laterQuantity = (quantity: number, unit: string) =>
    t('trip.quantity', { quantity: formatQuantity(quantity), unit });
  const laterTotal = (later: readonly LaterNeed[]) =>
    later.reduce((sum, need) => sum + need.quantity, 0);

  function openLine(row: ShoppingListRow) {
    if (pending.has(row.ingredient.id)) return;
    returnTo = row.ingredient.id;
    purchaseRequest = { mode: 'line', tripId, ingredientId: row.ingredient.id, line: row.line };
  }

  /** A line marked not getting: its sheet says so, with Get it after all. */
  function openMarked(row: ShoppingListRow) {
    if (pending.has(row.ingredient.id)) return;
    returnTo = row.ingredient.id;
    purchaseRequest = {
      mode: 'notGetting',
      tripId,
      ingredientId: row.ingredient.id,
      line: row.line
    };
  }

  function addSomethingElse() {
    returnTo = null;
    purchaseRequest = { mode: 'new', tripId, ingredientId: null };
  }

  /** Finishes or reopens `shown`, at the version the page showed, so a stale copy conflicts. */
  function setStatus(shown: Trip, status: Trip['status']) {
    // A done trip has no filter, so reopening it doesn't bring one back.
    if (status === 'done') letter = null;
    void store.mutate({
      kind: 'trips',
      id: shown.id,
      fields: { name: shown.name, at: shown.at, sections: shown.sections, status },
      label: shown.name,
      expectedVersion: shown.version
    });
  }

  /** Waiting for this page's writes, then refetching before the summary, so a friend's purchases count. */
  let finishing = $state(false);
  let summaryOpen = $state(false);
  let summary = $state.raw<{ trip: Trip; summary: FinishSummary } | null>(null);

  async function finish() {
    if (finishing) return;
    finishing = true;
    try {
      await Promise.allSettled(inFlight);
      await store.refresh();
    } finally {
      finishing = false;
    }
    const facts = store.facts;
    const fresh = facts?.trips.find((item) => item.id === tripId);
    const at = now.current;
    if (!facts || !fresh || fresh.status === 'done' || at === null) return;
    const result = finishSummary(engineFacts(facts), engineCatalogue(catalogue), at, tripId);
    if (!result.show) {
      setStatus(fresh, 'done');
      return;
    }
    summary = { trip: fresh, summary: result };
    summaryOpen = true;
  }

  function confirmFinish() {
    if (summary) setStatus(summary.trip, 'done');
    summaryOpen = false;
  }

  function toggleStatus() {
    if (!trip) return;
    if (done) setStatus(trip, 'planned');
    else void finish();
  }
</script>

<!-- After a later trip's day: the 7-day cue, or that this trip's stock would be off by then. -->
{#snippet distance(label: LaterNeedLabel)}{@const cue = label.distance ?? label.off}{#if cue}<span
      class="phrase far"
    >
      {t('later.distance', { distance: cue })}
    </span>{/if}{/snippet}

<!-- Under a later trip's line, when this trip's stock would be off by its uses. -->
{#snippet fresh(label: LaterNeedLabel)}{#if label.fresh}<span class="later-line">
      {label.fresh}
    </span>{/if}{/snippet}

<!--
  A later line is phrases, each kept together where it fits: "+3 l for Wed",
  then "· would be past its 4 days". The line breaks only between them.
-->
{#snippet laterLines(row: ShoppingListRow, at: LocalDateTime)}
  {#each row.later as need (need.trip.id)}
    {@const label = laterNeedLabel(at, need)}
    <span class="later-line">
      <span class="phrase">
        {t('later.trip', {
          quantity: laterQuantity(need.quantity, row.ingredient.unit),
          day: label.day
        })}
      </span>{@render distance(label)}
    </span>
    {@render fresh(label)}
  {/each}
{/snippet}

<!--
  Under the name of a line on this list, in a dashed box: what of this trip's
  stock would be eaten past its keep time, then what later trips want.
-->
{#snippet laterBox(row: ShoppingListRow, at: LocalDateTime)}
  {@const single = row.later.length === 1 ? row.later[0] : undefined}
  <span class="later-box">
    {#if row.stale}
      <span class="later-line stale-text">{row.stale}</span>
    {/if}
    {#if single}
      {@const label = laterNeedLabel(at, single)}
      <span class="later-line">
        <span class="phrase">
          {t('later.one', {
            quantity: laterQuantity(single.quantity, row.ingredient.unit),
            day: label.day
          })}
        </span>{@render distance(label)}
      </span>
      {@render fresh(label)}
    {:else if row.later.length > 0}
      <span class="later-line">
        <span class="phrase">
          {t('later.several', {
            quantity: laterQuantity(laterTotal(row.later), row.ingredient.unit)
          })}
        </span>
      </span>
      {@render laterLines(row, at)}
    {/if}
  </span>
{/snippet}

<!-- Under a later-only row's name: which later trips want it. -->
{#snippet laterOnly(row: ShoppingListRow, at: LocalDateTime)}
  {@const single = row.later.length === 1 ? row.later[0] : undefined}
  <span class="later-text">
    {#if single}
      {@const label = laterNeedLabel(at, single)}
      <span class="later-line">
        <span class="phrase">{t('later.forOne', { day: label.day })}</span>{@render distance(label)}
      </span>
      {@render fresh(label)}
    {:else}
      <span class="later-line"><span class="phrase">{t('later.notOnTrip')}</span></span>
      {@render laterLines(row, at)}
    {/if}
  </span>
{/snippet}

<!--
  A line's name; in A–Z, its section small and muted under it. With a letter,
  the words starting with it are underlined; the text is the name as typed.
-->
{#snippet nameOf(row: ShoppingListRow)}
  <span class="name">
    {#each nameParts(row.ingredient.name, filter) as part, index (index)}{#if part.match}<span
          class="match"
        >
          {part.text}
        </span>{:else}{part.text}{/if}{/each}
    {#if !tripView.bySection}
      <span class="where">{t(`shopSections.${row.ingredient.shopSection}`)}</span>
    {/if}
  </span>
{/snippet}

<div class={['trip', tabShown && 'tab-room']}>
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
        {#if done}
          <div>
            <dt>{t('shopping.status')}</dt>
            <dd class="finished">{t('shopping.finished')}</dd>
          </div>
        {/if}
      </dl>
      <!-- One button for both, so focus stays on it as the trip finishes or reopens. -->
      <button
        type="button"
        class={['status', !done && 'primary']}
        aria-disabled={finishing || undefined}
        aria-busy={finishing || undefined}
        onclick={toggleStatus}
      >
        {done ? t('shopping.reopen') : t('shopping.finish')}
      </button>
    </header>

    <div class="list-heading">
      <h2 id="{uid}-list">{t('trip.listHeading')}</h2>
      {#if canSend}
        <ShareListButton text={() => shoppingListText(trip, groups)} trip={tripLabel} {nav} />
      {/if}
    </div>
    {#if groups.length === 0}
      <p class="muted">{t('trip.empty')}</p>
    {:else}
      <div class="view">
        {#if !done}
          <SegmentedChoice
            legend={t('trip.show')}
            options={[
              { value: 'toGet', label: t('trip.toGet') },
              { value: 'all', label: t('trip.showAll') }
            ]}
            bind:value={getShow, setShow}
          />
        {/if}
        <SegmentedChoice
          legend={t('trip.order')}
          options={[
            { value: 'sections', label: t('trip.bySections') },
            { value: 'name', label: t('trip.byName') }
          ]}
          bind:value={getOrder, setOrder}
        />
      </div>
      {#if filter !== null}
        <button
          type="button"
          class="chip"
          aria-label={t('findByLetter.chipLabel', { letter: filter })}
          onclick={clearLetter}
        >
          {t('findByLetter.chip', { letter: filter })}
          <span class="chip-clear" aria-hidden="true">{t('findByLetter.chipClear')}</span>
        </button>
      {/if}
      {#if tabShown}
        <FindByLetter bind:this={finder} letters={offered} current={filter} onPick={setLetter} />
      {/if}
      {#if arranged.length === 0}
        <p class="muted">
          {filter === null ? t('trip.allGot') : t('findByLetter.nothing', { letter: filter })}
        </p>
      {/if}
      <!-- A–Z is one list with no heading of its own: it's named by the Shopping list heading. -->
      {#each arranged as group (group.section ?? '')}
        {@const headingId = group.section === null ? `${uid}-list` : `${uid}-${group.section}`}
        <section aria-labelledby={headingId}>
          {#if group.section !== null}
            <h3 id={headingId}>{t(`shopSections.${group.section}`)}</h3>
          {/if}
          <ul>
            {#each group.lines as row (row.ingredient.id)}
              {@const busy = pending.has(row.ingredient.id)}
              <li
                class={[
                  row.state === 'later' && 'later',
                  row.state === 'notGetting' && 'not-getting',
                  !done && row.stale && 'stale'
                ]}
                aria-busy={busy || undefined}
              >
                {#if done}
                  {@render nameOf(row)}
                  <span class="quantity">{row.quantity}</span>
                  {#if row.text}
                    <span
                      class={[
                        'got',
                        (row.state === 'notBought' || row.state === 'notGetting') && 'muted'
                      ]}
                    >
                      {#if row.state === 'notGetting'}
                        <span class="tick" aria-hidden="true">{t('shopping.dash')}</span>
                      {:else if row.state !== 'notBought'}
                        <span class="tick" aria-hidden="true">{t('shopping.tick')}</span>
                      {/if}
                      {row.text}
                    </span>
                  {/if}
                {:else if row.state === 'unrecorded'}
                  {@render nameOf(row)}
                  <span class="quantity">{row.quantity}</span>
                  <button
                    id={lineControlId(row.ingredient.id)}
                    type="button"
                    class="got-it"
                    aria-label={t('shopping.gotItLabel', { ingredient: row.ingredient.name })}
                    aria-disabled={busy || undefined}
                    onclick={() => gotIt(row)}
                  >
                    {t('shopping.gotIt')}
                  </button>
                {:else if row.state === 'short'}
                  {@render nameOf(row)}
                  <span class="quantity">{row.left}</span>
                  <button
                    id={lineControlId(row.ingredient.id)}
                    type="button"
                    class="got-it"
                    aria-label={t('shopping.gotItLabel', { ingredient: row.ingredient.name })}
                    aria-disabled={busy || undefined}
                    onclick={() => gotIt(row)}
                  >
                    {t('shopping.gotIt')}
                  </button>
                {:else if row.state === 'later'}
                  {@render nameOf(row)}
                  <span class="quantity">{row.quantity}</span>
                  <button
                    id={lineControlId(row.ingredient.id)}
                    type="button"
                    class="buy-now"
                    aria-label={t('later.buyNowLabel', { ingredient: row.ingredient.name })}
                    aria-disabled={busy || undefined}
                    onclick={() => buyNow(row)}
                  >
                    {t('later.buyNow')}
                  </button>
                {:else if row.state === 'notGetting'}
                  <button
                    id={lineControlId(row.ingredient.id)}
                    type="button"
                    class="recorded"
                    aria-disabled={busy || undefined}
                    onclick={() => openMarked(row)}
                  >
                    {@render nameOf(row)}
                    <span class="got muted">
                      <span class="tick" aria-hidden="true">{t('shopping.dash')}</span>
                      {row.text}
                    </span>
                    {#if row.later.length > 0 || row.stale}
                      {@render laterBox(row, trip.at)}
                    {/if}
                  </button>
                {:else}
                  <button
                    id={lineControlId(row.ingredient.id)}
                    type="button"
                    class="recorded"
                    aria-disabled={busy || undefined}
                    onclick={() => openLine(row)}
                  >
                    {@render nameOf(row)}
                    <span class="got">
                      <span class="tick" aria-hidden="true">{t('shopping.tick')}</span>
                      {row.text}
                    </span>
                    {#if row.later.length > 0 || row.stale}
                      {@render laterBox(row, trip.at)}
                    {/if}
                  </button>
                {/if}
                {#if busy}
                  <span class="spinner">
                    <span class="visually-hidden">{t('shopping.saving')}</span>
                  </span>
                {/if}
                <!-- Under the line, the full width: after its controls, as it reads. -->
                {#if !done && row.state === 'short'}
                  <button
                    type="button"
                    class="already"
                    aria-label={t('shopping.gotAlreadyLabel', {
                      already: row.alreadyText ?? '',
                      ingredient: row.ingredient.name
                    })}
                    aria-disabled={busy || undefined}
                    onclick={() => openLine(row)}
                  >
                    {row.alreadyText}
                  </button>
                {/if}
                {#if (row.state === 'unrecorded' || row.state === 'short') && (row.later.length > 0 || row.stale)}
                  {@render laterBox(row, trip.at)}
                {:else if row.state === 'later'}
                  {@render laterOnly(row, trip.at)}
                {/if}
              </li>
            {/each}
          </ul>
        </section>
      {/each}
    {/if}

    {#if !done}
      <button type="button" class="add" bind:this={addButton} onclick={addSomethingElse}>
        {t('shopping.addSomethingElse')}
      </button>
    {/if}

    <PurchaseSheet
      bind:request={purchaseRequest}
      {store}
      {catalogue}
      {users}
      {now}
      {onwrite}
      onclose={restoreFocus}
    />

    <Sheet
      bind:open={summaryOpen}
      title={t('finishSummary.title', { trip: summary?.trip.name ?? trip.name })}
      onclose={() => (summary = null)}
    >
      {#if summary}
        <div class="summary">
          <p>{summary.summary.text}</p>
          {#if summary.summary.lines.length > 0}
            <h3 id="{uid}-short">{t('finishSummary.shortHeading')}</h3>
            <ul class="plain" aria-labelledby="{uid}-short">
              {#each summary.summary.lines as line (line.ingredient.id)}
                <li>{line.text}</li>
              {/each}
            </ul>
          {/if}
          {#if summary.summary.notGettingText}
            <p>{summary.summary.notGettingText}</p>
          {/if}
          {#if summary.summary.shortfalls.length > 0}
            <h3 id="{uid}-shortfalls">{t('finishSummary.shortfallsHeading')}</h3>
            <ul class="plain" aria-labelledby="{uid}-shortfalls">
              {#each summary.summary.shortfalls as shortfall (shortfall.card.mealtimeId)}
                <li>{shortfall.text}</li>
              {/each}
            </ul>
          {/if}
          <div class="buttons">
            <span class="spacer"></span>
            <button type="button" onclick={() => (summaryOpen = false)}>
              {t('finishSummary.keepShopping')}
            </button>
            <button type="button" class="primary" onclick={confirmFinish}>
              {t('finishSummary.finish')}
            </button>
          </div>
        </div>
      {/if}
    </Sheet>
  {/if}

  <p class="visually-hidden" aria-live="polite" data-testid="find-by-letter-status">
    {announcement}
  </p>
</div>

<svelte:window {onkeydown} />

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

  /* The heading and Share list side by side, wrapping under each other on a narrow phone. */
  .list-heading {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-2) var(--space-3);
  }

  /*
    The two selectors side by side, each half the row (one alone keeps its
    half). Each is at least as wide as its labels, so on a very narrow screen
    they wrap under each other rather than clip.
  */
  .view {
    display: flex;
    flex-wrap: wrap;
    gap: var(--space-2) var(--space-3);
  }

  .view > :global(fieldset) {
    flex: 0 1 calc(50% - var(--space-3) / 2);
    min-inline-size: max-content;
  }

  /* On a very narrow screen, a wrapped selector takes the whole row. */
  .view:has(> :global(:nth-child(2))) > :global(fieldset) {
    flex-grow: 1;
  }

  /*
    Find by letter: the A–Z tab floats over the list, 5.5rem tall and 7.5rem
    above the bottom navigation (FindByLetter.svelte). Room below the page's
    last control at least that high lets anything under the tab, a Got it
    button or Add something else, scroll up clear of it.
  */
  .trip.tab-room {
    padding-block-end: calc(5.5rem + 7.5rem);
  }

  /* A word starting with the filter's letter: underlined, so colour isn't the only cue. */
  .match {
    text-decoration: underline;
    text-decoration-thickness: 0.15em;
    text-underline-offset: 0.2em;
  }

  /* The filter's chip, under the selectors: tap it to clear the letter. */
  .chip {
    align-self: flex-start;
    display: inline-flex;
    align-items: center;
    gap: var(--space-2);
    border-color: var(--color-primary);
    border-radius: var(--radius-full);
    color: var(--color-primary);
    font-weight: var(--font-weight-bold);
  }

  .chip-clear {
    font-weight: var(--font-weight-normal);
  }

  /* A–Z: a line's section, under its name. */
  .where {
    display: block;
    font-size: var(--font-size-sm);
    font-weight: var(--font-weight-normal);
    color: var(--color-text-muted);
  }

  h2 {
    font-size: var(--font-size-xl);
    line-height: var(--line-height-tight);
    margin: 0;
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
    align-items: center;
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

  .name {
    flex: 1;
  }

  button {
    font: inherit;
    cursor: pointer;
    min-block-size: 2.75rem;
    min-inline-size: 2.75rem;
    box-sizing: border-box;
    padding: var(--space-2) var(--space-4);
    border: 1px solid var(--color-border);
    border-radius: var(--radius-md);
    background: var(--color-surface);
    color: var(--color-text);
  }

  button:disabled,
  button[aria-disabled='true'] {
    cursor: not-allowed;
    color: var(--color-text-muted);
  }

  .primary {
    border-color: var(--color-primary);
    background: var(--color-primary);
    color: var(--color-primary-text);
    font-weight: var(--font-weight-bold);
  }

  .status {
    align-self: flex-start;
  }

  .got-it {
    min-block-size: 3rem;
    min-inline-size: 6rem;
    border-color: var(--color-primary);
    color: var(--color-primary);
    font-weight: var(--font-weight-bold);
  }

  .got-it[aria-disabled='true'] {
    border-color: var(--color-border);
  }

  /*
    A line with a box: the box wraps onto its own row under the name, quantity
    and button, the full width of the line, so its phrases have room.
  */
  li:has(> .later-box, > .later-text),
  .recorded:has(> .later-box) {
    flex-wrap: wrap;
    row-gap: var(--space-2);
  }

  .later-box,
  .later-text {
    display: flex;
    flex-direction: column;
    box-sizing: border-box;
    flex: 1 0 100%;
    max-inline-size: 100%;
    font-size: var(--font-size-sm);
    font-weight: var(--font-weight-normal);
    color: var(--color-text-muted);
    overflow-wrap: anywhere;
  }

  .later-box {
    padding: var(--space-1) var(--space-2);
    border: 1px dashed var(--color-text-muted);
    border-radius: var(--radius-sm);
  }

  /*
    A line breaks only between its phrases: a flex line places each phrase whole
    when it fits. Only a phrase wider than the box on its own wraps inside it,
    rather than overflowing.
  */
  .later-line {
    display: flex;
    flex-wrap: wrap;
    column-gap: var(--space-1);
  }

  .phrase {
    min-inline-size: 0;
    max-inline-size: 100%;
  }

  .far {
    color: var(--color-warning);
  }

  /* Some of this trip's stock would be eaten past its keep time: the text says so; the bar adds to it. */
  li.stale {
    border-inline-start: 4px solid var(--color-warning);
    padding-inline-start: var(--space-3);
  }

  .stale-text {
    color: var(--color-warning);
    font-weight: var(--font-weight-bold);
  }

  /* A part-bought line's purchases: a quiet text button under its name, the full width. */
  li:has(> .already) {
    flex-wrap: wrap;
    row-gap: 0;
  }

  .already {
    flex: 1 0 100%;
    padding: 0;
    border: none;
    background: transparent;
    color: var(--color-text-muted);
    font-size: var(--font-size-sm);
    text-align: start;
    text-decoration: underline;
  }

  /* A row only later trips want: shaded, so it reads as not on this list. */
  li.later {
    background: var(--color-surface-shaded);
  }

  /* A line marked not getting: muted, shaded, with a dash in place of a tick. */
  li.not-getting {
    background: var(--color-surface-shaded);
    color: var(--color-text-muted);
  }

  li.not-getting .recorded {
    color: var(--color-text-muted);
  }

  .buy-now {
    min-block-size: 3rem;
    min-inline-size: 6rem;
    border: 1px dashed var(--color-text);
    background: transparent;
    color: var(--color-text);
  }

  .buy-now[aria-disabled='true'] {
    border-color: var(--color-border);
  }

  /* A recorded line is one big target that opens its purchases. */
  .recorded {
    flex: 1;
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-3);
    margin: calc(-1 * var(--space-2));
    padding: var(--space-2);
    border-color: transparent;
    background: transparent;
    text-align: start;
  }

  .got {
    color: var(--color-success);
  }

  .got.muted {
    color: var(--color-text-muted);
  }

  .tick {
    font-weight: var(--font-weight-bold);
  }

  .finished {
    color: var(--color-success);
    font-weight: var(--font-weight-bold);
  }

  .spinner {
    flex: none;
    inline-size: 1rem;
    block-size: 1rem;
    border: 2px solid var(--color-border);
    border-block-start-color: var(--color-primary);
    border-radius: var(--radius-full);
    animation: spin 0.8s linear infinite;
  }

  @media (prefers-reduced-motion: reduce) {
    .spinner {
      animation: none;
    }
  }

  @keyframes spin {
    to {
      transform: rotate(1turn);
    }
  }

  .add {
    align-self: stretch;
  }

  .summary {
    display: flex;
    flex-direction: column;
    gap: var(--space-3);
  }

  .summary h3 {
    font-size: var(--font-size-base);
  }

  .plain {
    border: none;
    padding-inline-start: var(--space-4);
    list-style: disc;
  }

  .plain li {
    display: list-item;
    min-block-size: 0;
    padding: 0;
    border: none;
  }

  .buttons {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--space-3);
  }

  .spacer {
    flex: 1;
  }
</style>
