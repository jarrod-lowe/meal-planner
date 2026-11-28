import { describe, expect, it } from 'vitest';
import type { Shortfall } from '#lib/engine/index.js';
import { shortfallCards } from './shortfall-cards.js';

const short = (
  mealtimeId: string,
  ingredientId: string,
  overrides: Partial<Shortfall> = {}
): Shortfall => ({
  mealtimeId,
  mealId: `meal-${mealtimeId}`,
  ingredientId,
  at: '2027-01-03T18:30',
  needed: 3,
  available: 1,
  missing: 2,
  past: false,
  ...overrides
});

describe('shortfallCards', () => {
  it('gives no cards for no shortfalls', () => {
    expect(shortfallCards([])).toEqual({ upcoming: [], past: [] });
  });

  it('groups a mealtime’s shortfalls into one card, keeping their order', () => {
    const beans = short('mt-1', 'beans');
    const rice = short('mt-1', 'rice', { needed: 2, available: 0, missing: 2 });

    const { upcoming } = shortfallCards([beans, rice]);

    expect(upcoming).toEqual([
      { mealtimeId: 'mt-1', mealId: 'meal-mt-1', at: '2027-01-03T18:30', shortfalls: [beans, rice] }
    ]);
  });

  it('orders cards by each mealtime’s first shortfall', () => {
    // The plan's order: by time, then ingredient name.
    const { upcoming } = shortfallCards([
      short('mt-b', 'apples', { at: '2027-01-03T18:30' }),
      short('mt-a', 'beans', { at: '2027-01-03T18:30' }),
      short('mt-b', 'carrots', { at: '2027-01-03T18:30' }),
      short('mt-c', 'apples', { at: '2027-01-04T12:00' })
    ]);

    expect(upcoming.map((card) => card.mealtimeId)).toEqual(['mt-b', 'mt-a', 'mt-c']);
    expect(upcoming[0]?.shortfalls.map((s) => s.ingredientId)).toEqual(['apples', 'carrots']);
  });

  it('puts past mealtimes’ cards apart from upcoming ones', () => {
    const { upcoming, past } = shortfallCards([
      short('mt-old', 'beans', { at: '2027-01-01T08:00', past: true }),
      short('mt-new', 'beans', { at: '2027-01-03T18:30' }),
      short('mt-old', 'rice', { at: '2027-01-01T08:00', past: true })
    ]);

    expect(upcoming.map((card) => card.mealtimeId)).toEqual(['mt-new']);
    expect(past.map((card) => card.mealtimeId)).toEqual(['mt-old']);
    expect(past[0]?.shortfalls).toHaveLength(2);
  });
});
