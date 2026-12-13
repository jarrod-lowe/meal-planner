import { describe, expect, it } from 'vitest';
import type { Schemas } from '#lib/api/client.js';
import type { Plan, ShoppingListLine, StockEntry } from '#lib/engine/index.js';
import { t } from '#lib/i18n/en.js';
import { meta } from '#lib/test/catalogue.js';
import {
  laterDayLabel,
  laterNeedLabel,
  laterNeeds,
  staleByText,
  staleForText,
  type LaterNeed
} from './later-needs.js';

const trip = (
  id: string,
  at: string,
  overrides: Partial<Schemas['ShoppingTrip']> = {}
): Schemas['ShoppingTrip'] => ({
  id,
  name: `Trip ${id.slice(-2)}`,
  at,
  sections: ['dairy', 'pantry'],
  status: 'planned',
  version: 1,
  ...meta,
  ...overrides
});

const line = (
  ingredientId: string,
  listQuantity: number,
  recordedQuantity = 0
): ShoppingListLine => ({
  ingredientId,
  listQuantity,
  recordedQuantity
});

const planWith = (lists: [string, ShoppingListLine[]][]): Pick<Plan, 'shoppingLists'> => ({
  shoppingLists: new Map(lists)
});

const milk = 'milk';
const beans = 'beans';

const earlier = trip('0190a0b0-0000-7000-8000-0000000000a1', '2026-12-27T10:00');
const thisTrip = trip('0190a0b0-0000-7000-8000-0000000000a2', '2026-12-28T10:00');
const tuesday = trip('0190a0b0-0000-7000-8000-0000000000a3', '2026-12-29T10:00');
const sameTime = trip('0190a0b0-0000-7000-8000-0000000000a4', '2026-12-28T10:00');
const far = trip('0190a0b0-0000-7000-8000-0000000000a5', '2027-01-07T09:00');

describe('laterNeeds', () => {
  it('gives each later trip’s quantity in trip order', () => {
    const plan = planWith([
      [thisTrip.id, [line(milk, 1)]],
      [far.id, [line(milk, 3)]],
      [tuesday.id, [line(milk, 2)]]
    ]);

    const needs = laterNeeds(plan, [far, thisTrip, tuesday], thisTrip.id);

    expect(needs.get(milk)?.map((need) => [need.trip.id, need.quantity])).toEqual([
      [tuesday.id, 2],
      [far.id, 3]
    ]);
  });

  it('counts a trip at the same time but a later id as later', () => {
    const plan = planWith([[sameTime.id, [line(milk, 1)]]]);

    expect(laterNeeds(plan, [sameTime, thisTrip], thisTrip.id).get(milk)?.[0]?.trip.id).toBe(
      sameTime.id
    );
  });

  it('leaves out done later trips, earlier trips and this trip', () => {
    const done = trip('0190a0b0-0000-7000-8000-0000000000a6', '2026-12-30T10:00', {
      status: 'done'
    });
    const plan = planWith([
      [earlier.id, [line(milk, 1)]],
      [thisTrip.id, [line(milk, 1)]],
      [done.id, [line(milk, 1)]],
      [tuesday.id, [line(beans, 2)]]
    ]);

    const needs = laterNeeds(plan, [earlier, thisTrip, done, tuesday], thisTrip.id);

    expect([...needs.keys()]).toEqual([beans]);
  });

  it('gives what’s left of a partly recorded later line, and nothing for a fully recorded one', () => {
    const plan = planWith([[tuesday.id, [line(milk, 4, 1.5), line(beans, 2, 2)]]]);

    const needs = laterNeeds(plan, [thisTrip, tuesday], thisTrip.id);

    expect(needs.get(milk)?.map((need) => need.quantity)).toEqual([2.5]);
    expect(needs.has(beans)).toBe(false);
  });

  it('is empty for an unknown trip', () => {
    const plan = planWith([[tuesday.id, [line(milk, 2)]]]);

    expect(laterNeeds(plan, [thisTrip, tuesday], 'gone').size).toBe(0);
  });
});

describe('laterDayLabel', () => {
  it('says "today" on the same date', () => {
    expect(laterDayLabel('2026-12-28T09:00', '2026-12-28T17:00')).toEqual({
      day: 'today',
      distance: null,
      far: false,
      days: 0
    });
  });

  it('gives the weekday 3 days on', () => {
    expect(laterDayLabel('2026-12-28T20:00', '2026-12-31T08:00')).toEqual({
      day: 'Thu',
      distance: null,
      far: false,
      days: 3
    });
  });

  it('gives the weekday 6 days on', () => {
    expect(laterDayLabel('2026-12-14T10:00', '2026-12-20T10:00').day).toBe('Sun');
  });

  it('gives the date and "in 7 days" 7 days on', () => {
    expect(laterDayLabel('2026-12-14T10:00', '2026-12-21T10:00')).toEqual({
      day: 'Mon\u00a021\u00a0Dec', // kept on one line
      distance: 'in\u00a07\u00a0days',
      far: true,
      days: 7
    });
  });

  it('counts across a month and year end', () => {
    expect(laterDayLabel('2026-12-28T10:00', '2027-01-04T10:00')).toEqual({
      day: 'Mon\u00a04\u00a0Jan',
      distance: 'in\u00a07\u00a0days',
      far: true,
      days: 7
    });
    expect(laterDayLabel('2026-12-30T10:00', '2027-01-02T10:00').day).toBe('Sat');
  });
});

describe('laterNeeds, window uses', () => {
  const lettuce = { id: 'lettuce', shopSection: 'produce' as const, keepsDays: 3 };
  const milkKeeps = { id: milk, shopSection: 'dairy' as const, keepsDays: 4 };
  const beansKeep = { id: beans, shopSection: 'pantry' as const };
  const big = trip('0190a0b0-0000-7000-8000-0000000000b1', '2026-12-26T10:00', {
    sections: ['produce', 'dairy', 'pantry']
  });
  const corner = trip('0190a0b0-0000-7000-8000-0000000000b2', '2026-12-30T10:00', {
    sections: ['dairy']
  });
  const produce = trip('0190a0b0-0000-7000-8000-0000000000b3', '2027-01-02T10:00', {
    sections: ['produce']
  });
  const tripEntry = (tripId: string, at: string, delta: number): StockEntry => ({
    at,
    source: { type: 'trip', tripId, assumed: true },
    delta,
    balance: delta
  });
  const use = (at: string, delta = -1): StockEntry => ({
    at,
    source: { type: 'mealtime', mealtimeId: `mt-${at}`, mealId: 'meal' },
    delta,
    balance: 0
  });

  it('gives the dates of the mealtimes after a later trip, up to the next covering trip', () => {
    const plan = {
      shoppingLists: new Map([[corner.id, [line(milk, 3)]]]),
      stock: new Map([
        [
          milk,
          [
            tripEntry(big.id, big.at, 4),
            use('2026-12-27T08:00'),
            tripEntry(corner.id, corner.at, 3),
            use('2026-12-31T08:00'),
            use('2027-01-01T08:00'),
            use('2027-01-01T12:00', 0),
            use('2027-01-02T08:00')
          ]
        ]
      ])
    };
    // A done dairy trip still ends the window, though it moves no stock.
    const done = trip('0190a0b0-0000-7000-8000-0000000000b4', '2027-01-02T07:00', {
      sections: ['dairy'],
      status: 'done'
    });

    const needs = laterNeeds(plan, [big, corner, done], big.id, [milkKeeps]);

    expect(needs.get(milk)).toEqual([
      { trip: corner, quantity: 3, keepsDays: 4, uses: ['2026-12-31', '2027-01-01'] }
    ]);
  });

  it('gives no uses for an ingredient without a keep time', () => {
    const plan = {
      shoppingLists: new Map([[produce.id, [line(beans, 2)]]]),
      stock: new Map([[beans, [tripEntry(produce.id, produce.at, 2), use('2027-01-03T12:00')]]])
    };

    expect(laterNeeds(plan, [big, produce], big.id, [beansKeep]).get(beans)).toEqual([
      { trip: produce, quantity: 2 }
    ]);
  });

  it('runs to the end of the timeline with no later covering trip', () => {
    const plan = {
      shoppingLists: new Map([[produce.id, [line(lettuce.id, 2)]]]),
      stock: new Map([
        [
          lettuce.id,
          [tripEntry(produce.id, produce.at, 2), use('2027-01-02T12:00'), use('2027-01-03T12:00')]
        ]
      ])
    };

    expect(laterNeeds(plan, [big, corner, produce], big.id, [lettuce]).get(lettuce.id)).toEqual([
      { trip: produce, quantity: 2, keepsDays: 3, uses: ['2027-01-02', '2027-01-03'] }
    ]);
  });
});

describe('laterNeedLabel', () => {
  const corner = trip('0190a0b0-0000-7000-8000-0000000000b2', '2026-12-30T10:00');
  const need = (uses: string[], keepsDays?: number, at = corner): LaterNeed => ({
    trip: at,
    quantity: 3,
    ...(keepsDays === undefined ? {} : { keepsDays, uses })
  });

  it('says nothing more when this trip’s stock keeps until the last use', () => {
    // Bought Sat 26 Dec, milk keeping 4 days is good through Wed 30.
    expect(laterNeedLabel('2026-12-26T10:00', need(['2026-12-30'], 4))).toEqual({
      day: 'Wed',
      distance: null,
      far: false,
      days: 4,
      off: null,
      fresh: null
    });
  });

  it('warns when a use is past the keep time, with the first day it would be fresh', () => {
    const label = laterNeedLabel('2026-12-26T10:00', need(['2026-12-31', '2027-01-02'], 4));

    expect(label.off).toBe(t('freshness.wouldBe', { past: 'past its 4 days' }));
    expect(label.off).toBe('would be past its 4 days');
    // The last use, Sat 2 Jan, less 4 days.
    expect(label.fresh).toBe('Fresh if bought Tue 29 Dec or later');
    expect(label.distance).toBeNull();
  });

  it('keeps the 7-day cue without a keep time', () => {
    const far = trip('0190a0b0-0000-7000-8000-0000000000b5', '2027-01-07T09:00');

    expect(laterNeedLabel('2026-12-28T10:00', need([], undefined, far))).toEqual({
      ...laterDayLabel('2026-12-28T10:00', far.at),
      off: null,
      fresh: null
    });
    expect(laterNeedLabel('2026-12-28T10:00', need([], undefined, far)).distance).toBe(
      'in 10 days'
    );
  });

  it('drops the 7-day cue with a keep time, warning only when it would be off', () => {
    const far = trip('0190a0b0-0000-7000-8000-0000000000b5', '2027-01-07T09:00');

    const fresh = laterNeedLabel('2026-12-28T10:00', need(['2027-01-07'], 30, far));
    expect(fresh.distance).toBeNull();
    expect(fresh.far).toBe(false);
    expect(fresh.day).toBe('Thu 7 Jan');
    expect(fresh.off).toBeNull();

    const off = laterNeedLabel('2026-12-28T10:00', need(['2027-01-07'], 3, far));
    expect(off.distance).toBeNull();
    expect(off.off).toBe('would be past its 3 days');
  });

  it('counts across a month end', () => {
    // Bought Wed 30 Dec keeping 3 days: good through Sat 2 Jan.
    expect(laterNeedLabel('2026-12-30T10:00', need(['2027-01-02'], 3)).off).toBeNull();
    const label = laterNeedLabel('2026-12-30T10:00', need(['2027-01-03'], 3));
    expect(label.off).toBe('would be past its 3 days');
    expect(label.fresh).toBe('Fresh if bought Thu 31 Dec or later');
  });

  it('says nothing with a keep time but no uses', () => {
    expect(laterNeedLabel('2026-12-26T10:00', need([], 1)).off).toBeNull();
  });
});

describe('staleForText and staleByText', () => {
  it('names one day', () => {
    expect(
      staleForText('2026-12-26T10:00', { quantity: 1, dates: ['2026-12-30'] }, 'head', 3)
    ).toBe('1 head is for Wed, past its 3 days');
  });

  it('names a run of days by its first and last', () => {
    expect(
      staleForText(
        '2026-12-26T10:00',
        { quantity: 3, dates: ['2026-12-30', '2026-12-31', '2027-01-01'] },
        'head',
        3
      )
    ).toBe(
      t('freshness.staleFor', {
        quantity: '3 head',
        days: t('freshness.dayRange', { first: 'Wed', last: 'Fri' }),
        past: 'past its 3 days'
      })
    );
    expect(
      staleForText(
        '2026-12-26T10:00',
        { quantity: 3, dates: ['2026-12-30', '2027-01-01'] },
        'head',
        3
      )
    ).toBe('3 head is for Wed\u2060–\u2060Fri, past its 3 days');
  });

  it('joins the days of a run so a line cannot break inside it', () => {
    const days = staleForText(
      '2026-12-26T10:00',
      { quantity: 3, dates: ['2026-12-30', '2027-01-01'] },
      'head',
      3
    ).match(/for (.*), past/)?.[1];
    // Word joiners either side of the en dash: no break opportunity, and no spaces.
    expect(days).toBe('Wed\u2060–\u2060Fri');
    expect(days).not.toMatch(/\s/);
  });

  it('says how much would be off by its first day, in the Got it sheet', () => {
    expect(
      staleByText('2026-12-26T10:00', { quantity: 3, dates: ['2026-12-31', '2027-01-02'] }, 'l', 4)
    ).toBe('3 l would be past its 4 days by Thu');
  });
});
