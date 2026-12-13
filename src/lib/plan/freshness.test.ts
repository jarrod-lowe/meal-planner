import { describe, expect, it } from 'vitest';
import type { Batch, BatchTake } from '#lib/engine/index.js';
import { t } from '#lib/i18n/en.js';
import {
  USE_SOON_DAYS,
  daysLeftText,
  isUseSoon,
  pastKeepText,
  remainingAt,
  tripBatchStale
} from './freshness.js';

describe('daysLeftText and isUseSoon', () => {
  const offFrom = '2027-01-05';

  it.each([
    ['2027-01-08', t('freshness.goneOffDays', { days: 3 }), false],
    ['2027-01-07', t('freshness.goneOffDays', { days: 2 }), false],
    ['2027-01-06', t('freshness.goneOffDay'), false],
    ['2027-01-05', t('freshness.goneOffToday'), false],
    ['2027-01-04', t('freshness.offTomorrow'), true],
    ['2027-01-03', t('freshness.offInDays', { days: 2 }), true],
    ['2027-01-02', t('freshness.offInDays', { days: 3 }), true],
    ['2027-01-01', undefined, false],
    ['2026-12-20', undefined, false]
  ])('on %s says %j, use soon %s', (date, text, useSoon) => {
    expect(daysLeftText(offFrom, date)).toBe(text);
    expect(isUseSoon(offFrom, date)).toBe(useSoon);
  });

  it('reads as the table says', () => {
    expect(daysLeftText(offFrom, '2027-01-07')).toBe('May have gone off 2 days ago');
    expect(daysLeftText(offFrom, '2027-01-06')).toBe('May have gone off 1 day ago');
    expect(daysLeftText(offFrom, '2027-01-05')).toBe('May have gone off today');
    expect(daysLeftText(offFrom, '2027-01-04')).toBe('May go off tomorrow');
    expect(daysLeftText(offFrom, '2027-01-03')).toBe('May go off in 2 days');
  });

  it('counts calendar days across a month end', () => {
    expect(daysLeftText('2027-02-01', '2027-01-30')).toBe('May go off in 2 days');
    expect(daysLeftText('2027-01-30', '2027-02-01')).toBe('May have gone off 2 days ago');
    expect(isUseSoon('2027-02-02', '2027-01-30')).toBe(true);
    expect(isUseSoon('2027-02-03', '2027-01-30')).toBe(false);
  });

  it('calls 3 days soon', () => {
    expect(USE_SOON_DAYS).toBe(3);
  });
});

describe('remainingAt', () => {
  const take = (at: string, quantity: number): BatchTake => ({
    at,
    source: { type: 'mealtime', mealtimeId: `mt-${at}`, mealId: 'meal' },
    quantity
  });
  const batch = (at: string, quantity: number, takes: BatchTake[] = []): Batch => ({
    source: { type: 'manual', stockChangeId: `change-${at}` },
    at,
    goodThrough: '2027-01-03',
    offFrom: '2027-01-04',
    quantity,
    assumed: false,
    takes
  });

  const first = batch('2027-01-01T09:00', 3, [
    take('2027-01-01T18:00', 1),
    take('2027-01-02T18:00', 2)
  ]);
  const second = batch('2027-01-02T09:00', 4, [take('2027-01-02T18:00', 1)]);

  it('has nothing before any batch', () => {
    expect(remainingAt([first, second], '2027-01-01T08:00')).toEqual([]);
  });

  it('takes away only what was taken at or before the time', () => {
    expect(remainingAt([first, second], '2027-01-01T18:00')).toEqual([
      { batch: first, quantity: 2 }
    ]);
    expect(remainingAt([first, second], '2027-01-02T12:00')).toEqual([
      { batch: first, quantity: 2 },
      { batch: second, quantity: 4 }
    ]);
  });

  it('drops a batch that has been used up', () => {
    expect(remainingAt([first, second], '2027-01-02T18:00')).toEqual([
      { batch: second, quantity: 3 }
    ]);
  });

  it('has nothing for no batches', () => {
    expect(remainingAt(undefined, '2027-01-02T18:00')).toEqual([]);
  });
});

describe('pastKeepText', () => {
  it('names the keep time, singular for 1 day and in words for 0', () => {
    expect(pastKeepText(3)).toBe('past its 3 days');
    expect(pastKeepText(1)).toBe('past its 1 day');
    expect(pastKeepText(0)).toBe(t('freshness.pastSameDay'));
  });
});

describe('tripBatchStale', () => {
  const tripId = 'trip-big';
  const mealtime = (at: string, quantity: number): BatchTake => ({
    at,
    source: { type: 'mealtime', mealtimeId: `mt-${at}`, mealId: 'meal' },
    quantity
  });
  const removal = (at: string, quantity: number): BatchTake => ({
    at,
    source: { type: 'manual', stockChangeId: `rm-${at}` },
    quantity
  });
  /** Bought Sat 26 Dec, keeping 3 days: good through Tue 29, off from Wed 30. */
  const tripBatch = (takes: BatchTake[], id = tripId): Batch => ({
    source: { type: 'trip', tripId: id, assumed: true },
    at: '2026-12-26T10:00',
    goodThrough: '2026-12-29',
    offFrom: '2026-12-30',
    quantity: 6,
    assumed: true,
    takes
  });

  it('sums the trip batch’s mealtime takes on or after its off-from date, with their dates', () => {
    const batch = tripBatch([
      mealtime('2026-12-27T12:00', 1),
      mealtime('2026-12-29T12:00', 1),
      mealtime('2026-12-30T12:00', 1),
      mealtime('2026-12-31T12:00', 1),
      mealtime('2027-01-01T12:00', 1)
    ]);

    expect(tripBatchStale([batch], tripId)).toEqual({
      quantity: 3,
      dates: ['2026-12-30', '2026-12-31', '2027-01-01']
    });
  });

  it('gives one date once, for two mealtimes on it', () => {
    const batch = tripBatch([mealtime('2026-12-30T08:00', 1), mealtime('2026-12-30T12:00', 0.5)]);

    expect(tripBatchStale([batch], tripId)).toEqual({ quantity: 1.5, dates: ['2026-12-30'] });
  });

  it('is undefined with nothing stale, for removals, and for another trip’s batch', () => {
    expect(tripBatchStale([tripBatch([mealtime('2026-12-29T12:00', 1)])], tripId)).toBeUndefined();
    expect(tripBatchStale([tripBatch([removal('2026-12-31T12:00', 2)])], tripId)).toBeUndefined();
    expect(
      tripBatchStale([tripBatch([mealtime('2026-12-31T12:00', 1)], 'other')], tripId)
    ).toBeUndefined();
    expect(tripBatchStale(undefined, tripId)).toBeUndefined();
  });
});
