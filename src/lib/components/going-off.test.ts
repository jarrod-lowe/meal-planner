import { describe, expect, it } from 'vitest';
import type { Batch, GoesOff, Meal, Mealtime, StaleUse } from '#lib/engine/index.js';
import {
  coveringTripFor,
  goingOffCards,
  goingOffMeals,
  onHand,
  suggestedTripAt,
  throwOutAt,
  tripWindow,
  upcomingGoesOff
} from './going-off.js';

const stale = (fields: Partial<StaleUse> = {}): StaleUse => ({
  mealtimeId: 'mt-1',
  mealId: 'meal-1',
  ingredientId: 'lettuce',
  at: '2026-12-16T12:00',
  quantity: 1,
  offFrom: '2026-12-16',
  batchAt: '2026-12-12T10:00',
  past: false,
  ...fields
});

describe('goingOffCards', () => {
  it('groups upcoming stale uses by batch, in the order of their first use', () => {
    const uses = [
      stale({ mealtimeId: 'mt-1', at: '2026-12-16T12:00' }),
      stale({ mealtimeId: 'mt-1', ingredientId: 'milk', quantity: 2 }),
      stale({ mealtimeId: 'mt-2', at: '2026-12-17T12:00', quantity: 2 }),
      stale({
        mealtimeId: 'mt-3',
        at: '2026-12-18T12:00',
        batchAt: '2026-12-14T10:00',
        offFrom: '2026-12-18'
      })
    ];

    const cards = goingOffCards(uses);

    expect(cards.map((card) => [card.ingredientId, card.batchAt, card.quantity])).toEqual([
      ['lettuce', '2026-12-12T10:00', 3],
      ['milk', '2026-12-12T10:00', 2],
      ['lettuce', '2026-12-14T10:00', 1]
    ]);
    expect(cards[0]?.uses.map((use) => use.mealtimeId)).toEqual(['mt-1', 'mt-2']);
  });

  it('leaves out past stale uses', () => {
    const uses = [
      stale({ mealtimeId: 'mt-old', at: '2026-12-12T12:00', past: true }),
      stale({ mealtimeId: 'mt-new', at: '2026-12-16T12:00' })
    ];

    const cards = goingOffCards(uses);

    expect(cards).toHaveLength(1);
    expect(cards[0]?.uses.map((use) => use.mealtimeId)).toEqual(['mt-new']);
    expect(cards[0]?.quantity).toBe(1);
  });

  it('gives no cards when every stale use is past', () => {
    expect(goingOffCards([stale({ past: true })])).toEqual([]);
  });
});

describe('tripWindow', () => {
  const early = '2026-12-01T09:00';

  it('runs from the use’s date less the keep time, at 00:00, to its time, for one use', () => {
    expect(tripWindow([stale({ at: '2026-12-16T12:00' })], 3, early)).toEqual({
      kind: 'window',
      start: '2026-12-13T00:00',
      end: '2026-12-16T12:00'
    });
  });

  it('runs from the last use’s date less the keep time to the first use’s time', () => {
    const uses = [
      stale({ at: '2026-12-16T12:00' }),
      stale({ mealtimeId: 'mt-2', at: '2026-12-17T18:30' }),
      stale({ mealtimeId: 'mt-3', at: '2026-12-18T12:00' })
    ];

    expect(tripWindow(uses, 3, early)).toEqual({
      kind: 'window',
      start: '2026-12-15T00:00',
      end: '2026-12-16T12:00'
    });
  });

  it('crosses a month end', () => {
    expect(tripWindow([stale({ at: '2027-01-02T08:00' })], 3, early)).toMatchObject({
      start: '2026-12-30T00:00'
    });
  });

  it('starts no earlier than the next whole hour after now', () => {
    expect(tripWindow([stale({ at: '2026-12-16T12:00' })], 5, '2026-12-13T09:41')).toEqual({
      kind: 'window',
      start: '2026-12-13T10:00',
      end: '2026-12-16T12:00'
    });
  });

  it('is unclamped while there’s no now', () => {
    expect(tripWindow([stale({ at: '2026-12-16T12:00' })], 5, null)).toMatchObject({
      start: '2026-12-11T00:00'
    });
  });

  it('is empty when the uses span more than the keep time: a trip before the first', () => {
    const uses = [
      stale({ at: '2026-12-16T12:00' }),
      stale({ mealtimeId: 'mt-2', at: '2026-12-20T12:00' })
    ];

    expect(tripWindow(uses, 3, early)).toEqual({ kind: 'before', at: '2026-12-16T10:00' });
  });

  it('is empty when the start is the first use’s time', () => {
    expect(tripWindow([stale({ at: '2026-12-16T00:00' })], 0, early)).toEqual({
      kind: 'before',
      at: '2026-12-16T00:00'
    });
  });

  it('is empty when clamping to the next whole hour leaves nothing', () => {
    expect(tripWindow([stale({ at: '2026-12-13T10:00' })], 3, '2026-12-13T09:41')).toEqual({
      kind: 'before',
      at: '2026-12-13T08:00'
    });
  });
});

describe('suggestedTripAt', () => {
  const window = (start: string, end: string) => ({ kind: 'window', start, end }) as const;

  it('is 10:00 on the window’s start date', () => {
    expect(
      suggestedTripAt(window('2026-12-15T00:00', '2026-12-16T12:00'), '2026-12-13T09:41')
    ).toBe('2026-12-15T10:00');
  });

  it('is no later than 2 hours before the window’s end', () => {
    expect(
      suggestedTripAt(window('2026-12-16T00:00', '2026-12-16T11:00'), '2026-12-13T09:41')
    ).toBe('2026-12-16T09:00');
  });

  it('is no earlier than the next whole hour after now', () => {
    expect(
      suggestedTripAt(window('2026-12-13T11:00', '2026-12-16T12:00'), '2026-12-13T10:20')
    ).toBe('2026-12-13T11:00');
    expect(
      suggestedTripAt(window('2026-12-13T14:00', '2026-12-13T15:00'), '2026-12-13T13:20')
    ).toBe('2026-12-13T14:00');
  });

  it('is the trip before the first use, clamped the same way', () => {
    expect(suggestedTripAt({ kind: 'before', at: '2026-12-16T10:00' }, '2026-12-13T09:41')).toBe(
      '2026-12-16T10:00'
    );
    expect(suggestedTripAt({ kind: 'before', at: '2026-12-13T08:00' }, '2026-12-13T07:59')).toBe(
      '2026-12-13T08:00'
    );
    expect(suggestedTripAt({ kind: 'before', at: '2026-12-13T08:00' }, '2026-12-13T08:30')).toBe(
      '2026-12-13T09:00'
    );
  });

  it('is unclamped while there’s no now', () => {
    expect(suggestedTripAt(window('2026-12-12T00:00', '2026-12-16T12:00'), null)).toBe(
      '2026-12-12T10:00'
    );
  });
});

describe('upcomingGoesOff', () => {
  const off = (goodThrough: string): GoesOff => ({
    ingredientId: 'milk',
    quantity: 1,
    goodThrough,
    batchAt: '2026-12-10T10:00',
    source: { type: 'manual', stockChangeId: 'sc-1' },
    assumed: false
  });

  it('keeps those good through today or later, in order', () => {
    const list = [off('2026-12-12'), off('2026-12-13'), off('2026-12-16')];

    expect(upcomingGoesOff(list, '2026-12-13T09:00').map((item) => item.goodThrough)).toEqual([
      '2026-12-13',
      '2026-12-16'
    ]);
  });

  it('keeps all of them while there’s no now', () => {
    expect(upcomingGoesOff([off('2026-12-12')], null)).toHaveLength(1);
  });
});

describe('goingOffMeals', () => {
  const recipes = new Map([['r-salad', { name: 'Salad' }]]);
  const mealtime = (id: string, at: string): Mealtime => ({
    id,
    at,
    attendeeIds: [],
    cookIds: [],
    helpYourself: false
  });
  const lunches: Meal = {
    id: 'lunches',
    name: '',
    slot: 'lunch',
    recipeId: 'r-salad',
    mealtimes: [
      mealtime('l-15', '2026-12-15T12:00'),
      mealtime('l-16', '2026-12-16T12:00'),
      mealtime('l-17', '2026-12-17T12:00'),
      mealtime('l-18', '2026-12-18T12:00')
    ],
    version: 1,
    updatedAt: '2026-12-01T00:00:00Z',
    updatedBy: 'u-1'
  };
  const feast: Meal = {
    ...lunches,
    id: 'feast',
    name: 'Feast',
    slot: 'dinner',
    recipeId: null,
    mealtimes: [mealtime('f-16', '2026-12-16T18:30')]
  };
  const meals = new Map([
    [lunches.id, lunches],
    [feast.id, feast]
  ]);
  const use = (meal: Meal, mealtimeId: string, at: string) =>
    stale({ mealId: meal.id, mealtimeId, at });

  it('names one use by its meal and day', () => {
    expect(goingOffMeals([use(lunches, 'l-16', '2026-12-16T12:00')], meals, recipes)).toEqual([
      { mealId: 'lunches', label: 'Salad · Lunch, Wed 16 Dec' }
    ]);
  });

  it('names a run of one meal across days once, with the range of its days', () => {
    const uses = [
      use(lunches, 'l-16', '2026-12-16T12:00'),
      use(feast, 'f-16', '2026-12-16T18:30'),
      use(lunches, 'l-17', '2026-12-17T12:00'),
      use(lunches, 'l-18', '2026-12-18T12:00')
    ];

    expect(goingOffMeals(uses, meals, recipes)).toEqual([
      { mealId: 'lunches', label: 'Salad · Lunch, 16–18 Dec' },
      { mealId: 'feast', label: 'Feast · Dinner, Wed 16 Dec' }
    ]);
  });

  it('names an unknown meal generically', () => {
    expect(goingOffMeals([stale({ mealId: 'gone' })], meals, recipes)).toEqual([
      { mealId: 'gone', label: 'A meal' }
    ]);
  });
});

describe('goingOffCards offFrom', () => {
  it('gives each card its batch’s off-from date', () => {
    expect(goingOffCards([stale({ offFrom: '2026-12-15' })])[0]?.offFrom).toBe('2026-12-15');
  });
});

describe('onHand', () => {
  const batch = (fields: Partial<Batch>): Batch => ({
    source: { type: 'trip', tripId: 'trip-1', assumed: false },
    at: '2026-12-12T10:00',
    goodThrough: '2026-12-15',
    offFrom: '2026-12-16',
    quantity: 3,
    assumed: false,
    takes: [],
    ...fields
  });

  it('is stock already on hand for a manual add or a recorded purchase', () => {
    expect(onHand(batch({ source: { type: 'manual', stockChangeId: 'sc-1' } }))).toBe(true);
    expect(onHand(batch({}))).toBe(true);
  });

  it('isn’t for a planned trip’s assumed list, or a batch it can’t find', () => {
    expect(
      onHand(batch({ source: { type: 'trip', tripId: 'trip-1', assumed: true }, assumed: true }))
    ).toBe(false);
    expect(onHand(undefined)).toBe(false);
  });
});

describe('coveringTripFor', () => {
  const trip = (
    id: string,
    at: string,
    fields: Partial<{ sections: string[]; status: 'planned' | 'done' }> = {}
  ) => ({
    id,
    name: `Trip ${id}`,
    at,
    sections: ['produce'],
    status: 'planned' as const,
    ...fields
  });

  it('finds the first planned trip covering the section from 00:00 on the off-from date to the first use', () => {
    const trips = [
      trip('late', '2026-12-16T09:00'),
      trip('early', '2026-12-15T00:00'),
      trip('before', '2026-12-14T23:59')
    ];
    const uses = [stale({ at: '2026-12-16T12:00' })];

    expect(coveringTripFor(trips, 'produce', '2026-12-15', uses, 3)?.id).toBe('early');
  });

  it('leaves out trips at or after the first use, done trips and other sections', () => {
    const trips = [
      trip('at-use', '2026-12-16T12:00'),
      trip('after-use', '2026-12-17T09:00'),
      trip('done', '2026-12-15T10:00', { status: 'done' }),
      trip('dairy', '2026-12-15T10:00', { sections: ['dairy'] })
    ];
    const uses = [stale({ at: '2026-12-16T12:00' }), stale({ at: '2026-12-17T12:00' })];

    expect(coveringTripFor(trips, 'produce', '2026-12-15', uses, 3)).toBeUndefined();
  });

  it('picks a trip inside the freshness window: from the last use’s date less the keep time', () => {
    const trips = [trip('stale-by-then', '2026-12-13T23:59'), trip('fresh', '2026-12-14T00:00')];
    const uses = [stale({ at: '2026-12-16T12:00' }), stale({ at: '2026-12-17T12:00' })];

    expect(coveringTripFor(trips, 'produce', '2026-12-04', uses, 3)?.id).toBe('fresh');
  });

  it('leaves out a trip after the old batch goes off but too early to keep the meals fresh', () => {
    // Lettuce added on 1 Dec keeping three days, a Produce trip on 5 Dec and a meal on 16 Dec:
    // that trip's lettuce goes off on 9 Dec.
    const trips = [trip('too-early', '2026-12-05T10:00')];
    const uses = [stale({ at: '2026-12-16T12:00', offFrom: '2026-12-05' })];

    expect(coveringTripFor(trips, 'produce', '2026-12-05', uses, 3)).toBeUndefined();
  });
});

describe('throwOutAt', () => {
  it('is 00:00 on the off-from date while that’s still to come', () => {
    expect(throwOutAt('2026-12-16', '2026-12-13T09:41')).toBe('2026-12-16T00:00');
    expect(throwOutAt('2026-12-16', null)).toBe('2026-12-16T00:00');
  });

  it('is none (the Remove sheet’s now) when the off-from date is today or past', () => {
    expect(throwOutAt('2026-12-13', '2026-12-13T09:41')).toBeNull();
    expect(throwOutAt('2026-12-10', '2026-12-13T09:41')).toBeNull();
    expect(throwOutAt('2026-12-13', '2026-12-13T00:00')).toBeNull();
  });
});
