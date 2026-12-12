import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { addDays, dateOf, daysBetween } from './index.js';

const RUNS = { numRuns: 500, ...(process.env.CI ? { seed: 20270101 } : {}) };

/** Any date from 1900 to 2199, written as a LocalDate. */
const localDate = fc
  .date({
    min: new Date('1900-01-01T00:00Z'),
    max: new Date('2199-12-31T00:00Z'),
    noInvalidDate: true
  })
  .map((d) => d.toISOString().slice(0, 10));
const days = fc.integer({ min: -40_000, max: 40_000 });

/** The test's oracle: the same sum done with `Date`, which the engine can't use. */
const utcAddDays = (date: string, n: number) =>
  new Date(Date.parse(`${date}T00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);

describe('addDays', () => {
  it.each([
    ['2027-01-31', 1, '2027-02-01'],
    ['2027-04-30', 1, '2027-05-01'],
    ['2027-05-01', -1, '2027-04-30'],
    ['2026-12-31', 1, '2027-01-01'],
    ['2027-01-01', -1, '2026-12-31'],
    ['2026-12-30', 5, '2027-01-04'],
    ['2028-02-28', 1, '2028-02-29'],
    ['2028-02-29', 1, '2028-03-01'],
    ['2028-03-01', -1, '2028-02-29'],
    ['2027-02-28', 1, '2027-03-01'],
    ['2027-03-01', -1, '2027-02-28'],
    ['2100-02-28', 1, '2100-03-01'],
    ['2000-02-28', 1, '2000-02-29'],
    ['2027-01-05', 0, '2027-01-05'],
    ['2027-01-05', -10, '2026-12-26'],
    ['2027-01-01', 365, '2028-01-01'],
    ['2028-01-01', 366, '2029-01-01']
  ])('%s plus %i days is %s', (date, n, expected) => {
    expect(addDays(date, n)).toBe(expected);
  });

  it('agrees with UTC date arithmetic', () => {
    fc.assert(
      fc.property(localDate, days, (date, n) => {
        expect(addDays(date, n)).toBe(utcAddDays(date, n));
      }),
      RUNS
    );
  });
});

describe('daysBetween', () => {
  it.each([
    ['2027-01-05', '2027-01-05', 0],
    ['2027-01-31', '2027-02-01', 1],
    ['2027-02-01', '2027-01-31', -1],
    ['2026-12-31', '2027-01-01', 1],
    ['2027-01-01', '2026-12-31', -1],
    ['2028-02-28', '2028-03-01', 2],
    ['2027-02-28', '2027-03-01', 1],
    ['2027-01-01', '2028-01-01', 365],
    ['2028-01-01', '2029-01-01', 366]
  ])('from %s to %s is %i', (a, b, expected) => {
    expect(daysBetween(a, b)).toBe(expected);
  });

  it('undoes addDays', () => {
    fc.assert(
      fc.property(localDate, days, (date, n) => {
        expect(daysBetween(date, addDays(date, n))).toBe(n);
      }),
      RUNS
    );
  });

  it('is antisymmetric', () => {
    fc.assert(
      fc.property(localDate, localDate, (a, b) => {
        expect(daysBetween(a, b) + daysBetween(b, a)).toBe(0);
      }),
      RUNS
    );
  });
});

describe('dateOf', () => {
  it('takes the date part of a LocalDateTime', () => {
    expect(dateOf('2027-01-05T18:30')).toBe('2027-01-05');
  });
});
