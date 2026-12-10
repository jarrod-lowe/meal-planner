<script lang="ts">
  import { tick, untrack } from 'svelte';
  import { v7 as uuidv7 } from 'uuid';
  import type { Schemas } from '#lib/api/client.js';
  import { compareIds } from '#lib/engine/events.js';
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
  import { users as appUsers, type Users } from '#lib/stores/users.svelte.js';
  import IngredientPicker from './IngredientPicker.svelte';
  import Sheet from './Sheet.svelte';
  import {
    canStepDown,
    draftFromPurchase,
    hasErrors,
    newPurchaseDraft,
    purchaseErrors,
    purchaseFields,
    stepDown,
    stepUp,
    type PurchaseDraft,
    type PurchaseRequest
  } from './purchase-draft.js';

  type Purchase = Schemas['Purchase'];
  type Line = Extract<PurchaseRequest, { mode: 'line' }>['line'];

  let {
    request = $bindable(null),
    store = appHoliday,
    catalogue = appCatalogue,
    users = appUsers,
    onwrite,
    onclose
  }: {
    /** What to open the sheet for; `null` closes it. The sheet sets it back to `null` when it closes. */
    request?: PurchaseRequest | null;
    store?: HolidayStore;
    catalogue?: CatalogueStore;
    /** Names who recorded each of a line's purchases. */
    users?: Pick<Users, 'nameOf'>;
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
   */
  let view = $state<'pick' | 'form' | 'list'>('form');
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
  let quantityInput = $state<HTMLInputElement>();
  let picker = $state<{ focus: () => void }>();
  let gotMoreButton = $state<HTMLButtonElement>();

  /** The draft as a save would send it: the ingredient and quantity. */
  const sent = (from: PurchaseDraft) =>
    JSON.stringify({ ingredientId: from.ingredientId, quantity: from.quantity });

  /** Starts the form on `from`, which then isn't an edit. */
  function begin(from: PurchaseDraft) {
    draft = from;
    initial = sent(from);
  }

  /**
   * Whether leaving would lose edits: only in the form, since the list's own
   * buttons save at once. Save closes the sheet at once (the write is
   * optimistic), so a save in flight needs no special case.
   */
  const unsaved = $derived(view !== 'list' && sent(draft) !== initial);

  function startNew(ingredientId: string | null, line?: Line) {
    id = uuidv7();
    editing = undefined;
    submitted = false;
    begin(newPurchaseDraft(ingredientId, line));
    view = ingredientId === null ? 'pick' : 'form';
  }

  function startEdit(purchase: Purchase) {
    id = purchase.id;
    tripId = purchase.tripId;
    editing = purchase;
    submitted = false;
    begin(draftFromPurchase(purchase));
    view = 'form';
  }

  /** Puts focus where the view starts: the picker, or the quantity. The list keeps the dialog's own. */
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
      pickable = false;
      startEdit(found);
    } else if (next.mode === 'line') {
      tripId = next.tripId;
      lineFor = { ingredientId: next.ingredientId, line: next.line };
      pickable = false;
      editing = undefined;
      begin(newPurchaseDraft(next.ingredientId, next.line));
      view = 'list';
    } else {
      tripId = next.tripId;
      lineFor = undefined;
      pickable = next.ingredientId === null;
      startNew(next.ingredientId, next.line);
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
    return t(editing ? 'purchase.sheet.editTitle' : 'purchase.sheet.title', { ingredient: label });
  });
  /** Shown once Save is tried, then kept up to date as the quantity changes. */
  const errors = $derived(submitted ? purchaseErrors(draft) : {});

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
  {:else}
    <form novalidate onsubmit={save}>
      {#if pickable && !editing}
        <button type="button" class="change" onclick={changeIngredient}>
          {t('purchase.sheet.changeIngredient')}
        </button>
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
              errors.quantity && fieldId('quantity-error')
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
      </div>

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
</style>
