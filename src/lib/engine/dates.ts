// Calendar-day arithmetic on `LocalDate` strings ("YYYY-MM-DD"), for freshness
// (DESIGN §3). Plain integer arithmetic on the proleptic Gregorian calendar,
// after Howard Hinnant's `days_from_civil` and `civil_from_days`, so the
// engine needs neither `Date` nor a date library.
import type { LocalDate, LocalDateTime } from './types.js';

const DAYS_PER_ERA = 146_097;
const YEARS_PER_ERA = 400;

/** Days since 1970-01-01 of a date. */
function toDayNumber(date: LocalDate): number {
  const [y = 0, m = 1, d = 1] = date.split('-').map(Number);
  const year = m <= 2 ? y - 1 : y;
  const era = Math.floor(year / YEARS_PER_ERA);
  const yearOfEra = year - era * YEARS_PER_ERA;
  const dayOfYear = Math.floor((153 * (m + (m > 2 ? -3 : 9)) + 2) / 5) + d - 1;
  const dayOfEra =
    yearOfEra * 365 + Math.floor(yearOfEra / 4) - Math.floor(yearOfEra / 100) + dayOfYear;
  return era * DAYS_PER_ERA + dayOfEra - 719_468;
}

/** The date of a day number since 1970-01-01. */
function fromDayNumber(dayNumber: number): LocalDate {
  const z = dayNumber + 719_468;
  const era = Math.floor(z / DAYS_PER_ERA);
  const dayOfEra = z - era * DAYS_PER_ERA;
  const yearOfEra = Math.floor(
    (dayOfEra -
      Math.floor(dayOfEra / 1460) +
      Math.floor(dayOfEra / 36_524) -
      Math.floor(dayOfEra / 146_096)) /
      365
  );
  const dayOfYear =
    dayOfEra - (365 * yearOfEra + Math.floor(yearOfEra / 4) - Math.floor(yearOfEra / 100));
  const mp = Math.floor((5 * dayOfYear + 2) / 153);
  const day = dayOfYear - Math.floor((153 * mp + 2) / 5) + 1;
  const month = mp < 10 ? mp + 3 : mp - 9;
  const year = yearOfEra + era * YEARS_PER_ERA + (month <= 2 ? 1 : 0);
  return `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

/** `"2026-12-31"`, 1 → `"2027-01-01"`; `n` may be negative. */
export function addDays(date: LocalDate, n: number): LocalDate {
  return fromDayNumber(toDayNumber(date) + n);
}

/** Calendar days from `a` to `b`: `b − a`, negative when `b` is earlier. */
export function daysBetween(a: LocalDate, b: LocalDate): number {
  return toDayNumber(b) - toDayNumber(a);
}

/** The date part of a `LocalDateTime`: `"2027-01-05T18:30"` → `"2027-01-05"`. */
export function dateOf(at: LocalDateTime): LocalDate {
  return at.slice(0, 10);
}
