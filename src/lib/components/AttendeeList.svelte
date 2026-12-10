<script lang="ts">
  import { tick } from 'svelte';
  import { v7 as uuidv7 } from 'uuid';
  import type { Schemas } from '#lib/api/client.js';
  import { t } from '#lib/i18n/en.js';
  import { catalogue as appCatalogue, type CatalogueStore } from '#lib/stores/catalogue.svelte.js';
  import {
    CancelledError,
    holiday as appHoliday,
    type HolidayStore
  } from '#lib/stores/holiday.svelte.js';
  import ConfirmDialog from './ConfirmDialog.svelte';
  import UnsavedGuard from './UnsavedGuard.svelte';
  import PersonIcon from './PersonIcon.svelte';
  import AwayDates from './AwayDates.svelte';
  import NoteText from './NoteText.svelte';
  import { mealLabelOn } from '#lib/plan/meal-label.js';
  import { DIETARY_NEEDS, withNeed, type DietaryNeed } from '#lib/model/diet.js';
  import { maxNameLength, nameError, type NameError } from './names.js';
  import { initialsOf, normaliseInitials, type InitialsError } from './initials.js';

  type Attendee = Schemas['Attendee'];
  type Meal = Schemas['Meal'];

  let {
    store = appHoliday,
    catalogue = appCatalogue
  }: { store?: HolidayStore; catalogue?: CatalogueStore } = $props();

  const attendees = $derived(store.facts?.attendees ?? []);
  const meals = $derived(store.facts?.meals ?? []);
  const recipesById = $derived(new Map(catalogue.recipes.map((recipe) => [recipe.id, recipe])));
  /** A named meal's name; a nameless one's label with its slot and days, so like meals differ. */
  const mealText = (meal: Meal) => meal.name || mealLabelOn(meal, null, recipesById);

  let newName = $state('');
  let newError = $state<NameError | null>(null);
  let newField = $state<HTMLInputElement>();

  let editingId = $state<string | null>(null);
  let editName = $state('');
  let editError = $state<NameError | null>(null);
  let editInitials = $state('');
  let editInitialsError = $state<InitialsError | null>(null);
  type NoteError = 'noteTooLong';
  let editNote = $state('');
  let editNoteError = $state<NoteError | null>(null);
  /** The last save didn't go through: the form is open again with what was typed. */
  let editFailed = $state(false);
  /** The attendee as the edit form opened on them, to tell whether it has edits. */
  let editFrom = $state.raw<Pick<Attendee, 'name' | 'initials' | 'note'> | null>(null);
  /** The edit form is open with what would save as something other than it opened with. */
  const editUnsaved = $derived.by(() => {
    if (editingId === null || !editFrom) return false;
    const typed = normaliseInitials(editInitials);
    return (
      editName.trim() !== editFrom.name ||
      'error' in typed ||
      typed.value !== (editFrom.initials || undefined) ||
      editNote.trim() !== editFrom.note
    );
  });

  let deleting = $state<Attendee | null>(null);
  let confirmOpen = $state(false);
  /** Why the last delete stopped, or what it's doing now. */
  let problem = $state<string | null>(null);
  let progress = $state<string | null>(null);

  /** The meals `attendeeId` eats at any of their mealtimes. */
  const mealsOf = (attendeeId: string) =>
    meals.filter((meal) =>
      meal.mealtimes.some((mealtime) => mealtime.attendeeIds.includes(attendeeId))
    );
  const affected = $derived(deleting ? mealsOf(deleting.id) : []);

  /** What `meal` saves as without `attendeeId` at any of its mealtimes. */
  const without = (meal: Meal, attendeeId: string) => ({
    name: meal.name,
    slot: meal.slot,
    recipeId: meal.recipeId,
    mealtimes: meal.mealtimes.map((mealtime) => ({
      ...mealtime,
      attendeeIds: mealtime.attendeeIds.filter((id) => id !== attendeeId)
    }))
  });

  /**
   * The API's limit on a person note (`AttendeeNote`), in characters (code
   * points), as the Lambda and MCP tool count them. Checked on save, not with
   * `maxlength`, which counts UTF-16 code units and so cuts emoji short.
   */
  const maxNoteLength = 500;

  const renameButtonId = (id: string) => `attendee-rename-${id}`;

  async function add(event: SubmitEvent) {
    event.preventDefault();
    newError = nameError(newName);
    if (newError) {
      newField?.focus();
      return;
    }
    const name = newName.trim();
    newName = '';
    await store.mutate({
      kind: 'attendees',
      id: uuidv7(),
      fields: { name, awayDates: [], dietaryNeeds: [], note: '' }
    });
  }

  /**
   * What `attendee` saves as with `changes`, keeping their other fields,
   * custom initials included (PERSON_INITIALS.md, Preserving initials).
   * No initials stay an explicit `undefined`: the store spreads the fields
   * over the shown attendee, so leaving the key out would keep old ones
   * there, and the request's JSON drops it.
   */
  function fieldsOf(attendee: Attendee, changes: Partial<Schemas['AttendeeInput']> = {}) {
    const fields = {
      name: attendee.name,
      initials: attendee.initials,
      awayDates: attendee.awayDates,
      dietaryNeeds: attendee.dietaryNeeds,
      note: attendee.note,
      ...changes
    };
    return { ...fields, initials: fields.initials || undefined };
  }

  function startRename(attendee: Attendee) {
    editingId = attendee.id;
    editFrom = attendee;
    editName = attendee.name;
    editInitials = attendee.initials ?? '';
    editNote = attendee.note;
    editError = null;
    editInitialsError = null;
    editNoteError = null;
    editFailed = false;
  }

  async function finishRename(id: string) {
    editingId = null;
    editError = null;
    editInitialsError = null;
    editNoteError = null;
    editFailed = false;
    await tick();
    document.getElementById(renameButtonId(id))?.focus();
  }

  async function saveRename(event: SubmitEvent, attendee: Attendee) {
    event.preventDefault();
    editError = nameError(editName);
    const typed = normaliseInitials(editInitials);
    editInitialsError = 'error' in typed ? typed.error : null;
    const note = editNote.trim();
    editNoteError = [...note].length > maxNoteLength ? 'noteTooLong' : null;
    if (editError || 'error' in typed || editNoteError) return;
    const name = editName.trim();
    const initials = typed.value;
    const changed =
      name !== attendee.name ||
      initials !== (attendee.initials || undefined) ||
      note !== attendee.note;
    await finishRename(attendee.id);
    if (!changed) return;
    const result = await store.mutate({
      kind: 'attendees',
      id: attendee.id,
      fields: fieldsOf(attendee, { name, initials, note })
    });
    // The store rolled back with a toast. Unless it was a conflict (the other
    // version is shown) or sign-out, reopen the form with what was typed, if
    // nothing else is being edited by now.
    if (
      result.outcome === 'failed' &&
      !(result.error instanceof CancelledError) &&
      editingId === null
    ) {
      editingId = attendee.id;
      editFrom = attendee;
      editName = name;
      editInitials = initials ?? '';
      editNote = note;
      editFailed = true;
    }
  }

  /** Saves the attendee's away dates, at the version shown. */
  function saveAwayDates(attendee: Attendee, awayDates: Attendee['awayDates']) {
    return store.mutate({
      kind: 'attendees',
      id: attendee.id,
      fields: fieldsOf(attendee, { awayDates }),
      expectedVersion: attendee.version
    });
  }

  /** Saves the attendee with `need` ticked or unticked, at the version shown. */
  function saveNeed(attendee: Attendee, need: DietaryNeed, on: boolean) {
    return store.mutate({
      kind: 'attendees',
      id: attendee.id,
      fields: fieldsOf(attendee, {
        dietaryNeeds: withNeed(attendee.dietaryNeeds, need, on)
      }),
      expectedVersion: attendee.version
    });
  }

  function onEditKeydown(event: KeyboardEvent, id: string) {
    if (event.key === 'Escape') {
      event.preventDefault();
      void finishRename(id);
    }
  }

  function askDelete(attendee: Attendee) {
    deleting = attendee;
    problem = null;
    confirmOpen = true;
  }

  /**
   * Takes the attendee off each of their meals, one `PUT` at a time at the
   * version shown, and deletes them only once every meal has saved (DESIGN §7.4).
   */
  async function confirmDelete() {
    const attendee = deleting;
    if (!attendee) return;
    problem = null;
    const theirs = mealsOf(attendee.id);
    if (theirs.length > 0) progress = t('people.attendees.deletingMeals', { name: attendee.name });
    try {
      for (const meal of theirs) {
        const result = await store.mutate({
          kind: 'meals',
          id: meal.id,
          fields: without(meal, attendee.id),
          expectedVersion: meal.version
        });
        if (result.outcome !== 'saved') {
          problem = t('people.attendees.deleteMealsFailed', {
            name: attendee.name,
            meal: mealText(meal)
          });
          return;
        }
      }
    } finally {
      progress = null;
    }
    await store.mutate({ kind: 'attendees', id: attendee.id, remove: true, label: attendee.name });
  }

  /** Focuses the rename field as it appears, with its text selected. */
  function focusSelect(input: HTMLInputElement) {
    input.focus();
    input.select();
  }
</script>

<section aria-labelledby="attendees-heading">
  <h2 id="attendees-heading">{t('people.attendees.heading')}</h2>
  <p class="muted">{t('people.attendees.intro')}</p>
  <!-- Always present, so screen readers announce progress as it changes. -->
  <p role="status" class="muted status">{progress ?? ''}</p>
  {#if problem}
    <p role="alert" class="error">{problem}</p>
  {/if}

  {#if attendees.length === 0}
    <p class="muted">{t('people.attendees.empty')}</p>
  {:else}
    <ul aria-labelledby="attendees-heading">
      {#each attendees as attendee, index (attendee.id)}
        <li>
          {#if editingId === attendee.id}
            <form class="row" onsubmit={(event) => saveRename(event, attendee)} novalidate>
              <input
                type="text"
                autocomplete="off"
                maxlength={maxNameLength}
                aria-label={t('people.attendees.renameField', { name: attendee.name })}
                aria-invalid={editError ? true : undefined}
                aria-describedby={editError ? `attendee-edit-error-${attendee.id}` : undefined}
                bind:value={editName}
                onkeydown={(event) => onEditKeydown(event, attendee.id)}
                {@attach focusSelect}
              />
              <label class="initials">
                {t('people.attendees.initialsField')}
                <input
                  type="text"
                  autocomplete="off"
                  placeholder={initialsOf({ name: editName })}
                  aria-invalid={editInitialsError ? true : undefined}
                  aria-describedby={editInitialsError
                    ? `attendee-initials-error-${attendee.id}`
                    : undefined}
                  bind:value={editInitials}
                  oninput={() => (editInitialsError = null)}
                  onkeydown={(event) => onEditKeydown(event, attendee.id)}
                />
              </label>
              <label class="note-field">
                {t('people.attendees.noteField')}
                <textarea
                  rows="3"
                  aria-invalid={editNoteError ? true : undefined}
                  aria-describedby={editNoteError
                    ? `attendee-note-help-${attendee.id} attendee-note-error-${attendee.id}`
                    : `attendee-note-help-${attendee.id}`}
                  bind:value={editNote}
                  oninput={() => (editNoteError = null)}
                  onkeydown={(event) => onEditKeydown(event, attendee.id)}></textarea>
              </label>
              <p id="attendee-note-help-{attendee.id}" class="help muted">
                {t('notes.markdownHelp')}
              </p>
              <div class="buttons">
                <button type="submit" class="primary">{t('people.attendees.save')}</button>
                <button type="button" onclick={() => finishRename(attendee.id)}>
                  {t('people.attendees.cancel')}
                </button>
              </div>
              {#if editError}
                <p id="attendee-edit-error-{attendee.id}" class="error">
                  {t(`people.${editError}`)}
                </p>
              {/if}
              {#if editFailed}
                <p role="alert" class="error">
                  {t('people.attendees.saveFailed', { name: attendee.name })}
                </p>
              {/if}
              {#if editInitialsError}
                <p id="attendee-initials-error-{attendee.id}" class="error">
                  {t(`people.${editInitialsError}`)}
                </p>
              {/if}
              {#if editNoteError}
                <p id="attendee-note-error-{attendee.id}" class="error">
                  {t(`people.attendees.${editNoteError}`)}
                </p>
              {/if}
            </form>
          {:else}
            <div class="row">
              <PersonIcon {attendee} {index} />
              <span class="name">{attendee.name}</span>
              <div class="buttons">
                <button
                  type="button"
                  id={renameButtonId(attendee.id)}
                  aria-label={t('people.attendees.editLabel', { name: attendee.name })}
                  onclick={() => startRename(attendee)}
                >
                  {t('people.attendees.edit')}
                </button>
                <button
                  type="button"
                  aria-label={t('people.attendees.deleteLabel', { name: attendee.name })}
                  onclick={() => askDelete(attendee)}
                >
                  {t('people.attendees.delete')}
                </button>
              </div>
            </div>
            {#if attendee.note}
              <div class="note muted"><NoteText text={attendee.note} /></div>
            {/if}
          {/if}
          <fieldset class="needs">
            <legend>{t('people.attendees.diet.legend', { name: attendee.name })}</legend>
            {#each DIETARY_NEEDS as need (need)}
              <label class="need">
                <input
                  type="checkbox"
                  checked={attendee.dietaryNeeds.includes(need)}
                  onchange={(event) => saveNeed(attendee, need, event.currentTarget.checked)}
                />
                {t(`dietaryNeeds.${need}`)}
              </label>
            {/each}
          </fieldset>
          <AwayDates
            name={attendee.name}
            awayDates={attendee.awayDates}
            onsave={(awayDates: Attendee['awayDates']) => saveAwayDates(attendee, awayDates)}
          />
        </li>
      {/each}
    </ul>
  {/if}

  <form class="add" onsubmit={add} novalidate>
    <label for="new-attendee">{t('people.attendees.newName')}</label>
    <div class="row">
      <input
        id="new-attendee"
        type="text"
        autocomplete="off"
        maxlength={maxNameLength}
        bind:value={newName}
        bind:this={newField}
        oninput={() => (newError = null)}
        aria-invalid={newError ? true : undefined}
        aria-describedby={newError ? 'new-attendee-error' : undefined}
      />
      <button type="submit" class="primary">{t('people.attendees.add')}</button>
    </div>
    {#if newError}
      <p id="new-attendee-error" class="error">{t(`people.${newError}`)}</p>
    {/if}
  </form>

  <ConfirmDialog
    bind:open={confirmOpen}
    heading={t('people.attendees.deleteHeading', { name: deleting?.name ?? '' })}
    message={t(
      affected.length > 0
        ? 'people.attendees.deleteMealsMessage'
        : 'people.attendees.deleteMessage',
      { name: deleting?.name ?? '' }
    )}
    confirmLabel={t('people.attendees.deleteConfirm')}
    onconfirm={confirmDelete}
  >
    {#if affected.length > 0}
      <ul class="meals">
        {#each affected as meal (meal.id)}
          <li>{mealText(meal)}</li>
        {/each}
      </ul>
    {/if}
  </ConfirmDialog>

  <!-- Outside the edit form, so an Escape in its question doesn't reach the form. -->
  {#if editUnsaved}
    <UnsavedGuard
      unsaved={editUnsaved}
      message={t('people.attendees.leaveMessage', { name: editFrom?.name ?? '' })}
    />
  {/if}
</section>

<style>
  section {
    display: flex;
    flex-direction: column;
    gap: var(--space-3);
  }

  h2 {
    font-size: var(--font-size-lg);
    line-height: var(--line-height-tight);
    margin: 0;
  }

  p {
    margin: 0;
  }

  .muted {
    color: var(--color-text-muted);
  }

  ul {
    display: flex;
    flex-direction: column;
    margin: 0;
    padding: 0;
    list-style: none;
    border: 1px solid var(--color-border);
    border-radius: var(--radius-md);
    background: var(--color-surface-raised);
  }

  li + li {
    border-block-start: 1px solid var(--color-border);
  }

  li {
    padding: var(--space-2) var(--space-3);
  }

  .row {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--space-2);
  }

  .name {
    flex: 1 1 8rem;
    overflow-wrap: anywhere;
  }

  /* Label and a field just wide enough for two letters, on one line. */
  .initials {
    display: inline-flex;
    align-items: center;
    gap: var(--space-2);
    font-weight: normal;
  }

  .initials input {
    flex: none;
    inline-size: 4.5rem;
  }

  /* A full-width line of its own, under the name and initials. */
  .note-field {
    display: flex;
    flex-direction: column;
    flex-basis: 100%;
    gap: var(--space-1);
    font-weight: normal;
  }

  textarea {
    min-inline-size: 0;
    font: inherit;
    color: var(--color-text);
    background: var(--color-surface-raised);
    border: 1px solid var(--color-border);
    border-radius: var(--radius-md);
    padding: var(--space-2) var(--space-3);
    resize: vertical;
  }

  /* The stored note, formatted by NoteText, which also wraps long words. */
  .note {
    margin-block-start: var(--space-1);
  }

  /* The markdown help, a full-width line under the note's text box. */
  .help {
    flex-basis: 100%;
  }

  .buttons {
    display: flex;
    flex-wrap: wrap;
    gap: var(--space-2);
  }

  .add {
    display: flex;
    flex-direction: column;
    gap: var(--space-1);
  }

  label {
    font-weight: var(--font-weight-bold);
  }

  .needs {
    display: flex;
    flex-wrap: wrap;
    gap: var(--space-1) var(--space-4);
    margin: var(--space-1) 0 0;
    padding: 0;
    border: 0;
  }

  /* Named for screen readers; the checkboxes' own labels say enough on screen. */
  .needs legend {
    position: absolute;
    inline-size: 1px;
    block-size: 1px;
    overflow: hidden;
    clip-path: inset(50%);
    white-space: nowrap;
  }

  .need {
    display: inline-flex;
    align-items: center;
    gap: var(--space-2);
    min-block-size: 2.75rem;
    font-weight: normal;
  }

  .need input {
    flex: none;
    inline-size: 1.25rem;
    block-size: 1.25rem;
    min-block-size: 0;
    margin: 0;
    accent-color: var(--color-primary);
  }

  input {
    flex: 1 1 10rem;
    min-inline-size: 0;
    min-block-size: 2.75rem;
    font: inherit;
    color: var(--color-text);
    background: var(--color-surface-raised);
    border: 1px solid var(--color-border);
    border-radius: var(--radius-md);
    padding: var(--space-2) var(--space-3);
  }

  input[aria-invalid='true'] {
    border-color: var(--color-danger);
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

  /* An empty live region takes no room in the column. */
  .status:empty {
    margin-block-start: calc(-1 * var(--space-3));
  }

  ul.meals {
    margin: calc(-1 * var(--space-3)) 0 var(--space-6);
    padding-inline-start: var(--space-6);
    list-style: disc;
    border: 0;
    border-radius: 0;
    background: none;
  }

  ul.meals li {
    padding: 0;
    border: 0;
    overflow-wrap: anywhere;
  }

  .error {
    flex-basis: 100%;
    color: var(--color-danger);
    font-weight: var(--font-weight-bold);
  }
</style>
