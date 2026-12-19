<script lang="ts">
  import { tick, untrack } from 'svelte';
  import { v7 as uuidv7 } from 'uuid';
  import type { Schemas } from '#lib/api/client.js';
  import { compareIds } from '#lib/engine/events.js';
  import { EPSILON, type LocalDateTime } from '#lib/engine/index.js';
  import { engineCatalogue, engineFacts } from '#lib/engine/inputs.js';
  import { formatQuantity } from '#lib/format/quantity.js';
  import { t } from '#lib/i18n/en.js';
  import {
    catalogue as appCatalogue,
    type CatalogueStore,
    type Ingredient
  } from '#lib/stores/catalogue.svelte.js';
  import {
    holiday as appHoliday,
    type HolidayStore,
    type Mutation
  } from '#lib/stores/holiday.svelte.js';
  import { now as appNow } from '#lib/stores/now.svelte.js';
  import { users as appUsers, type Users } from '#lib/stores/users.svelte.js';
  import type { TripStale } from '#lib/plan/freshness.js';
  import {
    laterNeedLabel,
    laterNeeds,
    staleByText,
    type LaterNeed
  } from '#lib/plan/later-needs.js';
  import { notGettingCost } from './not-getting-cost.js';
  import IngredientPicker from './IngredientPicker.svelte';
  import Sheet from './Sheet.svelte';
  import {
    canMarkNotGetting,
    canStepDown,
    draftFromPurchase,
    hasErrors,
    matchingPick,
    newPurchaseDraft,
    planWithPurchase,
    purchaseErrors,
    purchaseFields,
    quantityPicks,
    staleIfBought,
    stepDown,
    stepUp,
    type PurchaseDraft,
    type PurchaseRequest,
    type QuantityPick
  } from './purchase-draft.js';

  type Purchase = Schemas['Purchase'];
  type Line = Extract<PurchaseRequest, { mode: 'line' }>['line'];

  let {
    request = $bindable(null),
    store = appHoliday,
    catalogue = appCatalogue,
    users = appUsers,
    now = appNow,
    onwrite,
    onclose
  }: {
    /** What to open the sheet for; `null` closes it. The sheet sets it back to `null` when it closes. */
    request?: PurchaseRequest | null;
    store?: HolidayStore;
    catalogue?: CatalogueStore;
    /** Names who recorded each of a line's purchases. */
    users?: Pick<Users, 'nameOf'>;
    /** Holiday-local now, for planning with the draft purchase to show what later trips will still need. */
    now?: { readonly current: LocalDateTime | null };
    /** Each write the sheet starts, by ingredient, so the page can show it pending. */
    onwrite?: (ingredientId: string, write: Promise<unknown>) => void;
    /** The sheet has closed and given focus back, for a page whose opener may have been replaced. */
    onclose?: () => void;
  } = $props();

  const uid = $props.id();
  const fieldId = (name: string) => `${uid}-${name}`;

  /** The request the sheet was last opened for, so a new one reseeds it. */
  let shownFor: PurchaseRequest | null = null;
  /** Whether the sheet is shown: set once it's seeded for a request. */
  let open = $state(false);

  /**
   * - `pick`: choosing something else to record
   * - `form`: the quantity of a new or stored purchase
   * - `list`: a recorded line's purchases
   * - `notGetting`: a line marked not getting, to undo it
   */
  let view = $state<'pick' | 'form' | 'list' | 'notGetting'>('form');
  let id = $state('');
  let tripId = $state('');
  /** The stored purchase being edited, as it was when the sheet opened. */
  let editing = $state.raw<Purchase | undefined>();
  let draft = $state<PurchaseDraft>(newPurchaseDraft(null));
  /** The draft as the sheet opened, or as Got more or Edit began it, to tell an edit from none. */
  let initial = $state('');
  let submitted = $state(false);
  /** Opened for something else, so the ingredient can be changed. */
  let pickable = $state(false);
  /** The recorded line the list is for, for Got more. */
  let lineFor = $state.raw<{ ingredientId: string; line: Line } | undefined>();
  /**
   * The line Got it opened the sheet for, when some of it is still to get on
   * a planned trip: the form then offers **Not getting it**.
   */
  let markable = $state.raw<Line | undefined>();
  /** The marked line the `notGetting` view is for. */
  let markedLine = $state.raw<Line | undefined>();
  /**
   * What later trips want, when Got it or Buy now opened the sheet: the
   * quantity picks and the "will still need" lines come from it.
   */
  let laterFor = $state.raw<
    { later: readonly LaterNeed[]; line: Line | undefined; buyNow: boolean } | undefined
  >();
  /** The quantity Other amount was picked at, so it stays picked while that quantity does. */
  let otherAt = $state<number | null | undefined>();
  let quantityInput = $state<HTMLInputElement>();
  let picker = $state<{ focus: () => void }>();
  let gotMoreButton = $state<HTMLButtonElement>();

  /** The draft as a save would send it: the ingredient and quantity. */
  const sent = (from: PurchaseDraft) =>
    JSON.stringify({ ingredientId: from.ingredientId, quantity: from.quantity });

  /** Starts the form on `from`, which then isn't an edit. */
  function begin(from: PurchaseDraft) {
    draft = from;
    otherAt = undefined;
    initial = sent(from);
  }

  /**
   * Whether leaving would lose edits: only in the form (or the picker), since the list's own
   * buttons save at once. Save closes the sheet at once (the write is
   * optimistic), so a save in flight needs no special case.
   */
  const unsaved = $derived((view === 'form' || view === 'pick') && sent(draft) !== initial);

  function startNew(ingredientId: string | null, line?: Line, later?: readonly LaterNeed[]) {
    id = uuidv7();
    editing = undefined;
    submitted = false;
    begin(newPurchaseDraft(ingredientId, line, later));
    view = ingredientId === null ? 'pick' : 'form';
  }

  function startEdit(purchase: Purchase) {
    laterFor = undefined;
    id = purchase.id;
    tripId = purchase.tripId;
    editing = purchase;
    submitted = false;
    begin(draftFromPurchase(purchase));
    view = 'form';
  }

  /** Puts focus where the view starts: the picker, or the quantity. The list and the
   * `notGetting` view keep the dialog's own.
   */
  function focusView() {
    void tick().then(() => {
      if (view === 'pick') picker?.focus();
      else if (view === 'form') quantityInput?.focus();
    });
  }

  /** Seeds the sheet for `next`; false if there's nothing to open (an unknown purchase). */
  function seed(next: PurchaseRequest): boolean {
    if (next.mode === 'edit') {
      const found = store.facts?.stockChanges.find((change) => change.id === next.purchaseId);
      if (!found || found.kind !== 'purchase') return false;
      lineFor = undefined;
      markable = undefined;
      markedLine = undefined;
      pickable = false;
      startEdit(found);
    } else if (next.mode === 'line') {
      tripId = next.tripId;
      lineFor = { ingredientId: next.ingredientId, line: next.line };
      laterFor = undefined;
      markable = undefined;
      markedLine = undefined;
      pickable = false;
      editing = undefined;
      begin(newPurchaseDraft(next.ingredientId, next.line));
      view = 'list';
    } else if (next.mode === 'notGetting') {
      tripId = next.tripId;
      lineFor = undefined;
      laterFor = undefined;
      pickable = false;
      editing = undefined;
      markable = undefined;
      markedLine = next.line;
      begin(newPurchaseDraft(next.ingredientId, next.line));
      view = 'notGetting';
    } else {
      tripId = next.tripId;
      lineFor = undefined;
      pickable = next.ingredientId === null;
      const later = next.later ?? [];
      laterFor =
        later.length > 0 ? { later, line: next.line, buyNow: next.buyNow ?? false } : undefined;
      markedLine = undefined;
      markable =
        next.ingredientId !== null &&
        next.line &&
        !next.buyNow &&
        store.facts?.trips.find((trip) => trip.id === next.tripId)?.status === 'planned' &&
        canMarkNotGetting(next.line)
          ? next.line
          : undefined;
      startNew(next.ingredientId, next.line, laterFor?.later);
    }
    return true;
  }

  // Seed the sheet for each new request, then show it. A new request while
  // it's open reseeds it; an unknown purchase is dropped without opening.
  $effect.pre(() => {
    const next = request;
    untrack(() => {
      if (next && next !== shownFor) {
        if (!seed(next)) {
          request = null;
          return;
        }
        shownFor = next;
        open = true;
        focusView();
      } else if (!next) open = false;
    });
  });

  /** The sheet has closed (Escape, Cancel, Save or Remove) and given focus back. */
  function closed() {
    request = null;
    shownFor = null;
    onclose?.();
  }

  const ingredientById = (ingredientId: string | null) =>
    ingredientId === null
      ? undefined
      : catalogue.ingredients.find((item) => item.id === ingredientId);
  const ingredient = $derived(ingredientById(draft.ingredientId));
  const label = $derived(ingredient?.name ?? t('purchase.sheet.unknownIngredient'));
  const title = $derived.by(() => {
    if (view === 'pick') return t('purchase.sheet.somethingElseTitle');
    if (view === 'list') return t('purchase.sheet.lineTitle', { ingredient: label });
    if (view === 'notGetting') return t('purchase.sheet.notGettingTitle', { ingredient: label });
    if (editing) return t('purchase.sheet.editTitle', { ingredient: label });
    if (laterFor?.buyNow) return t('purchase.sheet.buyNowTitle', { ingredient: label });
    return t('purchase.sheet.title', { ingredient: label });
  });
  /** Shown once Save is tried, then kept up to date as the quantity changes. */
  const errors = $derived(submitted ? purchaseErrors(draft) : {});

  /** "2 l", in the display format with the ingredient's unit. */
  const quantityText = (quantity: number) =>
    t('trip.quantity', { quantity: formatQuantity(quantity), unit: ingredient?.unit ?? '' });

  /** This trip's time, for the later trips' day labels. */
  const thisAt = $derived(store.facts?.trips.find((trip) => trip.id === tripId)?.at);
  /** Its day, and for an ingredient with a keep time no 7-day cue: the picks say what would go off. */
  const dayLabel = (need: LaterNeed) => laterNeedLabel(thisAt ?? need.trip.at, need);

  /** This trip only, then running totals adding each later trip; empty without later needs. */
  const picks = $derived(laterFor ? quantityPicks(laterFor.later, laterFor.line) : []);
  /** The pick the quantity matches, or -1 for Other amount (also while it's picked at this quantity). */
  const selected = $derived(
    otherAt !== undefined && otherAt === draft.quantity ? -1 : matchingPick(picks, draft.quantity)
  );

  function choose(pick: QuantityPick) {
    draft.quantity = pick.quantity;
    otherAt = undefined;
  }

  /** Leaves the quantity as it is, for typing another. Focus stays, so arrow keys still move through the picks. */
  function chooseOther() {
    otherAt = draft.quantity;
  }

  /** The engine's inputs, for planning with a draft; undefined until they're loaded. */
  const inputs = $derived.by(() => {
    const facts = store.facts;
    const at = now.current;
    if (!facts || at === null || catalogue.status !== 'ready') return undefined;
    return { facts: engineFacts(facts), catalogue: engineCatalogue(catalogue), at };
  });

  /** The draft's quantity, when it's one a save would send. */
  const validQuantity = $derived.by(() => {
    const quantity = draft.quantity;
    return quantity !== null && Number.isFinite(quantity) && quantity > 0 ? quantity : null;
  });

  /** The ingredient's keep time, when it has one: then the sheet says what would go off. */
  const keepsDays = $derived(ingredient?.keepsDays);

  /**
   * The plan run with the draft as a purchase on this trip, for a new purchase
   * with later needs or a keep time; while the quantity isn't valid, the
   * current plan.
   */
  const draftPlan = $derived.by(() => {
    const ingredientId = draft.ingredientId;
    if (view !== 'form' || editing || !inputs || ingredientId === null) return undefined;
    if (!laterFor && keepsDays === undefined) return undefined;
    return planWithPurchase(
      inputs.facts,
      inputs.catalogue,
      inputs.at,
      validQuantity === null ? null : { id, tripId, ingredientId, quantity: validQuantity }
    );
  });

  /**
   * What each later trip will still need with the draft bought, from
   * `draftPlan`; before the plan can run, the current figures.
   */
  const stillNeed = $derived.by(() => {
    if (!laterFor || view !== 'form') return [];
    const later = laterFor.later;
    const ingredientId = draft.ingredientId;
    if (!draftPlan || ingredientId === null) {
      return later.map((need) => ({ need, quantity: need.quantity }));
    }
    const needs = laterNeeds(draftPlan, store.facts?.trips ?? [], tripId).get(ingredientId) ?? [];
    return later.map((need) => ({
      need,
      quantity: needs.find((left) => left.trip.id === need.trip.id)?.quantity ?? 0
    }));
  });

  /** "3 l would be past its 4 days by Thu", for what of this trip's stock would be eaten stale. */
  const staleText = (stale: TripStale | undefined) =>
    stale && thisAt && keepsDays !== undefined
      ? staleByText(thisAt, stale, ingredient?.unit ?? '', keepsDays)
      : undefined;

  /**
   * Under the quantity: what of the typed amount would go off. Its own run,
   * not `draftPlan`, so the trip's batch is what's recorded plus the draft,
   * not the whole list a planned trip assumes.
   */
  const typedStale = $derived.by(() => {
    const ingredientId = draft.ingredientId;
    if (!draftPlan || !inputs || validQuantity === null || ingredientId === null) return undefined;
    if (keepsDays === undefined) return undefined;
    return staleText(
      staleIfBought(inputs.facts, inputs.catalogue, inputs.at, {
        id,
        tripId,
        ingredientId,
        quantity: validQuantity
      })
    );
  });

  /** For each pick, what of it would go off: one engine run per pick, only with a keep time. */
  const pickStale = $derived.by(() => {
    const ingredientId = draft.ingredientId;
    if (keepsDays === undefined || !inputs || ingredientId === null) return [];
    return picks.map((pick) =>
      staleText(
        staleIfBought(inputs.facts, inputs.catalogue, inputs.at, {
          id,
          tripId,
          ingredientId,
          quantity: pick.quantity
        })
      )
    );
  });

  /** Whether the form offers **Not getting it** (or **the rest**). */
  const offersNotGetting = $derived(view === 'form' && !editing && markable !== undefined);

  /**
   * Under **Not getting it**: which meals not getting it would leave short,
   * from planning with the mark added; undefined until the plan can run.
   */
  const notGettingCostText = $derived.by(() => {
    const ingredientId = draft.ingredientId;
    if (!offersNotGetting || !inputs || ingredientId === null) return undefined;
    return notGettingCost(inputs.facts, inputs.catalogue, inputs.at, tripId, ingredientId).text;
  });

  /** "Not getting it on this trip.", or "Got 1 of 2 loaf; not getting the rest on this trip." */
  const notGettingText = $derived.by(() => {
    if (!markedLine) return '';
    if (markedLine.recordedQuantity <= EPSILON) return t('purchase.sheet.notGettingIt');
    return t('purchase.sheet.notGettingTheRest', {
      recorded: formatQuantity(markedLine.recordedQuantity),
      quantity: formatQuantity(markedLine.listQuantity),
      unit: ingredient?.unit ?? ''
    });
  });

  /** The recorded line's purchases on this trip, in creation order. */
  const linePurchases = $derived.by(() => {
    if (!lineFor) return [];
    const { ingredientId } = lineFor;
    return (store.facts?.stockChanges ?? [])
      .filter(
        (change): change is Purchase =>
          change.kind === 'purchase' &&
          change.tripId === tripId &&
          change.ingredientId === ingredientId
      )
      .sort((a, b) => compareIds(a.id, b.id));
  });

  /** The words for one of the line's purchases: its quantity, unit and who recorded it. */
  function purchaseParams(purchase: Purchase) {
    return {
      quantity: formatQuantity(purchase.quantity),
      unit: ingredient?.unit ?? '',
      name: users.nameOf(purchase.updatedBy) ?? t('purchase.sheet.someone')
    };
  }

  function describedBy(...ids: (string | false | undefined)[]): string | undefined {
    const present = ids.filter(Boolean);
    return present.length > 0 ? present.join(' ') : undefined;
  }

  function write(ingredientId: string, mutation: Mutation) {
    // Optimistic: the line moves at once, and a failure rolls back with a toast.
    const pending = store.mutate(mutation);
    onwrite?.(ingredientId, pending);
  }

  function save(event: SubmitEvent) {
    event.preventDefault();
    submitted = true;
    if (hasErrors(purchaseErrors(draft))) {
      quantityInput?.focus();
      return;
    }
    const fields = purchaseFields(draft, tripId);
    write(fields.ingredientId, {
      kind: 'stockChanges',
      id,
      fields,
      label,
      ...(editing ? { expectedVersion: editing.version } : {})
    });
    request = null;
  }

  function remove() {
    write(draft.ingredientId ?? '', { kind: 'stockChanges', id, remove: true, label });
    request = null;
  }

  /** Marks the line not getting on this trip: one `notGetting` change, with no confirm. */
  function markNotGetting() {
    const ingredientId = draft.ingredientId;
    if (ingredientId === null) return;
    write(ingredientId, {
      kind: 'stockChanges',
      id: uuidv7(),
      fields: { kind: 'notGetting', tripId, ingredientId },
      label
    });
    request = null;
  }

  /** Undoes the mark: deletes every `notGetting` change for this trip and ingredient, duplicates too. */
  function getAfterAll() {
    const ingredientId = draft.ingredientId;
    const marks = (store.facts?.stockChanges ?? []).filter(
      (change) =>
        change.kind === 'notGetting' &&
        change.tripId === tripId &&
        change.ingredientId === ingredientId
    );
    for (const mark of marks) {
      write(mark.ingredientId, { kind: 'stockChanges', id: mark.id, remove: true, label });
    }
    request = null;
  }

  /**
   * Removes one of the line's purchases; the sheet closes once none are left.
   * Otherwise focus moves to the next row's Remove (or the one before), as this one goes.
   */
  function removeFromList(purchase: Purchase) {
    const index = linePurchases.indexOf(purchase);
    const last = linePurchases.length <= 1;
    const neighbour = linePurchases[index + 1] ?? linePurchases[index - 1];
    write(purchase.ingredientId, {
      kind: 'stockChanges',
      id: purchase.id,
      remove: true,
      label
    });
    if (last) request = null;
    else void focusRemove(neighbour);
  }

  const removeId = (purchase: Purchase) => fieldId(`remove-${purchase.id}`);

  async function focusRemove(purchase: Purchase | undefined) {
    await tick();
    const target = purchase && document.getElementById(removeId(purchase));
    (target ?? gotMoreButton)?.focus();
  }

  function pick(picked: Ingredient) {
    draft.ingredientId = picked.id;
    view = 'form';
    focusView();
  }

  function changeIngredient() {
    draft.ingredientId = null;
    view = 'pick';
    focusView();
  }

  function editFromList(purchase: Purchase) {
    startEdit(purchase);
    focusView();
  }

  /** Prefills with what's left after the line's current purchases, so a removal since opening counts. */
  function gotMore() {
    if (!lineFor) return;
    const recordedQuantity = linePurchases.reduce((sum, purchase) => sum + purchase.quantity, 0);
    startNew(lineFor.ingredientId, { listQuantity: lineFor.line.listQuantity, recordedQuantity });
    focusView();
  }
</script>

<Sheet
  bind:open
  {title}
  {unsaved}
  unsavedMessage={t('purchase.sheet.leaveMessage')}
  onclose={closed}
>
  {#if view === 'pick'}
    <div class="pick">
      <IngredientPicker
        bind:this={picker}
        store={catalogue}
        label={t('purchase.sheet.ingredient')}
        onselect={pick}
      />
      <div class="buttons">
        <span class="spacer"></span>
        <button type="button" onclick={() => (request = null)}>{t('purchase.sheet.cancel')}</button>
      </div>
    </div>
  {:else if view === 'list'}
    <div class="pick">
      <ul aria-label={t('purchase.sheet.purchases')}>
        {#each linePurchases as purchase (purchase.id)}
          {@const params = purchaseParams(purchase)}
          <li>
            <span class="recorded">{t('purchase.sheet.recordedBy', params)}</span>
            <span class="actions">
              <button
                type="button"
                aria-label={t('purchase.sheet.editPurchase', params)}
                onclick={() => editFromList(purchase)}
              >
                {t('purchase.sheet.edit')}
              </button>
              <button
                id={removeId(purchase)}
                type="button"
                class="danger"
                aria-label={t('purchase.sheet.removePurchase', params)}
                onclick={() => removeFromList(purchase)}
              >
                {t('purchase.sheet.remove')}
              </button>
            </span>
          </li>
        {/each}
      </ul>
      <div class="buttons">
        <span class="spacer"></span>
        <button type="button" onclick={() => (request = null)}>{t('purchase.sheet.close')}</button>
        <button type="button" class="primary" bind:this={gotMoreButton} onclick={gotMore}>
          {t('purchase.sheet.gotMore')}
        </button>
      </div>
    </div>
  {:else if view === 'notGetting'}
    <div class="pick">
      <p>{notGettingText}</p>
      <div class="buttons">
        <span class="spacer"></span>
        <button type="button" onclick={() => (request = null)}>{t('purchase.sheet.close')}</button>
        <button type="button" class="outlined" onclick={getAfterAll}>
          {t('purchase.sheet.getAfterAll')}
        </button>
      </div>
    </div>
  {:else}
    <form novalidate onsubmit={save}>
      {#if pickable && !editing}
        <button type="button" class="change" onclick={changeIngredient}>
          {t('purchase.sheet.changeIngredient')}
        </button>
      {/if}
      {#if picks.length > 0}
        <fieldset class="picks">
          <legend>{t('purchase.sheet.howMuch')}</legend>
          {#each picks as pick, index (index)}
            <label class="option">
              <input
                type="radio"
                name={fieldId('pick')}
                checked={selected === index}
                onchange={() => choose(pick)}
              />
              <span>
                {#if pick.need}
                  {@const label = dayLabel(pick.need)}
                  {t('purchase.sheet.alsoFor', {
                    quantity: quantityText(pick.quantity),
                    day: label.day
                  })}
                  {#if label.distance}
                    <span class="far">{label.distance}</span>
                  {/if}
                {:else}
                  {t('purchase.sheet.thisTripOnly', { quantity: quantityText(pick.quantity) })}
                {/if}
                {#if pickStale[index]}
                  <span class="off">{pickStale[index]}</span>
                {/if}
              </span>
            </label>
          {/each}
          <label class="option">
            <input
              type="radio"
              name={fieldId('pick')}
              checked={selected === -1}
              onchange={chooseOther}
            />
            <span>{t('purchase.sheet.otherAmount')}</span>
          </label>
        </fieldset>
      {/if}
      <div class="field">
        <label for={fieldId('quantity')}>{t('purchase.sheet.quantity')}</label>
        <div class="quantity">
          <button
            type="button"
            class="step"
            aria-label={t('purchase.sheet.less')}
            aria-controls={fieldId('quantity')}
            disabled={!canStepDown(draft.quantity)}
            onclick={() => (draft.quantity = stepDown(draft.quantity))}
          >
            <span aria-hidden="true">−</span>
          </button>
          <input
            id={fieldId('quantity')}
            bind:this={quantityInput}
            type="number"
            inputmode="decimal"
            min="0"
            step="any"
            bind:value={draft.quantity}
            aria-invalid={errors.quantity ? true : undefined}
            aria-describedby={describedBy(
              ingredient && fieldId('unit'),
              errors.quantity && fieldId('quantity-error'),
              typedStale && fieldId('stale')
            )}
          />
          <button
            type="button"
            class="step"
            aria-label={t('purchase.sheet.more')}
            aria-controls={fieldId('quantity')}
            onclick={() => (draft.quantity = stepUp(draft.quantity))}
          >
            <span aria-hidden="true">+</span>
          </button>
          {#if ingredient}
            <span id={fieldId('unit')} class="unit">{ingredient.unit}</span>
          {/if}
        </div>
        {#if errors.quantity}
          <p id={fieldId('quantity-error')} class="error">
            {t(`purchase.sheet.errors.${errors.quantity}`)}
          </p>
        {/if}
        {#if typedStale}
          <p id={fieldId('stale')} class="off">{typedStale}</p>
        {/if}
      </div>

      {#if stillNeed.length > 0}
        <div class="still-need">
          {#each stillNeed as { need, quantity } (need.trip.id)}
            {@const label = dayLabel(need)}
            <p>
              {t('purchase.sheet.stillNeedTrip', {
                trip: need.trip.name,
                day: label.day
              })}{#if label.distance}<span class="far">
                  {t('later.distance', { distance: label.distance })}
                </span>{/if}{t('purchase.sheet.stillNeed', { quantity: quantityText(quantity) })}
            </p>
          {/each}
        </div>
      {/if}

      <div class="buttons">
        {#if editing}
          <button type="button" class="danger" onclick={remove}>
            {t('purchase.sheet.remove')}
          </button>
        {/if}
        <span class="spacer"></span>
        <button type="button" onclick={() => (request = null)}>{t('purchase.sheet.cancel')}</button>
        <button type="submit" class="primary">{t('purchase.sheet.save')}</button>
      </div>

      {#if offersNotGetting && markable}
        <div class="not-getting">
          <button
            type="button"
            aria-describedby={notGettingCostText ? fieldId('cost') : undefined}
            onclick={markNotGetting}
          >
            {markable.recordedQuantity > EPSILON
              ? t('purchase.sheet.notGettingRest')
              : t('purchase.sheet.notGetting')}
          </button>
          {#if notGettingCostText}
            <p id={fieldId('cost')} class="cost">{notGettingCostText}</p>
          {/if}
        </div>
      {/if}
    </form>
  {/if}
</Sheet>

<style>
  form {
    display: flex;
    flex-direction: column;
    gap: var(--space-4);
  }

  .field {
    display: flex;
    flex-direction: column;
    gap: var(--space-1);
    min-inline-size: 0;
  }

  label {
    font-weight: var(--font-weight-bold);
  }

  .quantity {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--space-2);
  }

  .unit {
    color: var(--color-text-muted);
  }

  input {
    box-sizing: border-box;
    inline-size: 6rem;
    min-block-size: 2.75rem;
    font: inherit;
    text-align: center;
    color: var(--color-text);
    background: var(--color-surface);
    border: 1px solid var(--color-border);
    border-radius: var(--radius-md);
    padding: var(--space-2) var(--space-3);
  }

  [aria-invalid='true'] {
    border-color: var(--color-danger);
  }

  p {
    margin: 0;
  }

  .error {
    color: var(--color-danger);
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

  button:disabled {
    cursor: not-allowed;
    color: var(--color-text-muted);
  }

  .step {
    padding: var(--space-2);
    font-size: var(--font-size-lg);
    font-weight: var(--font-weight-bold);
  }

  .primary {
    border-color: var(--color-primary);
    background: var(--color-primary);
    color: var(--color-primary-text);
    font-weight: var(--font-weight-bold);
  }

  .danger {
    border-color: var(--color-danger);
    color: var(--color-danger);
  }

  /* Get it after all: the sheet's action, outlined in the primary colour. */
  .outlined {
    border-color: var(--color-primary);
    color: var(--color-primary);
    font-weight: var(--font-weight-bold);
  }

  /* Not getting it: under Save and a divider, a secondary button with its cost under it. */
  .not-getting {
    display: flex;
    flex-direction: column;
    gap: var(--space-2);
    padding-block-start: var(--space-4);
    border-block-start: 1px solid var(--color-border);
  }

  .cost {
    color: var(--color-text-muted);
    font-size: var(--font-size-sm);
  }

  .pick {
    display: flex;
    flex-direction: column;
    gap: var(--space-4);
  }

  ul {
    list-style: none;
    margin: 0;
    padding: 0;
    border-block-start: 1px solid var(--color-border);
  }

  li {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-2);
    padding-block: var(--space-2);
    border-block-end: 1px solid var(--color-border);
  }

  .recorded {
    overflow-wrap: anywhere;
  }

  .actions {
    display: flex;
    gap: var(--space-2);
  }

  .change {
    align-self: flex-start;
  }

  /* The quantity picks: one per line, each a full-width target. */
  .picks {
    display: flex;
    flex-direction: column;
    margin: 0;
    padding: 0;
    border: none;
    min-inline-size: 0;
  }

  legend {
    font-weight: var(--font-weight-bold);
    padding: 0;
    margin-block-end: var(--space-1);
  }

  .option {
    display: flex;
    align-items: center;
    gap: var(--space-3);
    min-block-size: 2.75rem;
    font-weight: var(--font-weight-normal);
    cursor: pointer;
  }

  .option input {
    inline-size: 1.25rem;
    block-size: 1.25rem;
    min-block-size: 0;
    margin: 0;
    padding: 0;
    flex: none;
    accent-color: var(--color-primary);
  }

  .far {
    color: var(--color-warning);
    white-space: nowrap;
  }

  /* What would be eaten past its keep time: on its own line, in words; the colour only adds to it. */
  .off {
    display: block;
    color: var(--color-warning);
    font-weight: var(--font-weight-bold);
  }

  .still-need {
    display: flex;
    flex-direction: column;
    gap: var(--space-1);
    color: var(--color-text-muted);
  }
</style>
