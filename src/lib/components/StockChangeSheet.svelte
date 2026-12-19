<script lang="ts">
  import { tick, untrack } from 'svelte';
  import { v7 as uuidv7 } from 'uuid';
  import type { Schemas } from '#lib/api/client.js';
  import { EPSILON, plan, type LocalDateTime } from '#lib/engine/index.js';
  import { formatQuantity } from '#lib/format/quantity.js';
  import { t } from '#lib/i18n/en.js';
  import {
    catalogue as appCatalogue,
    type CatalogueStore,
    type Ingredient
  } from '#lib/stores/catalogue.svelte.js';
  import { holiday as appHoliday, type HolidayStore } from '#lib/stores/holiday.svelte.js';
  import { now as appNow } from '#lib/stores/now.svelte.js';
  import { engineCatalogue, engineFacts } from '#lib/engine/inputs.js';
  import ConfirmDialog from './ConfirmDialog.svelte';
  import IngredientPicker from './IngredientPicker.svelte';
  import Sheet from './Sheet.svelte';
  import {
    draftAt,
    draftFromChange,
    hasErrors,
    newDraft,
    stockBefore,
    stockChangeErrors,
    stockChangeFields,
    type SheetRequest,
    type StockChangeDraft
  } from './stock-change-draft.js';

  let {
    request = $bindable(null),
    store = appHoliday,
    catalogue = appCatalogue,
    now = appNow,
    onclose
  }: {
    /** What to open the sheet for; `null` closes it. The sheet sets it back to `null` when it closes. */
    request?: SheetRequest | null;
    store?: HolidayStore;
    catalogue?: CatalogueStore;
    now?: { readonly current: LocalDateTime | null };
    /** The sheet has closed and given focus back, for a page whose opener may have gone. */
    onclose?: () => void;
  } = $props();

  const uid = $props.id();
  const fieldId = (name: string) => `${uid}-${name}`;

  const facts = $derived(store.facts);
  const ingredientsById = $derived(new Map(catalogue.ingredients.map((item) => [item.id, item])));

  /** The request the sheet was last opened for, so a new one reseeds it. */
  let shownFor: SheetRequest | null = null;
  /** Whether the sheet is shown: set once it's seeded for a request. */
  let open = $state(false);

  let id = $state('');
  /** The stored change being edited, as it was when the sheet opened. */
  let editing = $state.raw<Schemas['ManualStockChange'] | undefined>();
  let draft = $state<StockChangeDraft>(newDraft('add', ''));
  /** Holiday-local now when the sheet opened; it doesn't tick while open. */
  let openedAt = $state<LocalDateTime>('');
  /** What a save would have sent when the sheet opened, to tell an edit from none. */
  let initial = $state('');
  let submitted = $state(false);
  let changingIngredient = $state(false);
  let confirmingDelete = $state(false);
  let picker = $state<{ focus(): void }>();
  let quantityInput = $state<HTMLInputElement>();

  /** Seeds the draft for `next`; false if there's nothing to open (an unknown change). */
  function seed(next: SheetRequest): boolean {
    const at = now.current ?? `${facts?.holiday.startDate ?? ''}T00:00`;
    openedAt = at;
    submitted = false;
    changingIngredient = false;
    confirmingDelete = false;
    if (next.mode === 'edit') {
      // A purchase or not getting change isn't edited here (PHASE_8): it opens nothing, like an unknown id.
      const found = facts?.stockChanges.find((change) => change.id === next.changeId);
      if (!found || found.kind === 'purchase' || found.kind === 'notGetting') return false;
      id = found.id;
      editing = found;
      draft = draftFromChange(found);
    } else {
      id = uuidv7();
      editing = undefined;
      draft = {
        ...newDraft(next.mode, next.at ?? at, next.ingredientId ?? null),
        quantity: next.quantity ?? null,
        note: next.note ?? ''
      };
    }
    initial = sent(draft);
    return true;
  }

  /**
   * The draft as a save would send it, so an edit undone, or a note of only
   * spaces, isn't one. An empty quantity stays apart from a typed 0.
   */
  const sent = (from: StockChangeDraft) =>
    JSON.stringify({ ...stockChangeFields(from), quantity: from.quantity });

  async function focusFirst() {
    await tick();
    if (draft.ingredientId === null) picker?.focus();
    else quantityInput?.focus();
  }

  // Seed the sheet for each new request, then show it. A new request while
  // it's open reseeds it; an unknown change is dropped without opening.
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
        void focusFirst();
      } else if (!next) open = false;
    });
  });

  /**
   * The sheet has closed (Escape, Cancel, Save or Delete) and given focus
   * back. An Escape that the picker or its new-ingredient form has used (to
   * close its list) doesn't close it.
   */
  function closed() {
    request = null;
    shownFor = null;
    confirmingDelete = false;
    onclose?.();
  }

  const ingredient = $derived(
    draft.ingredientId === null ? undefined : ingredientsById.get(draft.ingredientId)
  );
  const label = $derived(ingredient?.name ?? t('stock.sheet.unknownIngredient'));
  const errors = $derived(submitted ? stockChangeErrors(draft) : {});
  /**
   * Whether leaving would lose edits. Save closes the sheet at once (the write
   * is optimistic), so a save in flight needs no special case.
   */
  const unsaved = $derived(sent(draft) !== initial);

  const title = $derived.by(() => {
    if (!editing)
      return draft.kind === 'add' ? t('stock.sheet.addTitle') : t('stock.sheet.removeTitle');
    return editing.kind === 'add'
      ? t('stock.sheet.editAddTitle')
      : t('stock.sheet.editRemoveTitle');
  });

  /**
   * On Remove: what's in stock just before the change would take effect, in
   * the plan's event order, leaving out the change being edited.
   */
  const inStock = $derived.by(() => {
    if (draft.kind !== 'remove' || draft.ingredientId === null || !facts) return null;
    const at = draftAt(draft);
    if (at === null) return null;
    const others = facts.stockChanges.filter((change) => change.id !== id);
    const result = plan(
      { ...engineFacts(facts), stockChanges: others },
      engineCatalogue(catalogue),
      openedAt
    );
    return stockBefore(result.stock.get(draft.ingredientId), at, id);
  });
  const moreThanStock = $derived(
    inStock !== null && typeof draft.quantity === 'number' && draft.quantity - inStock > EPSILON
  );

  function describedBy(...ids: (string | false | undefined)[]): string | undefined {
    const present = ids.filter(Boolean);
    return present.length > 0 ? present.join(' ') : undefined;
  }

  async function choose(chosen: Ingredient) {
    draft.ingredientId = chosen.id;
    changingIngredient = false;
    await tick();
    quantityInput?.focus();
  }

  async function changeIngredient() {
    changingIngredient = true;
    await tick();
    picker?.focus();
  }

  function save(event: SubmitEvent) {
    event.preventDefault();
    submitted = true;
    const found = stockChangeErrors(draft);
    if (hasErrors(found)) {
      if (found.ingredient) {
        changingIngredient = true;
        void tick().then(() => picker?.focus());
      } else {
        const first = found.quantity
          ? 'quantity'
          : found.date
            ? 'date'
            : found.time
              ? 'time'
              : 'note';
        document.getElementById(fieldId(first))?.focus();
      }
      return;
    }
    // Optimistic: the plan moves at once, and a failure rolls back with a toast.
    void store.mutate({
      kind: 'stockChanges',
      id,
      fields: stockChangeFields(draft),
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

<Sheet bind:open {title} {unsaved} unsavedMessage={t('stock.sheet.leaveMessage')} onclose={closed}>
  <!-- The ingredient sits outside the form: the picker's new-ingredient form
       mustn't be nested in it, or submitting that would submit this too. -->
  <div class="field">
    {#if draft.ingredientId === null || changingIngredient}
      <IngredientPicker
        bind:this={picker}
        store={catalogue}
        label={t('stock.sheet.ingredient')}
        invalid={Boolean(errors.ingredient)}
        describedby={errors.ingredient && fieldId('ingredient-error')}
        onselect={choose}
      />
    {:else}
      <span class="label" id={fieldId('ingredient-label')}>{t('stock.sheet.ingredient')}</span>
      <div class="chosen" role="group" aria-labelledby={fieldId('ingredient-label')}>
        <span class="chosen-name">{label}</span>
        <button type="button" aria-label={t('stock.sheet.changeLabel')} onclick={changeIngredient}>
          {t('stock.sheet.change')}
        </button>
      </div>
    {/if}
    {#if errors.ingredient}
      <p id={fieldId('ingredient-error')} class="error">
        {t(`stock.sheet.errors.${errors.ingredient}`)}
      </p>
    {/if}
  </div>

  <form novalidate onsubmit={save}>
    <div class="field">
      <label for={fieldId('quantity')}>{t('stock.sheet.quantity')}</label>
      <div class="quantity">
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
            inStock !== null && fieldId('in-stock')
          )}
        />
        {#if ingredient}
          <span id={fieldId('unit')} class="unit">{ingredient.unit}</span>
        {/if}
      </div>
      {#if errors.quantity}
        <p id={fieldId('quantity-error')} class="error">
          {t(`stock.sheet.errors.${errors.quantity}`)}
        </p>
      {/if}
      <!-- Always present on Remove, so a change to it is announced. -->
      {#if draft.kind === 'remove'}
        <div id={fieldId('in-stock')} class="hint" role="status">
          {#if inStock !== null}
            <p>
              {t('stock.sheet.inStock', {
                quantity: formatQuantity(inStock),
                unit: ingredient?.unit ?? ''
              })}
            </p>
            {#if moreThanStock}
              <p class="warning">{t('stock.sheet.moreThanStock')}</p>
            {/if}
          {/if}
        </div>
      {/if}
    </div>

    <div class="when">
      <div class="field">
        <label for={fieldId('date')}>{t('stock.sheet.date')}</label>
        <input
          id={fieldId('date')}
          type="date"
          bind:value={draft.date}
          aria-invalid={errors.date ? true : undefined}
          aria-describedby={errors.date ? fieldId('date-error') : undefined}
        />
        {#if errors.date}
          <p id={fieldId('date-error')} class="error">
            {t(`stock.sheet.errors.${errors.date}`)}
          </p>
        {/if}
      </div>
      <div class="field">
        <label for={fieldId('time')}>{t('stock.sheet.time')}</label>
        <input
          id={fieldId('time')}
          type="time"
          bind:value={draft.time}
          aria-invalid={errors.time ? true : undefined}
          aria-describedby={errors.time ? fieldId('time-error') : undefined}
        />
        {#if errors.time}
          <p id={fieldId('time-error')} class="error">
            {t(`stock.sheet.errors.${errors.time}`)}
          </p>
        {/if}
      </div>
    </div>

    <div class="field">
      <label for={fieldId('note')}>{t('stock.sheet.note')}</label>
      <textarea
        id={fieldId('note')}
        rows="2"
        bind:value={draft.note}
        aria-invalid={errors.note ? true : undefined}
        aria-describedby={describedBy(fieldId('note-help'), errors.note && fieldId('note-error'))}
      ></textarea>
      <p id={fieldId('note-help')} class="hint">{t('notes.markdownHelp')}</p>
      {#if errors.note}
        <p id={fieldId('note-error')} class="error">{t(`stock.sheet.errors.${errors.note}`)}</p>
      {/if}
    </div>

    <div class="buttons">
      {#if editing}
        <button type="button" class="danger" onclick={() => (confirmingDelete = true)}>
          {t('stock.sheet.delete')}
        </button>
      {/if}
      <span class="spacer"></span>
      <button type="button" onclick={() => (request = null)}>{t('stock.sheet.cancel')}</button>
      <button type="submit" class="primary">{t('stock.sheet.save')}</button>
    </div>
  </form>
</Sheet>

<!-- A sibling, not a child: its Escape mustn't reach the sheet. -->
<ConfirmDialog
  bind:open={confirmingDelete}
  heading={t('stock.sheet.deleteHeading')}
  message={t('stock.sheet.deleteMessage', { ingredient: label })}
  confirmLabel={t('stock.sheet.deleteConfirm')}
  onconfirm={remove}
/>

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

  label,
  .label {
    font-weight: var(--font-weight-bold);
  }

  .chosen {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--space-2);
  }

  .chosen-name {
    flex: 1 1 10rem;
    overflow-wrap: anywhere;
  }

  .quantity {
    display: flex;
    align-items: center;
    gap: var(--space-2);
  }

  .unit {
    color: var(--color-text-muted);
  }

  .when {
    display: flex;
    flex-wrap: wrap;
    gap: var(--space-4);
  }

  input,
  textarea {
    box-sizing: border-box;
    min-block-size: 2.75rem;
    font: inherit;
    color: var(--color-text);
    background: var(--color-surface);
    border: 1px solid var(--color-border);
    border-radius: var(--radius-md);
    padding: var(--space-2) var(--space-3);
  }

  input[type='number'] {
    inline-size: 8rem;
  }

  textarea {
    inline-size: 100%;
    resize: vertical;
  }

  [aria-invalid='true'] {
    border-color: var(--color-danger);
  }

  p {
    margin: 0;
  }

  .hint {
    color: var(--color-text-muted);
  }

  .warning {
    color: var(--color-warning);
    font-weight: var(--font-weight-bold);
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
