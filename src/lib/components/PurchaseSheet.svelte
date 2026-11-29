<script lang="ts">
  import { tick, untrack } from 'svelte';
  import { v7 as uuidv7 } from 'uuid';
  import type { Schemas } from '#lib/api/client.js';
  import { t } from '#lib/i18n/en.js';
  import { catalogue as appCatalogue, type CatalogueStore } from '#lib/stores/catalogue.svelte.js';
  import { holiday as appHoliday, type HolidayStore } from '#lib/stores/holiday.svelte.js';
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

  let {
    request = $bindable(null),
    store = appHoliday,
    catalogue = appCatalogue
  }: {
    /** What to open the sheet for; `null` closes it. The sheet sets it back to `null` when it closes. */
    request?: PurchaseRequest | null;
    store?: HolidayStore;
    catalogue?: CatalogueStore;
  } = $props();

  const uid = $props.id();
  const fieldId = (name: string) => `${uid}-${name}`;

  /** The request the sheet was last opened for, so a new one reseeds it. */
  let shownFor: PurchaseRequest | null = null;
  /** Whether the sheet is shown: set once it's seeded for a request. */
  let open = $state(false);

  let id = $state('');
  let tripId = $state('');
  /** The stored purchase being edited, as it was when the sheet opened. */
  let editing = $state.raw<Schemas['Purchase'] | undefined>();
  let draft = $state<PurchaseDraft>(newPurchaseDraft(null));
  let submitted = $state(false);
  let quantityInput = $state<HTMLInputElement>();

  /** Seeds the draft for `next`; false if there's nothing to open (an unknown purchase). */
  function seed(next: PurchaseRequest): boolean {
    submitted = false;
    if (next.mode === 'edit') {
      const found = store.facts?.stockChanges.find((change) => change.id === next.purchaseId);
      if (!found || found.kind !== 'purchase') return false;
      id = found.id;
      tripId = found.tripId;
      editing = found;
      draft = draftFromPurchase(found);
    } else {
      id = uuidv7();
      tripId = next.tripId;
      editing = undefined;
      draft = newPurchaseDraft(next.ingredientId, next.line);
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
        void tick().then(() => quantityInput?.focus());
      } else if (!next) open = false;
    });
  });

  /** The sheet has closed (Escape, Cancel, Save or Remove) and given focus back. */
  function closed() {
    request = null;
    shownFor = null;
  }

  const ingredient = $derived(
    draft.ingredientId === null
      ? undefined
      : catalogue.ingredients.find((item) => item.id === draft.ingredientId)
  );
  const label = $derived(ingredient?.name ?? t('purchase.sheet.unknownIngredient'));
  const title = $derived(
    t(editing ? 'purchase.sheet.editTitle' : 'purchase.sheet.title', { ingredient: label })
  );
  /** Shown once Save is tried, then kept up to date as the quantity changes. */
  const errors = $derived(submitted ? purchaseErrors(draft) : {});

  function describedBy(...ids: (string | false | undefined)[]): string | undefined {
    const present = ids.filter(Boolean);
    return present.length > 0 ? present.join(' ') : undefined;
  }

  function save(event: SubmitEvent) {
    event.preventDefault();
    submitted = true;
    if (hasErrors(purchaseErrors(draft))) {
      quantityInput?.focus();
      return;
    }
    // Optimistic: the line moves at once, and a failure rolls back with a toast.
    void store.mutate({
      kind: 'stockChanges',
      id,
      fields: purchaseFields(draft, tripId),
      label,
      ...(editing ? { expectedVersion: editing.version } : {})
    });
    request = null;
  }

  function remove() {
    void store.mutate({ kind: 'stockChanges', id, remove: true, label });
    request = null;
  }
</script>

<Sheet bind:open {title} onclose={closed}>
  <form novalidate onsubmit={save}>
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
</style>
