<script lang="ts">
  import { formatDay } from '#lib/format/dates.js';
  import { t } from '#lib/i18n/en.js';
  import type { Mealtime } from '#lib/model/mealtimes.js';
  import PersonIcon from './PersonIcon.svelte';

  // Who's eating on each day of a series (DESIGN §7.4): a row per mealtime and
  // a column per attendee, with a toggle for each.
  let {
    attendees,
    mealtimes = $bindable(),
    onchange
  }: {
    attendees: readonly {
      readonly id: string;
      readonly name: string;
      readonly initials?: string;
    }[];
    /** One per day, sorted by date. */
    mealtimes: Mealtime[];
    /** After any change, with the new mealtimes. */
    onchange?: (mealtimes: Mealtime[]) => void;
  } = $props();

  const eats = (mealtime: Mealtime, attendeeId: string) =>
    mealtime.attendeeIds.includes(attendeeId);

  const wholeDay = (mealtime: Mealtime) => attendees.every((a) => eats(mealtime, a.id));
  const everyDay = (attendeeId: string) => mealtimes.every((m) => eats(m, attendeeId));

  /** Sets who eats on each mealtime, keeping the holiday's order. */
  function update(eating: (mealtime: Mealtime, attendeeId: string) => boolean) {
    const next = mealtimes.map((mealtime) => ({
      ...mealtime,
      attendeeIds: attendees.map((a) => a.id).filter((a) => eating(mealtime, a))
    }));
    mealtimes = next;
    onchange?.(next);
  }

  function setCell(mealtimeId: string, attendeeId: string, on: boolean) {
    update((m, a) => (m.id === mealtimeId && a === attendeeId ? on : eats(m, a)));
  }

  function toggleDay(mealtime: Mealtime) {
    const on = !wholeDay(mealtime);
    update((m, a) => (m.id === mealtime.id ? on : eats(m, a)));
  }

  function toggleAttendee(attendeeId: string) {
    const on = !everyDay(attendeeId);
    update((m, a) => (a === attendeeId ? on : eats(m, a)));
  }
</script>

<div class="scroll">
  <table>
    <caption class="visually-hidden">{t('meal.grid.caption')}</caption>
    <thead>
      <tr>
        <th scope="col" class="day">{t('meal.grid.day')}</th>
        {#each attendees as attendee, index (attendee.id)}
          <th scope="col">
            <span class="person"><PersonIcon {attendee} {index} decorative /></span>
            <span class="name">{attendee.name}</span>
            <button
              type="button"
              aria-pressed={everyDay(attendee.id)}
              aria-label={t('meal.grid.everyDayLabel', { name: attendee.name })}
              onclick={() => toggleAttendee(attendee.id)}
            >
              {t('meal.grid.everyDay')}
            </button>
          </th>
        {/each}
      </tr>
    </thead>
    <tbody>
      {#each mealtimes as mealtime (mealtime.id)}
        {@const day = formatDay(mealtime.at.slice(0, 10))}
        <tr>
          <th scope="row" class="day">
            <span class="name">{day}</span>
            <button
              type="button"
              aria-pressed={wholeDay(mealtime)}
              aria-label={t('meal.grid.everyoneLabel', { day })}
              onclick={() => toggleDay(mealtime)}
            >
              {t('meal.grid.everyone')}
            </button>
          </th>
          {#each attendees as attendee (attendee.id)}
            <td>
              <input
                type="checkbox"
                checked={eats(mealtime, attendee.id)}
                aria-label={t('meal.grid.cell', { name: attendee.name, day })}
                data-cell="{mealtime.id} {attendee.id}"
                onchange={(event) => setCell(mealtime.id, attendee.id, event.currentTarget.checked)}
              />
            </td>
          {/each}
        </tr>
      {/each}
    </tbody>
  </table>
</div>

<style>
  /* Phones scroll the grid sideways, keeping the day column in view. */
  .scroll {
    /* Its visually hidden text is absolute: contained here, it scrolls with
       the table instead of widening the page. */
    position: relative;
    max-inline-size: 100%;
    overflow-x: auto;
  }

  table {
    border-collapse: separate;
    border-spacing: 0;
  }

  th,
  td {
    padding: var(--space-1) var(--space-2);
    border-block-end: 1px solid var(--color-border);
    text-align: center;
    vertical-align: middle;
  }

  th {
    font-weight: var(--font-weight-bold);
  }

  thead th {
    vertical-align: bottom;
  }

  th > .name {
    display: block;
    white-space: nowrap;
  }

  /* The icon sits centred above the name, keeping the column narrow. */
  th > .person {
    display: flex;
    justify-content: center;
    margin-block-end: var(--space-1);
  }

  .day {
    position: sticky;
    inset-inline-start: 0;
    z-index: 1;
    text-align: start;
    background: var(--color-surface);
    border-inline-end: 1px solid var(--color-border);
  }

  th.day {
    white-space: nowrap;
  }

  td {
    min-inline-size: 4rem;
  }

  input[type='checkbox'] {
    inline-size: 1.25rem;
    block-size: 1.25rem;
    margin: var(--space-3);
    accent-color: var(--color-primary);
    cursor: pointer;
  }

  button {
    font: inherit;
    font-size: var(--font-size-sm);
    font-weight: var(--font-weight-normal);
    cursor: pointer;
    min-block-size: 2.75rem;
    margin-block-start: var(--space-1);
    padding: var(--space-1) var(--space-2);
    white-space: nowrap;
    color: var(--color-text);
    background: var(--color-surface);
    border: 1px solid var(--color-border);
    border-radius: var(--radius-md);
  }

  button[aria-pressed='true'] {
    color: var(--color-primary-text);
    background: var(--color-primary);
    border-color: var(--color-primary);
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
