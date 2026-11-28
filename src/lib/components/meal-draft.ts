// The meal editor's working copy (DESIGN §7.4): what it saves, and the checks
// before saving, in One day and Several days.
import type { Schemas } from '#lib/api/client.js';
import { formatShortDate, formatShortDateRange } from '#lib/format/dates.js';
import { t } from '#lib/i18n/en.js';
import { datesFrom, isLocalDate } from '#lib/model/dates.js';
import {
  rangeErrors,
  rangeOf,
  regenerate,
  type Mealtime,
  type MealtimeRange,
  type RangeErrors
} from '#lib/model/mealtimes.js';
import type { MealSlot } from '#lib/model/slots.js';
import { nameError, type NameError } from './names.js';

export interface MealDraft {
  name: string;
  slot: MealSlot;
  recipeId: string | null;
  /** Several days (a from and a to date), or One day. */
  several: boolean;
  /** The date, or in Several days the from date: `LocalDate`, or `""` while the input is empty. */
  date: string;
  /** Several days' to date, as `date`. */
  to: string;
  /** `HH:mm`, or `""` while the time input is empty. */
  time: string;
  /**
   * The mealtimes, sorted by date. One day edits the first, and saves only
   * it. Several days has one per day, regenerated whenever the range is valid.
   */
  mealtimes: Mealtime[];
  /**
   * Days a range change removed in this edit. Typing a date can pass through
   * a shorter range on its way, so a day that comes back is restored as it was.
   */
  removedDays: Mealtime[];
}

export type MealFields = Omit<Schemas['MealInput'], 'version'>;

export interface MealErrors {
  name?: NameError;
  date?: 'dateRequired';
  to?: RangeErrors['to'];
  time?: 'timeRequired';
}

/**
 * `"2027-01-01"`, `dinner` → `"1 Jan Dinner"`, and a range
 * `{ from: "2027-01-01", to: "2027-01-05" }`, `lunch` → `"1–5 Jan Lunch"`
 * (DESIGN §2.2, §7.4). An unfinished range is named by its from date.
 */
export function suggestName(when: string | { from: string; to: string }, slot: MealSlot): string {
  const slotName = t(`slots.${slot}`);
  const { from, to } = typeof when === 'string' ? { from: when, to: when } : when;
  if (!isLocalDate(from)) return slotName;
  const date =
    isLocalDate(to) && to >= from ? formatShortDateRange(from, to) : formatShortDate(from);
  return t('meal.suggestedName', { date, slot: slotName });
}

/** The name the draft would be given: by its date, or by its range in Several days. */
export function suggestedName(draft: MealDraft): string {
  return suggestName(draft.several ? { from: draft.date, to: draft.to } : draft.date, draft.slot);
}

const rangeOfDraft = (draft: MealDraft): MealtimeRange => ({
  from: draft.date,
  to: draft.to,
  time: draft.time
});

const dateOf = (mealtime: { readonly at: string }) => mealtime.at.slice(0, 10);

/**
 * A stored series in Several days: its range, and one mealtime per day from
 * `regenerate` (the first per date, at the first mealtime's time).
 */
export function severalDays(
  mealtimes: readonly Mealtime[],
  everyone: readonly string[],
  newId: () => string
): Pick<MealDraft, 'several' | 'date' | 'to' | 'time' | 'mealtimes'> {
  const range = rangeOf(mealtimes) ?? { from: '', to: '', time: '' };
  return {
    several: true,
    date: range.from,
    to: range.to,
    time: range.time,
    mealtimes: regenerate(mealtimes, range, everyone, newId)
  };
}

/**
 * The mealtimes for the draft's range (`regenerate`), bringing back as they
 * were any days removed earlier in this edit. An unfinished range changes
 * nothing.
 */
export function withRange(
  draft: MealDraft,
  everyone: readonly string[],
  newId: () => string
): Pick<MealDraft, 'mealtimes' | 'removedDays'> {
  const range = rangeOfDraft(draft);
  if (hasErrors(rangeErrors(range))) {
    return { mealtimes: draft.mealtimes, removedDays: draft.removedDays };
  }
  const inRange = new Set(datesFrom(range.from, range.to));
  const current = new Set(draft.mealtimes.map(dateOf));
  const returning = draft.removedDays.filter(
    (mealtime) => inRange.has(dateOf(mealtime)) && !current.has(dateOf(mealtime))
  );
  const mealtimes = regenerate([...draft.mealtimes, ...returning], range, everyone, newId);
  const kept = new Set(mealtimes.map(dateOf));
  // The latest removal of a date wins.
  const removed = new Map(
    [...draft.removedDays, ...draft.mealtimes].map((mealtime) => [dateOf(mealtime), mealtime])
  );
  return {
    mealtimes,
    removedDays: [...removed.values()].filter((mealtime) => !kept.has(dateOf(mealtime)))
  };
}

/**
 * The removed days once `sent` has saved. Days removed before the save are
 * gone for good, so a day added back later is a new one, from the nearest
 * day. Days the save still sent were removed while it was in flight: that's
 * an unsaved edit, so they can still come back as they were.
 */
export function afterSave(
  draft: Pick<MealDraft, 'removedDays'>,
  sent: Pick<MealFields, 'mealtimes'>
): Pick<MealDraft, 'removedDays'> {
  const saved = new Set(sent.mealtimes.map((mealtime) => mealtime.id));
  return { removedDays: draft.removedDays.filter((mealtime) => saved.has(mealtime.id)) };
}

const isTime = (value: string) => /^([01]\d|2[0-3]):[0-5]\d$/u.test(value);
const isDateTime = (at: string) =>
  at.length === 16 && at[10] === 'T' && isLocalDate(at.slice(0, 10)) && isTime(at.slice(11));

/**
 * One day → Several days: the series starts as the one mealtime, to the same
 * date, at the draft's date and time. While those are unfinished, the
 * mealtime stays as it was, so the grid shows the last valid day; one with no
 * valid date at all is dropped, and the range starts afresh.
 */
export function toSeveralDays(draft: MealDraft): Pick<MealDraft, 'several' | 'to' | 'mealtimes'> {
  const [first] = draft.mealtimes;
  const at = `${draft.date}T${draft.time}`;
  const mealtimes = !first
    ? []
    : isDateTime(at)
      ? [{ ...first, at }]
      : isDateTime(first.at)
        ? [first]
        : [];
  return { several: true, to: draft.date, mealtimes };
}

export function mealErrors(draft: MealDraft): MealErrors {
  const errors: MealErrors = {};
  const name = nameError(draft.name);
  if (name) errors.name = name;
  if (draft.several) {
    const range = rangeErrors(rangeOfDraft(draft));
    if (range.from) errors.date = range.from;
    if (range.to) errors.to = range.to;
    if (range.time) errors.time = range.time;
    return errors;
  }
  if (!isLocalDate(draft.date)) errors.date = 'dateRequired';
  if (!isTime(draft.time)) errors.time = 'timeRequired';
  return errors;
}

export const hasErrors = (errors: object) => Object.keys(errors).length > 0;

/**
 * What a save sends: every mealtime in Several days, or the first, at the
 * draft's date and time, in One day. Attendees are the holiday's, in its
 * order.
 */
export function mealFields(
  draft: MealDraft,
  attendees: readonly { readonly id: string }[]
): MealFields {
  const [first] = draft.mealtimes;
  const mealtimes = draft.several
    ? draft.mealtimes
    : first
      ? [{ ...first, at: `${draft.date}T${draft.time}` }]
      : [];
  return {
    name: draft.name.trim(),
    slot: draft.slot,
    recipeId: draft.recipeId,
    mealtimes: mealtimes.map((mealtime) => {
      const ticked = new Set(mealtime.attendeeIds);
      return {
        id: mealtime.id,
        at: mealtime.at,
        attendeeIds: attendees.map((a) => a.id).filter((id) => ticked.has(id))
      };
    })
  };
}
