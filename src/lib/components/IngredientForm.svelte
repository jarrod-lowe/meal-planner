<script lang="ts">
  import { tick } from 'svelte';
  import { findDuplicate, unitSuggestions } from '#lib/catalogue/search.js';
  import { t } from '#lib/i18n/en.js';
  import { SHOP_SECTIONS, type ShopSection } from '#lib/model/sections.js';
  import {
    catalogue as appCatalogue,
    type CatalogueStore,
    type Ingredient
  } from '#lib/stores/catalogue.svelte.js';
  import {
    ingredientErrors,
    ingredientFields,
    maxKeepsDays,
    maxUnitLength,
    type IngredientFields
  } from './ingredient-fields.js';
  import { maxNameLength } from './names.js';
  import UnsavedGuard from './UnsavedGuard.svelte';

  let {
    store = appCatalogue,
    initial = { name: '', unit: '', shopSection: 'other' },
    exceptId,
    purpose,
    label,
    focus = 'name',
    onsave,
    onsaveandadd,
    oncancel,
    onuseexisting
  }: {
    store?: CatalogueStore;
    initial?: IngredientFields;
    /** The ingredient being edited, which isn't a duplicate of itself. */
    exceptId?: string;
    /** Picking for a recipe, adding on the ingredients page, or editing one. */
    purpose: 'pick' | 'add' | 'edit';
    /** Names the form for assistive technology. */
    label: string;
    focus?: 'name' | 'unit';
    onsave: (fields: IngredientFields) => void | Promise<void>;
    /**
     * Offers "Save and add another" (not when editing): the form clears the
     * name, keeps the unit, shop section and keep time, says what was added
     * and stays open while this saves. Keeping an existing duplicate stays
     * open too.
     */
    onsaveandadd?: (fields: IngredientFields) => void | Promise<void>;
    oncancel: () => void;
    /** Use the duplicate instead (once shown again, if it was hidden). */
    onuseexisting?: (ingredient: Ingredient) => void;
  } = $props();

  const uid = $props.id();

  // The form edits its own copy; `initial` only seeds it.
  // svelte-ignore state_referenced_locally
  let name = $state(initial.name);
  // svelte-ignore state_referenced_locally
  let unit = $state(initial.unit);
  // svelte-ignore state_referenced_locally
  let shopSection = $state<ShopSection>(initial.shopSection);
  // svelte-ignore state_referenced_locally
  let keepsDays = $state<number | null>(initial.keepsDays ?? null);
  /** The keep time field holds text it can't read, which `keepsDays` sees as blank. */
  let keepsUnreadable = $state(false);
  let submitted = $state(false);
  let busy = $state(false);
  let duplicate = $state.raw<Ingredient | null>(null);
  /** Whether the last submit was "Save and add another", for "Create anyway". */
  let another = false;
  /** Says what "Save and add another" last did with an ingredient. */
  let status = $state('');

  let nameField = $state<HTMLInputElement>();
  let unitField = $state<HTMLInputElement>();
  let keepsField = $state<HTMLInputElement>();

  const errors = $derived(
    submitted
      ? ingredientErrors({ name, unit, keepsDays, keepsDaysUnreadable: keepsUnreadable })
      : {}
  );
  const units = $derived(unitSuggestions(store.ingredients, name));
  const canAddAnother = $derived(purpose !== 'edit' && onsaveandadd !== undefined);
  const fields = $derived(ingredientFields({ name, unit, shopSection, keepsDays }));
  /** What the form started with, as it would save: `initial`, or the cleared form after "Save and add another". */
  // svelte-ignore state_referenced_locally
  let start = $state.raw<IngredientFields>(ingredientFields(initial));
  /** Leaving now would lose what's typed. */
  const unsaved = $derived(
    fields.name !== start.name ||
      fields.unit !== start.unit ||
      fields.shopSection !== start.shopSection ||
      fields.keepsDays !== start.keepsDays ||
      keepsUnreadable
  );

  function edited() {
    duplicate = null;
  }

  function readKeeps() {
    keepsUnreadable = keepsField?.validity.badInput ?? false;
  }

  async function submit(event: SubmitEvent) {
    event.preventDefault();
    another = canAddAnother && event.submitter?.dataset.another !== undefined;
    submitted = true;
    readKeeps();
    const found = ingredientErrors({ name, unit, keepsDays, keepsDaysUnreadable: keepsUnreadable });
    if (found.name) return nameField?.focus();
    if (found.unit) return unitField?.focus();
    if (found.keepsDays) return keepsField?.focus();
    duplicate = findDuplicate(store.ingredients, name, unit, exceptId) ?? null;
    if (duplicate) return;
    await save();
  }

  async function save() {
    if (busy) return;
    if (another && onsaveandadd) return saveAndAdd();
    busy = true;
    try {
      await onsave(fields);
    } finally {
      busy = false;
    }
  }

  /** Clears the name for the next ingredient, keeping the unit, shop section and keep time. */
  function next(message: string) {
    name = '';
    start = { ...fields, name: '' };
    submitted = false;
    duplicate = null;
    status = message;
    nameField?.focus();
  }

  /**
   * Clears the form for the next ingredient straight away, then saves. A
   * failed save toasts, as when the form closes.
   */
  async function saveAndAdd() {
    const saving = fields;
    next(t('ingredientForm.added', { name: saving.name, unit: saving.unit }));
    await onsaveandadd?.(saving);
  }

  /** Keeps the existing ingredient: adding another goes on, otherwise the caller uses it. */
  function keep(existing: Ingredient) {
    if (!another) return onuseexisting?.(existing);
    next(t('ingredientForm.kept', { name: existing.name, unit: existing.unit }));
  }

  async function useExisting() {
    const existing = duplicate;
    if (!existing || busy) return;
    if (!existing.deleted) return keep(existing);
    busy = true;
    try {
      // On a failure or conflict the store toasts; the form stays open to retry.
      const { outcome } = await store.show('ingredients', existing.id);
      const shown = store.ingredients.find((item) => item.id === existing.id);
      if (outcome === 'saved' && shown && !shown.deleted) keep(shown);
      else if (shown) duplicate = shown;
    } finally {
      busy = false;
    }
  }

  function onkeydown(event: KeyboardEvent) {
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      oncancel();
    }
  }

  /**
   * Keeps an Escape in the leave question to the question: it mustn't reach
   * the form (which would cancel) or a sheet the form is in (which would close).
   */
  function keepEscape(event: KeyboardEvent) {
    if (event.key === 'Escape') event.stopPropagation();
  }

  /** An attachment that focuses the field as it appears, if it's the `focus` one. */
  const focusOnMount = (which: 'name' | 'unit') => (input: HTMLInputElement) => {
    if (focus === which) void tick().then(() => input.focus());
  };
</script>

<!-- Escape in any of its fields cancels the form. -->
<!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
<form class="ingredient-form" aria-label={label} onsubmit={submit} {onkeydown} novalidate>
  <div class="fields">
    <div class="field">
      <label for="{uid}-name">{t('ingredientForm.name')}</label>
      <input
        id="{uid}-name"
        type="text"
        autocomplete="off"
        maxlength={maxNameLength}
        bind:value={name}
        bind:this={nameField}
        oninput={edited}
        aria-invalid={errors.name ? true : undefined}
        aria-describedby={errors.name ? `${uid}-name-error` : undefined}
        {@attach focusOnMount('name')}
      />
      {#if errors.name}
        <p id="{uid}-name-error" class="error">{t(`ingredientForm.errors.${errors.name}`)}</p>
      {/if}
    </div>
    <div class="field unit">
      <label for="{uid}-unit">{t('ingredientForm.unit')}</label>
      <input
        id="{uid}-unit"
        type="text"
        autocomplete="off"
        maxlength={maxUnitLength}
        list="{uid}-units"
        bind:value={unit}
        bind:this={unitField}
        oninput={edited}
        aria-invalid={errors.unit ? true : undefined}
        aria-describedby={errors.unit ? `${uid}-unit-error` : undefined}
        {@attach focusOnMount('unit')}
      />
      <datalist id="{uid}-units">
        {#each units as suggestion (suggestion)}
          <option value={suggestion}></option>
        {/each}
      </datalist>
      {#if errors.unit}
        <p id="{uid}-unit-error" class="error">{t(`ingredientForm.errors.${errors.unit}`)}</p>
      {/if}
    </div>
    <div class="field">
      <label for="{uid}-section">{t('ingredientForm.shopSection')}</label>
      <select id="{uid}-section" bind:value={shopSection} onchange={edited}>
        {#each SHOP_SECTIONS as section (section)}
          <option value={section}>{t(`shopSections.${section}`)}</option>
        {/each}
      </select>
    </div>
    <div class="field keeps">
      <label for="{uid}-keeps">{t('ingredientForm.keepsDays')}</label>
      <div class="with-unit">
        <input
          id="{uid}-keeps"
          type="number"
          inputmode="numeric"
          min="0"
          max={maxKeepsDays}
          step="1"
          bind:value={keepsDays}
          bind:this={keepsField}
          oninput={readKeeps}
          aria-invalid={errors.keepsDays ? true : undefined}
          aria-describedby={[
            `${uid}-keeps-unit`,
            `${uid}-keeps-hint`,
            errors.keepsDays && `${uid}-keeps-error`
          ]
            .filter(Boolean)
            .join(' ')}
        />
        <span id="{uid}-keeps-unit">{t('ingredientForm.keepsDaysUnit')}</span>
      </div>
      <p id="{uid}-keeps-hint" class="hint">{t('ingredientForm.keepsDaysHint')}</p>
      {#if errors.keepsDays}
        <p id="{uid}-keeps-error" class="error">
          {t(`ingredientForm.errors.${errors.keepsDays}`)}
        </p>
      {/if}
    </div>
  </div>

  {#if duplicate}
    <div class="warning" role="alert">
      <p>
        {t(duplicate.deleted ? 'ingredientForm.duplicateHidden' : 'ingredientForm.duplicate', {
          name: duplicate.name,
          unit: duplicate.unit
        })}
      </p>
      <div class="buttons">
        {#if purpose !== 'edit'}
          <button
            type="button"
            class="primary"
            onclick={useExisting}
            aria-disabled={busy}
            aria-busy={busy}
          >
            {#if purpose === 'pick'}
              {t(duplicate.deleted ? 'ingredientForm.showAndUse' : 'ingredientForm.useExisting')}
            {:else}
              {t(duplicate.deleted ? 'ingredientForm.showExisting' : 'ingredientForm.keepExisting')}
            {/if}
          </button>
        {/if}
        <button type="button" onclick={save} aria-disabled={busy}>
          {t(purpose === 'edit' ? 'ingredientForm.saveAnyway' : 'ingredientForm.createAnyway')}
        </button>
      </div>
    </div>
  {/if}

  <div class="buttons">
    <button type="submit" class="primary" aria-disabled={busy}>{t('ingredientForm.save')}</button>
    {#if canAddAnother}
      <button type="submit" data-another aria-disabled={busy}>
        {t('ingredientForm.saveAndAdd')}
      </button>
    {/if}
    <button type="button" onclick={oncancel}>{t('ingredientForm.cancel')}</button>
    {#if canAddAnother}
      <!-- Always present, so screen readers announce each change. -->
      <p class="status" role="status">{status}</p>
    {/if}
  </div>
</form>

{#if unsaved}
  <!-- Outside the form, which an Escape in the question would otherwise cancel. -->
  <!-- svelte-ignore a11y_no_static_element_interactions -->
  <div class="guard" onkeydown={keepEscape}>
    <UnsavedGuard {unsaved} message={t('ingredientForm.leaveMessage')} />
  </div>
{/if}

<style>
  .guard {
    display: contents;
  }

  form {
    display: flex;
    flex-direction: column;
    gap: var(--space-3);
    padding: var(--space-3);
    border: 1px solid var(--color-border);
    border-radius: var(--radius-md);
    background: var(--color-surface-raised);
  }

  .fields {
    display: flex;
    flex-wrap: wrap;
    gap: var(--space-3);
  }

  .field {
    display: flex;
    flex: 1 1 10rem;
    flex-direction: column;
    gap: var(--space-1);
    min-inline-size: 0;
  }

  .field.unit {
    flex-basis: 6rem;
  }

  label {
    font-weight: var(--font-weight-bold);
  }

  input,
  select {
    min-block-size: 2.75rem;
    font: inherit;
    color: var(--color-text);
    background: var(--color-surface-raised);
    border: 1px solid var(--color-border);
    border-radius: var(--radius-md);
    padding: var(--space-2) var(--space-3);
  }

  .with-unit {
    display: flex;
    align-items: center;
    gap: var(--space-2);
  }

  .keeps input {
    inline-size: 6rem;
    /* 16px or more, so phones don't zoom in on focus. */
    font-size: max(var(--font-size-base), 16px);
  }

  .hint {
    color: var(--color-text-muted);
    font-size: var(--font-size-sm);
  }

  input[aria-invalid='true'] {
    border-color: var(--color-danger);
  }

  p {
    margin: 0;
  }

  .error {
    color: var(--color-danger);
    font-weight: var(--font-weight-bold);
  }

  .status {
    align-self: center;
    color: var(--color-success);
    font-weight: var(--font-weight-bold);
  }

  .warning {
    display: flex;
    flex-direction: column;
    gap: var(--space-2);
    padding: var(--space-3);
    color: var(--color-warning);
    border: 1px solid var(--color-warning);
    border-radius: var(--radius-md);
  }

  .warning p {
    font-weight: var(--font-weight-bold);
  }

  .buttons {
    display: flex;
    flex-wrap: wrap;
    gap: var(--space-2);
  }

  button {
    font: inherit;
    cursor: pointer;
    min-block-size: 2.75rem;
    padding: var(--space-2) var(--space-3);
    color: var(--color-text);
    background: var(--color-surface);
    border: 1px solid var(--color-border);
    border-radius: var(--radius-md);
  }

  .primary {
    color: var(--color-primary-text);
    background: var(--color-primary);
    border-color: var(--color-primary);
    font-weight: var(--font-weight-bold);
  }

  button[aria-disabled='true'] {
    cursor: progress;
  }
</style>
