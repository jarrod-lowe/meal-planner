import { describe, expect, it } from 'vitest';
import {
  formatDate,
  formatDateRange,
  formatDay,
  formatShortDate,
  formatShortDateRange
} from './dates';

describe('formatDate', () => {
  it('formats a LocalDate without shifting it by the time zone', () => {
    expect(formatDate('2027-01-01')).toBe('1 Jan 2027');
  });
});

describe('formatDateRange', () => {
  it('shares the month and year within one month', () => {
    expect(formatDateRange('2026-12-26', '2026-12-31')).toBe('26 – 31 Dec 2026');
  });

  it('spans years', () => {
    expect(formatDateRange('2026-12-26', '2027-01-02')).toBe('26 Dec 2026 – 2 Jan 2027');
  });

  it('shows one date for a one-day holiday', () => {
    expect(formatDateRange('2027-01-01', '2027-01-01')).toBe('1 Jan 2027');
  });
});

describe('formatShortDate', () => {
  it('gives the day and short month, without the year', () => {
    expect(formatShortDate('2027-01-01')).toBe('1 Jan');
    expect(formatShortDate('2026-12-26')).toBe('26 Dec');
  });
});

describe('formatDay', () => {
  it('gives the weekday, day and short month', () => {
    expect(formatDay('2026-12-26')).toBe('Sat 26 Dec');
  });
});

describe('formatShortDateRange', () => {
  it('shows one date for one day', () => {
    expect(formatShortDateRange('2027-01-01', '2027-01-01')).toBe('1 Jan');
  });

  it('shares the month within one month', () => {
    expect(formatShortDateRange('2027-01-01', '2027-01-05')).toBe('1–5 Jan');
  });

  it('shows both months across months', () => {
    expect(formatShortDateRange('2027-01-30', '2027-02-03')).toBe('30 Jan–3 Feb');
  });

  it('shows the years only when they differ', () => {
    expect(formatShortDateRange('2026-12-30', '2027-01-03')).toBe('30 Dec 2026–3 Jan 2027');
  });
});

describe('an unfinished date', () => {
  // Inputs can hold an empty or impossible date while the user types.
  it.each(['', 'T18:30', '2027-02-30', '2027-1-1'])(
    'formats %o as nothing, without throwing',
    (date) => {
      expect(formatDate(date)).toBe('');
      expect(formatDay(date)).toBe('');
      expect(formatShortDate(date)).toBe('');
      expect(formatDateRange(date, '2027-01-01')).toBe('');
      expect(formatDateRange('2027-01-01', date)).toBe('');
      expect(formatShortDateRange(date, '2027-01-01')).toBe('');
      expect(formatShortDateRange('2027-01-01', date)).toBe('');
    }
  );
});
