// Range rules for a meal's mealtimes in the meal editor's Several days mode
// (DESIGN §7.4, docs/plans/PHASE_5.md "Range rules"). Pure, so they can be
// tested without the editor.
import { leaveOutAway, type AwayAttendee } from './away.js';
import { addDays, datesFrom, isLocalDate } from './dates.js';

export interface Mealtime {
  id: string;
  /** `LocalDateTime`, `"YYYY-MM-DDTHH:mm"`. */
  at: string;
  attendeeIds: string[];
  cookIds: string[];
  helpYourself: boolean;
}

export interface MealtimeRange {
  /** `LocalDate`, or `""` while the input is empty. */
  from: string;
  /** `LocalDate`, or `""` while the input is empty. */
  to: string;
  /** `HH:mm`, or `""` while the input is empty. */
  time: string;
}

export interface RangeErrors {
  from?: 'dateRequired';
  to?: 'dateRequired' | 'toBeforeFrom' | 'tooManyDays';
  time?: 'timeRequired';
}

/** The most days in a range: the API's limit on a meal's mealtimes. */
export const maxRangeDays = 100;

const timePattern = /^([01]\d|2[0-3]):[0-5]\d$/u;

const dateOf = (mealtime: { readonly at: string }) => mealtime.at.slice(0, 10);

/** The first mealtime per date, by time, sorted by date. */
function firstPerDate(mealtimes: readonly Mealtime[]): Mealtime[] {
  const byDate = new Map<string, Mealtime>();
  for (const mealtime of [...mealtimes].sort((a, b) => a.at.localeCompare(b.at))) {
    if (!byDate.has(dateOf(mealtime))) byDate.set(dateOf(mealtime), mealtime);
  }
  return [...byDate.values()];
}

/** The checks on a range before regenerating from it. */
export function rangeErrors(range: MealtimeRange): RangeErrors {
  const errors: RangeErrors = {};
  const fromValid = isLocalDate(range.from);
  if (!fromValid) errors.from = 'dateRequired';
  if (!isLocalDate(range.to)) errors.to = 'dateRequired';
  else if (fromValid && range.to < range.from) errors.to = 'toBeforeFrom';
  else if (fromValid && range.to > addDays(range.from, maxRangeDays - 1)) errors.to = 'tooManyDays';
  if (!timePattern.test(range.time)) errors.time = 'timeRequired';
  return errors;
}

/**
 * The editor's range for a stored meal: its first and last dates, and the
 * first mealtime's time. `null` for a meal without mealtimes.
 */
export function rangeOf(mealtimes: readonly Mealtime[]): MealtimeRange | null {
  const days = firstPerDate(mealtimes);
  const first = days[0];
  const last = days.at(-1);
  if (!first || !last) return null;
  return { from: dateOf(first), to: dateOf(last), time: first.at.slice(11, 16) };
}

/**
 * One mealtime per day of `range`, sorted by date. A day already in range
 * keeps its mealtime ID, attendees, cooks and help yourself, and takes the new
 * time. A new day copies the attendees and help yourself of the nearest
 * existing day (the earlier one on a tie), or `everyone` and `false` when
 * there are none, less the `attendees` away on its date (DESIGN §2.2); it has
 * no cooks. A range with errors leaves the mealtimes as they are, sorted.
 */
export function regenerate(
  mealtimes: readonly Mealtime[],
  range: MealtimeRange,
  everyone: readonly string[],
  newId: () => string,
  attendees: readonly AwayAttendee[] = []
): Mealtime[] {
  const existing = firstPerDate(mealtimes);
  if (Object.keys(rangeErrors(range)).length > 0) {
    return [...mealtimes]
      .sort((a, b) => a.at.localeCompare(b.at))
      .map((mealtime) => ({
        ...mealtime,
        attendeeIds: [...mealtime.attendeeIds],
        cookIds: [...mealtime.cookIds]
      }));
  }
  const byDate = new Map(existing.map((mealtime) => [dateOf(mealtime), mealtime]));
  return datesFrom(range.from, range.to).map((date) => {
    const at = `${date}T${range.time}`;
    const kept = byDate.get(date);
    if (kept) {
      return {
        id: kept.id,
        at,
        attendeeIds: [...kept.attendeeIds],
        cookIds: [...kept.cookIds],
        helpYourself: kept.helpYourself
      };
    }
    const near = nearest(existing, date);
    return {
      id: newId(),
      at,
      attendeeIds: leaveOutAway(near?.attendeeIds ?? everyone, attendees, date),
      cookIds: [],
      helpYourself: near?.helpYourself ?? false
    };
  });
}

/** The mealtime whose date is closest to `date`, the earlier one on a tie. */
function nearest(days: readonly Mealtime[], date: string): Mealtime | undefined {
  let best: { mealtime: Mealtime; distance: number } | undefined;
  for (const mealtime of days) {
    const distance = daysBetween(dateOf(mealtime), date);
    // `days` is sorted by date, so a tie keeps the earlier one.
    if (!best || distance < best.distance) best = { mealtime, distance };
  }
  return best?.mealtime;
}

function daysBetween(a: string, b: string): number {
  const [from, to] = a < b ? [a, b] : [b, a];
  return datesFrom(from, to).length - 1;
}
