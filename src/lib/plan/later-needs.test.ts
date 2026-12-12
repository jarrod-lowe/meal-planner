import { describe, expect, it } from 'vitest';
import type { Schemas } from '#lib/api/client.js';
import type { Plan, ShoppingListLine } from '#lib/engine/index.js';
import { meta } from '#lib/test/catalogue.js';
import { laterDayLabel, laterNeeds } from './later-needs.js';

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
