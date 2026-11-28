import { describe, expect, it } from 'vitest';
import { stockEvents, type StockEvent } from './events.js';
import { plan, type Purchase, type ShoppingTrip } from './index.js';
import { factsBuilder } from './test/facts-builder.js';

const NOW = '2027-01-01T00:00';

/** Each ingredient's events, as `[type, at, id]` (the change's or the mealtime's). */
function eventsOf(b: ReturnType<typeof factsBuilder>) {
  const { facts, catalogue } = b.build();
  const { consumption } = plan(facts, catalogue, NOW);
  const ingredients = new Map(catalogue.ingredients.map((i) => [i.id, i]));
  return stockEvents(facts, consumption, ingredients);
}

const brief = (e: StockEvent) =>
  e.type === 'manual' ? ['manual', e.at, e.change.id] : ['mealtime', e.at, e.mealtimeId];

describe('stockEvents', () => {
  it('sorts events by at', () => {
    const b = factsBuilder();
    const people = b.attendees('Ann');
    const beans = b.ingredient('Beans', 'can');
    const recipe = b.recipe('Beans on toast', 1, [[beans, 1]]);
    const later = b.add(beans, 2, '2027-01-03T09:00');
    const meal = b.meal({
      slot: 'dinner',
      ats: ['2027-01-04T18:30', '2027-01-02T18:30'],
      recipe,
      eaters: people
    });
    const earlier = b.add(beans, 1, '2027-01-01T09:00');

    expect(eventsOf(b).get(beans)?.map(brief)).toEqual([
      ['manual', '2027-01-01T09:00', earlier.id],
      ['mealtime', '2027-01-02T18:30', meal.mealtimes[0]!.id],
      ['manual', '2027-01-03T09:00', later.id],
      ['mealtime', '2027-01-04T18:30', meal.mealtimes[1]!.id]
    ]);
  });

  it('puts a manual change before a mealtime at the same time', () => {
    const b = factsBuilder();
    const people = b.attendees('Ann');
    const beans = b.ingredient('Beans', 'can');
    const recipe = b.recipe('Beans on toast', 1, [[beans, 1]]);
    const meal = b.meal({ slot: 'dinner', at: '2027-01-01T18:30', recipe, eaters: people });
    const change = b.remove(beans, 1, '2027-01-01T18:30');

    expect(eventsOf(b).get(beans)?.map(brief)).toEqual([
      ['manual', '2027-01-01T18:30', change.id],
      ['mealtime', '2027-01-01T18:30', meal.mealtimes[0]!.id]
    ]);
  });

  it('sorts manual changes at the same time by id', () => {
    const b = factsBuilder();
    const beans = b.ingredient('Beans', 'can');
    const second = b.add(beans, 1, '2027-01-01T09:00');
    const first = b.remove(beans, 1, '2027-01-01T09:00', { id: b.id().replace(/^0/, '/') });

    expect(eventsOf(b).get(beans)?.map(brief)).toEqual([
      ['manual', '2027-01-01T09:00', first.id],
      ['manual', '2027-01-01T09:00', second.id]
    ]);
  });

  it('sorts Dinner A and Dinner B by meal name, then mealtime id', () => {
    const b = factsBuilder();
    const people = b.attendees('Ann');
    const beans = b.ingredient('Beans', 'can');
    const recipe = b.recipe('Beans on toast', 1, [[beans, 1]]);
    const at = '2027-01-01T18:30';
    const dinnerB = b.meal({ slot: 'dinner', name: 'Dinner B', at, recipe, eaters: people });
    const dinnerA = b.meal({ slot: 'dinner', name: 'Dinner A', at, recipe, eaters: people });
    const twinA = b.meal({ slot: 'dinner', name: 'Dinner A', at, recipe, eaters: people });
    twinA.mealtimes[0]!.id = b.id().replace(/^0/, '/');

    expect(eventsOf(b).get(beans)?.map(brief)).toEqual([
      ['mealtime', at, twinA.mealtimes[0]!.id],
      ['mealtime', at, dinnerA.mealtimes[0]!.id],
      ['mealtime', at, dinnerB.mealtimes[0]!.id]
    ]);
  });

  it("keeps each ingredient's events separate, with the mealtime's need", () => {
    const b = factsBuilder();
    const people = b.attendees('Ann', 'Bob');
    const beans = b.ingredient('Beans', 'can');
    const bread = b.ingredient('Bread', 'slice', 'bakery');
    const unused = b.ingredient('Unused', 'g');
    const recipe = b.recipe('Beans on toast', 1, [
      [beans, 1],
      [bread, 2]
    ]);
    const meal = b.meal({ slot: 'lunch', at: '2027-01-01T12:30', recipe, eaters: people });
    const change = b.add(bread, 10, '2027-01-01T09:00');
    const mealtimeId = meal.mealtimes[0]!.id;
    const events = eventsOf(b);

    expect([...events.keys()]).toEqual([beans, bread]);
    expect(events.has(unused)).toBe(false);
    expect(events.get(beans)).toEqual([
      {
        type: 'mealtime',
        at: '2027-01-01T12:30',
        mealId: meal.id,
        mealName: meal.name,
        mealtimeId,
        quantity: 2
      }
    ]);
    expect(events.get(bread)).toEqual([
      { type: 'manual', at: '2027-01-01T09:00', change },
      {
        type: 'mealtime',
        at: '2027-01-01T12:30',
        mealId: meal.id,
        mealName: meal.name,
        mealtimeId,
        quantity: 4
      }
    ]);
  });

  it('orders ingredients by name, then unit, then id', () => {
    const b = factsBuilder();
    const cereal = b.ingredient('cereal', 'kg');
    const beansTin = b.ingredient('Beans', 'tin');
    const beansCan = b.ingredient('Beans', 'can');
    const apples = b.ingredient('Apples', 'kg', 'produce');
    for (const i of [cereal, beansTin, beansCan, apples]) b.add(i, 1, '2027-01-01T09:00');

    expect([...eventsOf(b).keys()]).toEqual([apples, beansCan, beansTin, cereal]);
  });

  it('skips a stock change whose ingredient is missing, and uses a soft-deleted one', () => {
    const b = factsBuilder();
    const old = b.ingredient('Old beans', 'can', 'pantry', { deleted: true });
    const missing = b.id();
    b.add(missing, 1, '2027-01-01T09:00');
    const kept = b.add(old, 1, '2027-01-01T09:00');
    const events = eventsOf(b);

    expect([...events.keys()]).toEqual([old]);
    expect(events.get(old)?.map(brief)).toEqual([['manual', '2027-01-01T09:00', kept.id]]);
  });

  // Trips join the walk in phase 7, and purchases (which take their trip's
  // time) in phase 8. Until then they make no events.
  it('gives no events for trips or purchases', () => {
    const b = factsBuilder();
    const beans = b.ingredient('Beans', 'can');
    const { facts, catalogue } = b.build();
    const trip: ShoppingTrip = {
      id: b.id(),
      name: 'Big shop',
      at: '2027-01-01T10:00',
      sections: ['pantry'],
      status: 'done',
      version: 1,
      updatedAt: '2027-01-01T00:00:00Z',
      updatedBy: 'test-user'
    };
    const purchase: Purchase = {
      id: b.id(),
      kind: 'purchase',
      tripId: trip.id,
      ingredientId: beans,
      quantity: 4,
      version: 1,
      updatedAt: '2027-01-01T00:00:00Z',
      updatedBy: 'test-user'
    };
    facts.trips.push(trip);
    facts.stockChanges.push(purchase);
    const ingredients = new Map(catalogue.ingredients.map((i) => [i.id, i]));

    expect(stockEvents(facts, new Map(), ingredients).size).toBe(0);
  });
});
