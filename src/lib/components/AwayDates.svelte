<script lang="ts">
  import { tick } from 'svelte';
  import { formatShortDateRange } from '#lib/format/dates.js';
  import { t } from '#lib/i18n/en.js';
  import UnsavedGuard from './UnsavedGuard.svelte';
  import {
    addAwayDates,
    awayRangeErrors,
    removeAwayDates,
    type AwayRangeErrors,
    type DateRange
  } from '#lib/model/away.js';

  let {
    name,
    awayDates,
    onsave
  }: {
    /** The attendee's name, for labels. */
    name: string;
    awayDates: readonly DateRange[];
    /** Saves the attendee with these away dates. */
    onsave: (awayDates: DateRange[]) => Promise<unknown>;
  } = $props();

  const uid = $props.id();
  const fieldId = (field: string) => `${uid}-${field}`;

  let adding = $state(false);
  let from = $state('');
  let to = $state('');
  let errors = $state<AwayRangeErrors>({});
  let addButton = $state<HTMLButtonElement>();
  let fromField = $state<HTMLInputElement>();
  let toField = $state<HTMLInputElement>();
  /** The add form is open with dates typed: it opens empty. */
  const unsaved = $derived(adding && (from !== '' || to !== ''));

  const dates = (range: DateRange) => formatShortDateRange(range.from, range.to);

  async function backToAdd() {
    adding = false;
    errors = {};
    await tick();
    addButton?.focus();
  }

  async function startAdding() {
    from = '';
    to = '';
    errors = {};
    adding = true;
    await tick();
    fromField?.focus();
  }

  /** A to date follows the from date until it's set to something after it. */
  function setFrom(value: string) {
    from = value;
    errors = {};
    if (to === '' || to < from) to = from;
  }

  async function add(event: SubmitEvent) {
    event.preventDefault();
    errors = awayRangeErrors({ from, to });
    if (errors.from) return fromField?.focus();
    if (errors.to) return toField?.focus();
    const next = addAwayDates(awayDates, { from, to });
    await backToAdd();
    await onsave(next);
  }

  async function remove(range: DateRange) {
    // The button goes with its range, so focus moves on first.
    addButton?.focus();
    await onsave(removeAwayDates(awayDates, range));
  }

  function onKeydown(event: KeyboardEvent) {
    if (event.key !== 'Escape') return;
    event.preventDefault();
    void backToAdd();
  }
</script>

<div class="away">
  {#if awayDates.length > 0}
    <ul aria-label={t('people.attendees.away.list', { name })}>
      <!-- By position: data saved before repeats were refused may hold one twice. -->
      {#each awayDates as range, index (index)}
        <li>
          <span>{t('people.attendees.away.range', { dates: dates(range) })}</span>
          <button
            type="button"
            class="link"
            aria-label={t('people.attendees.away.removeLabel', { name, dates: dates(range) })}
            onclick={() => remove(range)}
          >
            {t('people.attendees.away.remove')}
          </button>
        </li>
      {/each}
    </ul>
  {/if}

  {#if adding}
    <form onsubmit={add} novalidate>
      <fieldset>
        <legend>{t('people.attendees.away.legend', { name })}</legend>
        <div class="fields">
          <div class="field">
            <label for={fieldId('from')}>{t('people.attendees.away.from')}</label>
            <input
              id={fieldId('from')}
              type="date"
              value={from}
              oninput={(event) => setFrom(event.currentTarget.value)}
              bind:this={fromField}
              onkeydown={onKeydown}
              aria-invalid={errors.from ? true : undefined}
              aria-describedby={errors.from ? fieldId('from-error') : undefined}
            />
            {#if errors.from}
              <p id={fieldId('from-error')} class="error">
                {t(`people.attendees.away.${errors.from}`)}
              </p>
            {/if}
          </div>
          <div class="field">
            <label for={fieldId('to')}>{t('people.attendees.away.to')}</label>
            <input
              id={fieldId('to')}
              type="date"
              bind:value={to}
              oninput={() => (errors = {})}
              bind:this={toField}
              onkeydown={onKeydown}
              aria-invalid={errors.to ? true : undefined}
              aria-describedby={errors.to ? fieldId('to-error') : undefined}
            />
            {#if errors.to}
              <p id={fieldId('to-error')} class="error">
                {t(`people.attendees.away.${errors.to}`)}
              </p>
            {/if}
          </div>
        </div>
        <div class="buttons">
          <button type="submit" class="primary">{t('people.attendees.away.save')}</button>
          <button type="button" onclick={backToAdd}>{t('people.attendees.away.cancel')}</button>
        </div>
      </fieldset>
    </form>
  {:else}
    <button
      type="button"
      class="link"
      aria-label={t('people.attendees.away.addLabel', { name })}
      bind:this={addButton}
      onclick={startAdding}
    >
      {t('people.attendees.away.add')}
    </button>
  {/if}

  <!-- Outside the form, so an Escape in its question doesn't reach the form's fields. -->
  {#if unsaved}
    <UnsavedGuard {unsaved} message={t('people.attendees.away.leaveMessage', { name })} />
  {/if}
</div>

<style>
  .away {
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    gap: var(--space-1);
    margin-block-start: var(--space-1);
  }

  ul {
    display: flex;
    flex-direction: column;
    gap: var(--space-1);
    margin: 0;
    padding: 0;
    list-style: none;
  }

  li {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--space-2);
    color: var(--color-text-muted);
  }

  form,
  fieldset {
    inline-size: 100%;
  }

  fieldset {
    display: flex;
    flex-direction: column;
    gap: var(--space-2);
    box-sizing: border-box;
    margin: 0;
    padding: var(--space-2) var(--space-3);
    border: 1px solid var(--color-border);
    border-radius: var(--radius-md);
  }

  legend {
    padding: 0 var(--space-1);
    font-weight: var(--font-weight-bold);
  }

  .fields {
    display: flex;
    flex-wrap: wrap;
    gap: var(--space-2);
  }

  .field {
    display: flex;
    flex: 1 1 9rem;
    flex-direction: column;
    gap: var(--space-1);
    min-inline-size: 0;
  }

  label {
    font-size: var(--font-size-sm);
  }

  input {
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

  p {
    margin: 0;
  }

  .error {
    color: var(--color-danger);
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

  button.link {
    min-block-size: 2.75rem;
    padding: 0 var(--space-1);
    color: var(--color-primary);
    background: none;
    border: 0;
    text-decoration: underline;
  }

  .primary {
    color: var(--color-primary-text);
    background: var(--color-primary);
    border-color: var(--color-primary);
    font-weight: var(--font-weight-bold);
  }
</style>
