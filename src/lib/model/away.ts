// Away dates (DESIGN §2.2): the holiday-local date ranges an attendee isn't
// there. A new mealtime leaves out who's away on its date; an existing one is
// never changed, but one with an eater away that day is flagged. Pure, with
// `LocalDate`s compared as strings, which sort in date order.
import { isLocalDate } from './dates.js';

export interface DateRange {
  /** `LocalDate`, inclusive. */
  readonly from: string;
  /** `LocalDate`, inclusive, on or after `from`. */
  readonly to: string;
}

/** An attendee as far as away dates go. Stored before they existed, it has none. */
export interface AwayAttendee {
  readonly id: string;
  readonly awayDates?: readonly DateRange[];
}

export interface AwayRangeErrors {
  from?: 'dateRequired';
  to?: 'dateRequired' | 'toBeforeFrom';
}

/** Whether `attendee` is away on `date`, a `LocalDate`. */
export function isAwayOn(attendee: AwayAttendee, date: string): boolean {
  return (attendee.awayDates ?? []).some((range) => range.from <= date && date <= range.to);
}

/**
 * `attendeeIds` less the attendees away on `date`, in the same order: a new
 * mealtime's default eaters. An ID that isn't an attendee any more is kept.
 */
export function leaveOutAway(
  attendeeIds: readonly string[],
  attendees: readonly AwayAttendee[],
  date: string
): string[] {
  const away = new Set(attendees.filter((a) => isAwayOn(a, date)).map((a) => a.id));
  return attendeeIds.filter((id) => !away.has(id));
}

/**
 * The mealtime's eaters who are away on its date, in the holiday's attendee
 * order: what the meal editor and the planner flag. None while its time is
 * unfinished.
 */
export function awayEaters<A extends AwayAttendee>(
  mealtime: { readonly at: string; readonly attendeeIds: readonly string[] },
  attendees: readonly A[]
): A[] {
  const date = mealtime.at.slice(0, 10);
  if (!isLocalDate(date)) return [];
  const eating = new Set(mealtime.attendeeIds);
  return attendees.filter((a) => eating.has(a.id) && isAwayOn(a, date));
}

/**
 * The mealtime's cooks who are away on its date, in the holiday's attendee
 * order, as `awayEaters`: what the meal editor flags. None while its time is
 * unfinished.
 */
export function awayCooks<A extends AwayAttendee>(
  mealtime: { readonly at: string; readonly cookIds: readonly string[] },
  attendees: readonly A[]
): A[] {
  const date = mealtime.at.slice(0, 10);
  if (!isLocalDate(date)) return [];
  const cooking = new Set(mealtime.cookIds);
  return attendees.filter((a) => cooking.has(a.id) && isAwayOn(a, date));
}

const byDate = (a: DateRange, b: DateRange) =>
  a.from.localeCompare(b.from) || a.to.localeCompare(b.to);

const same = (a: DateRange, b: DateRange) => a.from === b.from && a.to === b.to;

/** `ranges` with `range` added, in date order; a range already there isn't repeated. */
export function addAwayDates(
  ranges: readonly DateRange[] | undefined,
  range: DateRange
): DateRange[] {
  const list = [...(ranges ?? [])];
  if (!list.some((r) => same(r, range))) list.push({ from: range.from, to: range.to });
  return list.sort(byDate);
}

/** `ranges` without `range`. */
export function removeAwayDates(
  ranges: readonly DateRange[] | undefined,
  range: DateRange
): DateRange[] {
  return (ranges ?? []).filter((r) => !same(r, range));
}

/** The checks on a range of away dates before adding it. */
export function awayRangeErrors(range: { from: string; to: string }): AwayRangeErrors {
  const errors: AwayRangeErrors = {};
  const fromValid = isLocalDate(range.from);
  if (!fromValid) errors.from = 'dateRequired';
  if (!isLocalDate(range.to)) errors.to = 'dateRequired';
  else if (fromValid && range.to < range.from) errors.to = 'toBeforeFrom';
  return errors;
}
