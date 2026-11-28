// Display formats for `LocalDate`s (DESIGN §1). A LocalDate has no time zone,
// so it's formatted as a UTC date, which never shifts it a day either way.
// An unfinished date (empty or impossible, while the user types) formats as
// nothing, so a half-filled form never throws.
import { isLocalDate } from '#lib/model/dates.js';

const dateFormat = new Intl.DateTimeFormat('en-GB', {
  day: 'numeric',
  month: 'short',
  year: 'numeric',
  timeZone: 'UTC'
});

function toDate(localDate: string): Date {
  const [year = 0, month = 1, day = 1] = localDate.split('-').map(Number);
  return new Date(Date.UTC(year, month - 1, day));
}

/** `"2027-01-01"` → `"1 Jan 2027"`. */
export function formatDate(localDate: string): string {
  if (!isLocalDate(localDate)) return '';
  return dateFormat.format(toDate(localDate));
}

/** `"2026-12-26"`, `"2027-01-02"` → `"26 Dec 2026 – 2 Jan 2027"`, sharing what the two have in common. */
export function formatDateRange(start: string, end: string): string {
  if (!isLocalDate(start) || !isLocalDate(end)) return '';
  // ICU puts thin and no-break spaces around the dash; plain spaces read the same.
  return dateFormat.formatRange(toDate(start), toDate(end)).replace(/\s+/gu, ' ');
}

const shortDateFormat = new Intl.DateTimeFormat('en-GB', {
  day: 'numeric',
  month: 'short',
  timeZone: 'UTC'
});

const dayFormat = new Intl.DateTimeFormat('en-GB', {
  weekday: 'short',
  day: 'numeric',
  month: 'short',
  timeZone: 'UTC'
});

/** `"2027-01-01"` → `"1 Jan"`, as in suggested meal names. */
export function formatShortDate(localDate: string): string {
  if (!isLocalDate(localDate)) return '';
  return shortDateFormat.format(toDate(localDate));
}

/**
 * A range for suggested meal names: `"1–5 Jan"`, `"30 Jan–3 Feb"`, or
 * `"30 Dec 2026–3 Jan 2027"` when the years differ; `"1 Jan"` for one day.
 */
export function formatShortDateRange(start: string, end: string): string {
  if (!isLocalDate(start) || !isLocalDate(end)) return '';
  if (start === end) return formatShortDate(start);
  const [startYear, startMonth] = start.split('-');
  const [endYear, endMonth] = end.split('-');
  if (startYear !== endYear) return `${formatDate(start)}–${formatDate(end)}`;
  if (startMonth !== endMonth) return `${formatShortDate(start)}–${formatShortDate(end)}`;
  return `${String(toDate(start).getUTCDate())}–${formatShortDate(end)}`;
}

/** `"2026-12-26"` → `"Sat 26 Dec"`, for the planner's rows. */
export function formatDay(localDate: string): string {
  if (!isLocalDate(localDate)) return '';
  return dayFormat.format(toDate(localDate)).replace(',', '');
}
