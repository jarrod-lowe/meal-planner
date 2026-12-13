<script lang="ts">
  import { tick, untrack } from 'svelte';
  import { v7 as uuidv7 } from 'uuid';
  import type { Schemas } from '#lib/api/client.js';
  import type { LocalDateTime } from '#lib/engine/index.js';
  import { t } from '#lib/i18n/en.js';
  import { SHOP_SECTIONS } from '#lib/model/sections.js';
  import { holiday as appHoliday, type HolidayStore } from '#lib/stores/holiday.svelte.js';
  import { now as appNow } from '#lib/stores/now.svelte.js';
  import ConfirmDialog from './ConfirmDialog.svelte';
  import Sheet from './Sheet.svelte';
  import {
    draftFromTrip,
    hasErrors,
    newTripDraft,
    tripDeleteMessage,
    tripErrors,
    tripFields,
    type TripDraft,
    type TripSheetRequest
  } from './trip-draft.js';

  let {
    request = $bindable(null),
    store = appHoliday,
    now = appNow
  }: {
    /** What to open the sheet for; `null` closes it. The sheet sets it back to `null` when it closes. */
    request?: TripSheetRequest | null;
    store?: HolidayStore;
    now?: { readonly current: LocalDateTime | null };
  } = $props();

  const uid = $props.id();
  const fieldId = (name: string) => `${uid}-${name}`;

  const facts = $derived(store.facts);

  /** The request the sheet was last opened for, so a new one reseeds it. */
  let shownFor: TripSheetRequest | null = null;
  /** Whether the sheet is shown: set once it's seeded for a request. */
  let open = $state(false);

  let id = $state('');
  /** The stored trip being edited, as it was when the sheet opened. */
  let editing = $state.raw<Schemas['ShoppingTrip'] | undefined>();
  let draft = $state<TripDraft>({
    name: '',
    date: '',
    time: '',
    sections: [],
    status: 'planned'
  });
  /** What a save would have sent when the sheet opened, to tell an edit from none. */
  let initial = $state('');
  let submitted = $state(false);
  let confirmingDelete = $state(false);
  let nameInput = $state<HTMLInputElement>();

  /** The draft as a save would send it, so an edit undone, or only spaces, isn't one. */
  const sent = (from: TripDraft) => JSON.stringify(tripFields(from));

  /** Seeds the draft for `next`; false if there's nothing to open (an unknown trip). */
  function seed(next: TripSheetRequest): boolean {
    submitted = false;
    confirmingDelete = false;
    if (next.mode === 'edit') {
      const found = facts?.trips.find((trip) => trip.id === next.tripId);
      if (!found) return false;
      id = found.id;
      editing = found;
      draft = draftFromTrip(found);
    } else {
      // Holiday-local now, taken when the sheet opens.
      const at = now.current ?? `${facts?.holiday.startDate ?? ''}T00:00`;
      id = uuidv7();
      editing = undefined;
      draft = newTripDraft(at, next.at, next.sections);
    }
    initial = sent(draft);
    return true;
  }

  // Seed the sheet for each new request, then show it. A new request while
  // it's open reseeds it; an unknown trip is dropped without opening.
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
        void tick().then(() => nameInput?.focus());
      } else if (!next) open = false;
    });
  });

  /** The sheet has closed (Escape, Cancel, Save or Delete) and given focus back. */
  function closed() {
    request = null;
    shownFor = null;
    confirmingDelete = false;
  }

  /**
   * Whether leaving would lose edits. Save closes the sheet at once (the write
   * is optimistic), so a save in flight needs no special case.
   */
  const unsaved = $derived(sent(draft) !== initial);
  const errors = $derived(submitted ? tripErrors(draft) : {});
  const title = $derived(editing ? t('trips.sheet.editTitle') : t('trips.sheet.addTitle'));
  /** The trip's name in toasts and the delete confirm: as stored when editing. */
  const label = $derived(editing?.name ?? draft.name.trim());
  /** The trip's recorded purchases, which stop counting once it's deleted. */
  const purchases = $derived(
    editing
      ? (facts?.stockChanges.filter(
          (change) => change.kind === 'purchase' && change.tripId === editing?.id
        ).length ?? 0)
      : 0
  );

  function save(event: SubmitEvent) {
    event.preventDefault();
    submitted = true;
    const found = tripErrors(draft);
    if (hasErrors(found)) {
      const first = found.name
        ? fieldId('name')
        : found.date
          ? fieldId('date')
          : found.time
            ? fieldId('time')
            : fieldId(`section-${SHOP_SECTIONS[0]}`);
      document.getElementById(first)?.focus();
      return;
    }
    const fields = tripFields(draft);
    // Optimistic: the plan moves at once, and a failure rolls back with a toast.
    void store.mutate({
      kind: 'trips',
      id,
      fields,
      label: fields.name,
      ...(editing ? { expectedVersion: editing.version } : {})
    });
    request = null;
  }

  function remove() {
    void store.mutate({ kind: 'trips', id, remove: true, label });
    request = null;
  }
</script>

<Sheet bind:open {title} {unsaved} unsavedMessage={t('trips.sheet.leaveMessage')} onclose={closed}>
  <form novalidate onsubmit={save}>
    <div class="field">
      <label for={fieldId('name')}>{t('trips.sheet.name')}</label>
      <input
        id={fieldId('name')}
        bind:this={nameInput}
        type="text"
        autocomplete="off"
        bind:value={draft.name}
        aria-invalid={errors.name ? true : undefined}
        aria-describedby={errors.name ? fieldId('name-error') : undefined}
      />
      {#if errors.name}
        <p id={fieldId('name-error')} class="error">{t(`trips.sheet.errors.${errors.name}`)}</p>
      {/if}
    </div>

    <div class="when">
      <div class="field">
        <label for={fieldId('date')}>{t('trips.sheet.date')}</label>
        <input
          id={fieldId('date')}
          type="date"
          bind:value={draft.date}
          aria-invalid={errors.date ? true : undefined}
          aria-describedby={errors.date ? fieldId('date-error') : undefined}
        />
        {#if errors.date}
          <p id={fieldId('date-error')} class="error">{t(`trips.sheet.errors.${errors.date}`)}</p>
        {/if}
      </div>
      <div class="field">
        <label for={fieldId('time')}>{t('trips.sheet.time')}</label>
        <input
          id={fieldId('time')}
          type="time"
          bind:value={draft.time}
          aria-invalid={errors.time ? true : undefined}
          aria-describedby={errors.time ? fieldId('time-error') : undefined}
        />
        {#if errors.time}
          <p id={fieldId('time-error')} class="error">{t(`trips.sheet.errors.${errors.time}`)}</p>
        {/if}
      </div>
    </div>

    <fieldset aria-describedby={errors.sections ? fieldId('sections-error') : undefined}>
      <legend>{t('trips.sheet.sections')}</legend>
      <div class="shortcuts">
        <button
          type="button"
          aria-label={t('trips.sheet.allLabel')}
          onclick={() => (draft.sections = [...SHOP_SECTIONS])}
        >
          {t('trips.sheet.all')}
        </button>
        <button
          type="button"
          aria-label={t('trips.sheet.noneLabel')}
          onclick={() => (draft.sections = [])}
        >
          {t('trips.sheet.none')}
        </button>
      </div>
      <ul>
        {#each SHOP_SECTIONS as section (section)}
          <li>
            <label class="check">
              <input
                id={fieldId(`section-${section}`)}
                type="checkbox"
                value={section}
                bind:group={draft.sections}
              />
              {t(`shopSections.${section}`)}
            </label>
          </li>
        {/each}
      </ul>
      {#if errors.sections}
        <p id={fieldId('sections-error')} class="error">
          {t(`trips.sheet.errors.${errors.sections}`)}
        </p>
      {/if}
    </fieldset>

    <div class="buttons">
      {#if editing}
        <button type="button" class="danger" onclick={() => (confirmingDelete = true)}>
          {t('trips.sheet.delete')}
        </button>
      {/if}
      <span class="spacer"></span>
      <button type="button" onclick={() => (request = null)}>{t('trips.sheet.cancel')}</button>
      <button type="submit" class="primary">{t('trips.sheet.save')}</button>
    </div>
  </form>
</Sheet>

<!-- A sibling, not a child: its Escape mustn't reach the sheet. -->
<ConfirmDialog
  bind:open={confirmingDelete}
  heading={t('trips.sheet.deleteHeading', { trip: label })}
  message={tripDeleteMessage(purchases)}
  confirmLabel={t('trips.sheet.deleteConfirm')}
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
  legend {
    font-weight: var(--font-weight-bold);
  }

  .when {
    display: flex;
    flex-wrap: wrap;
    gap: var(--space-4);
  }

  input:not([type='checkbox']) {
    box-sizing: border-box;
    min-block-size: 2.75rem;
    font: inherit;
    color: var(--color-text);
    background: var(--color-surface);
    border: 1px solid var(--color-border);
    border-radius: var(--radius-md);
    padding: var(--space-2) var(--space-3);
  }

  input[type='text'] {
    inline-size: 100%;
  }

  [aria-invalid='true'] {
    border-color: var(--color-danger);
  }

  fieldset {
    display: flex;
    flex-direction: column;
    gap: var(--space-2);
    margin: 0;
    padding: 0;
    border: none;
    min-inline-size: 0;
  }

  legend {
    padding: 0;
    margin-block-end: var(--space-2);
  }

  .shortcuts {
    display: flex;
    gap: var(--space-3);
  }

  ul {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(9rem, 1fr));
    gap: 0 var(--space-3);
    margin: 0;
    padding: 0;
    list-style: none;
  }

  .check {
    display: flex;
    align-items: center;
    gap: var(--space-2);
    min-block-size: 2.75rem;
    font-weight: var(--font-weight-normal);
    cursor: pointer;
  }

  .check input {
    inline-size: 1.25rem;
    block-size: 1.25rem;
    margin: 0;
    accent-color: var(--color-primary);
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
