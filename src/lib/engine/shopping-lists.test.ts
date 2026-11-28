import { describe, expect, it } from 'vitest';
import type { ShopSection } from '#lib/model/sections.js';
import { EPSILON, plan, type ShoppingListLine } from './index.js';
import { factsBuilder } from './test/facts-builder.js';

const NOW = '2027-01-01T00:00';

/** A builder with one attendee, Beans (Pantry), and a helper for a meal needing an ingredient. */
function setup() {
  const b = factsBuilder();
  const [ann] = b.attendees('Ann');
  const beans = b.ingredient('Beans', 'can', 'pantry');
  const need = (ingredientId: string, quantity: number, at: string, name?: string) => {
    const recipe = b.recipe(`Needs ${quantity}`, 1, [[ingredientId, quantity]]);
    return b.meal({ slot: 'dinner', at, recipe, eaters: [ann], ...(name ? { name } : {}) });
  };
  const run = (now = NOW) => {
    const { facts, catalogue } = b.build();
    return plan(facts, catalogue, now);
  };
  return { b, beans, need, run };
}

const line = (ingredientId: string, listQuantity: number): ShoppingListLine => ({
  ingredientId,
  listQuantity,
  recordedQuantity: 0
});

/** Each trip's list as `[ingredientId, listQuantity]` pairs. */
const listOf = (result: ReturnType<typeof plan>, tripId: string) =>
  result.shoppingLists.get(tripId)?.map((l) => [l.ingredientId, l.listQuantity]);

const ALL_BUT_FROZEN: ShopSection[] = [
  'produce',
  'bakery',
  'meat-fish',
  'dairy',
  'pantry',
  'drinks',
  'household',
  'other'
];

describe('plan: shopping lists', () => {
  it("lists 4 cans for the brief's beans example, with no shortfall", () => {
    const { b, beans, need, run } = setup();
    b.add(beans, 1, '2027-01-01T09:00');
    const trip = b.trip('Pantry run', '2027-01-01T10:00', ['pantry']);
    need(beans, 3, '2027-01-01T18:30');
    need(beans, 2, '2027-01-02T12:30');
    const next = b.trip('Next pantry run', '2027-01-03T10:00', ['pantry']);
    const result = run();

    expect(result.shoppingLists.get(trip.id)).toEqual([line(beans, 4)]);
    expect(result.shoppingLists.get(next.id)).toEqual([]);
    expect(result.shortfalls).toEqual([]);
  });

  it("stops a window at the next trip covering the section, but not at one that doesn't", () => {
    const { b, beans, need, run } = setup();
    const peas = b.ingredient('Frozen peas', 'bag', 'frozen');
    const big = b.trip('Big shop', '2027-01-01T10:00');
    need(peas, 1, '2027-01-02T18:30');
    need(beans, 1, '2027-01-02T18:30');
    const noFreezer = b.trip('No freezer', '2027-01-03T10:00', ALL_BUT_FROZEN);
    need(peas, 2, '2027-01-04T18:30');
    need(beans, 2, '2027-01-04T18:30');
    const result = run();

    expect(listOf(result, big.id)).toEqual([
      [beans, 1],
      [peas, 3]
    ]);
    expect(listOf(result, noFreezer.id)).toEqual([[beans, 2]]);
    expect(result.shortfalls).toEqual([]);
  });

  it('splits the list between two covering trips', () => {
    const { b, beans, need, run } = setup();
    const first = b.trip('First', '2027-01-01T10:00');
    need(beans, 3, '2027-01-01T18:30');
    const second = b.trip('Second', '2027-01-02T10:00');
    need(beans, 2, '2027-01-02T18:30');
    const result = run();

    expect(listOf(result, first.id)).toEqual([[beans, 3]]);
    expect(listOf(result, second.id)).toEqual([[beans, 2]]);
  });

  it('lists less for a manual add inside the window', () => {
    const { b, beans, need, run } = setup();
    const trip = b.trip('Big shop', '2027-01-01T10:00');
    b.add(beans, 2, '2027-01-01T12:00');
    need(beans, 5, '2027-01-02T18:30');

    expect(listOf(run(), trip.id)).toEqual([[beans, 3]]);
  });

  it('lists more for a manual remove inside the window', () => {
    const { b, beans, need, run } = setup();
    const trip = b.trip('Big shop', '2027-01-01T10:00');
    b.remove(beans, 1, '2027-01-01T12:00');
    need(beans, 5, '2027-01-02T18:30');
    const result = run();

    expect(listOf(result, trip.id)).toEqual([[beans, 6]]);
    expect(result.shortfalls).toEqual([]);
    expect(result.warnings).toEqual([]);
  });

  it("lists the window's peak, not its total, when an add comes between needs", () => {
    const { b, beans, need, run } = setup();
    const trip = b.trip('Big shop', '2027-01-01T10:00');
    need(beans, 3, '2027-01-01T18:30');
    b.add(beans, 2, '2027-01-02T09:00');
    need(beans, 2, '2027-01-02T18:30');
    const result = run();

    expect(listOf(result, trip.id)).toEqual([[beans, 3]]);
    expect(result.shortfalls).toEqual([]);
  });

  it('gives no line when stock covers the window', () => {
    const { b, beans, need, run } = setup();
    b.add(beans, 10, '2027-01-01T09:00');
    const trip = b.trip('Big shop', '2027-01-01T10:00');
    need(beans, 3, '2027-01-01T18:30');

    expect(run().shoppingLists.get(trip.id)).toEqual([]);
  });

  it('gives no line for differences under EPSILON', () => {
    const { b, beans, need, run } = setup();
    const crumbs = b.ingredient('Crumbs', 'g', 'pantry');
    b.add(beans, 0.1, '2027-01-01T09:00');
    b.add(beans, 0.2, '2027-01-01T09:00');
    const trip = b.trip('Big shop', '2027-01-01T10:00');
    need(beans, 0.3, '2027-01-01T18:30');
    need(crumbs, EPSILON / 2, '2027-01-01T18:30');
    const result = run();

    expect(0.1 + 0.2).not.toBe(0.3);
    expect(result.shoppingLists.get(trip.id)).toEqual([]);
    expect(result.shortfalls).toEqual([]);
  });

  it('leaves a shortfall before the first covering trip, but not after it', () => {
    const { b, beans, need, run } = setup();
    const breakfast = need(beans, 2, '2027-01-01T09:00');
    const trip = b.trip('Big shop', '2027-01-01T10:00');
    need(beans, 2, '2027-01-01T18:30');
    const result = run();

    expect(result.shortfalls).toEqual([
      expect.objectContaining({ mealtimeId: breakfast.mealtimes[0]!.id, missing: 2 })
    ]);
    expect(listOf(result, trip.id)).toEqual([[beans, 2]]);
  });

  it('keeps the shortfall of an ingredient no trip covers', () => {
    const { b, need, run } = setup();
    const peas = b.ingredient('Frozen peas', 'bag', 'frozen');
    const trip = b.trip('No freezer', '2027-01-01T10:00', ALL_BUT_FROZEN);
    need(peas, 2, '2027-01-01T18:30');
    const result = run();

    expect(result.shortfalls).toMatchObject([{ ingredientId: peas, missing: 2 }]);
    expect(result.shoppingLists.get(trip.id)).toEqual([]);
  });

  it('lets a trip supply a mealtime at the same time', () => {
    const { b, beans, need, run } = setup();
    const trip = b.trip('Quick shop', '2027-01-01T18:30');
    need(beans, 2, '2027-01-01T18:30');
    const result = run();

    expect(result.shortfalls).toEqual([]);
    expect(listOf(result, trip.id)).toEqual([[beans, 2]]);
  });

  it('lists nothing on the first of two trips at the same time, by id', () => {
    const { b, beans, need, run } = setup();
    const second = b.trip('A shop', '2027-01-01T10:00');
    const first = b.trip('Z shop', '2027-01-01T10:00', undefined, {
      id: b.id().replace(/^0/, '/')
    });
    need(beans, 2, '2027-01-01T18:30');
    const result = run();

    expect(result.shoppingLists.get(first.id)).toEqual([]);
    expect(listOf(result, second.id)).toEqual([[beans, 2]]);
  });

  it('still assumes a past planned trip buys its list', () => {
    const { b, beans, need, run } = setup();
    const trip = b.trip('Big shop', '2027-01-01T10:00');
    need(beans, 2, '2027-01-01T18:30');
    need(beans, 1, '2027-01-03T18:30');
    const result = run('2027-01-02T12:00');

    expect(listOf(result, trip.id)).toEqual([[beans, 3]]);
    expect(result.shortfalls).toEqual([]);
  });

  // Phase 8 walks a done trip by what was recorded. Until then it's walked as
  // planned, and nothing is ever recorded.
  it('treats a done trip as planned, with nothing recorded', () => {
    const { b, beans, need, run } = setup();
    const trip = b.trip('Big shop', '2027-01-01T10:00', undefined, { status: 'done' });
    need(beans, 2, '2027-01-01T18:30');
    const result = run();

    expect(result.shoppingLists.get(trip.id)).toEqual([line(beans, 2)]);
    expect(result.shortfalls).toEqual([]);
    expect(result.stock.get(beans)?.[0]?.source).toEqual({
      type: 'trip',
      tripId: trip.id,
      assumed: true
    });
  });

  it("changes a trip's list when a mealtime is added before the next trip", () => {
    const { b, beans, need, run } = setup();
    const first = b.trip('First', '2027-01-01T10:00');
    need(beans, 2, '2027-01-02T18:30');
    const second = b.trip('Second', '2027-01-03T10:00');
    expect(listOf(run(), first.id)).toEqual([[beans, 2]]);

    need(beans, 1, '2027-01-02T12:30');
    const result = run();

    expect(listOf(result, first.id)).toEqual([[beans, 3]]);
    expect(result.shoppingLists.get(second.id)).toEqual([]);
  });

  it('shifts the need to the next trip when a mealtime moves past it', () => {
    const { b, beans, need, run } = setup();
    const first = b.trip('First', '2027-01-01T10:00');
    const dinner = need(beans, 2, '2027-01-02T18:30');
    const second = b.trip('Second', '2027-01-03T10:00');
    expect(listOf(run(), first.id)).toEqual([[beans, 2]]);

    dinner.mealtimes[0]!.at = '2027-01-04T18:30';
    const result = run();

    expect(result.shoppingLists.get(first.id)).toEqual([]);
    expect(listOf(result, second.id)).toEqual([[beans, 2]]);
    expect(result.shortfalls).toEqual([]);
  });

  it('gives every trip a list, empty when there is nothing to buy, with lines in ingredient order', () => {
    const { b, beans, need, run } = setup();
    const cereal = b.ingredient('cereal', 'kg');
    const beansTin = b.ingredient('Beans', 'tin');
    const twin = b.ingredient('Beans', 'can');
    const apples = b.ingredient('Apples', 'kg', 'produce');
    const big = b.trip('Big shop', '2027-01-01T10:00');
    const drinks = b.trip('Bottle shop', '2027-01-01T11:00', ['drinks']);
    for (const i of [cereal, beansTin, twin, apples, beans]) need(i, 1, '2027-01-01T18:30');
    const result = run();

    expect([...result.shoppingLists.keys()]).toEqual([big.id, drinks.id]);
    expect(result.shoppingLists.get(big.id)).toEqual([
      line(apples, 1),
      line(beans, 1),
      line(twin, 1),
      line(beansTin, 1),
      line(cereal, 1)
    ]);
    expect(result.shoppingLists.get(drinks.id)).toEqual([]);
  });

  it('gives no shopping lists when there are no trips', () => {
    const { beans, need, run } = setup();
    need(beans, 1, '2027-01-01T18:30');
    expect(run().shoppingLists).toEqual(new Map());
  });

  it('records a timeline entry for each contributing trip, and none for a trip with nothing to buy', () => {
    const { b, beans, need, run } = setup();
    const brought = b.add(beans, 1, '2027-01-01T09:00');
    const trip = b.trip('Pantry run', '2027-01-01T10:00', ['pantry']);
    const dinner = need(beans, 3, '2027-01-01T18:30');
    const lunch = need(beans, 2, '2027-01-02T12:30');
    b.trip('Next pantry run', '2027-01-03T10:00', ['pantry']);

    expect(run().stock.get(beans)).toEqual([
      {
        at: '2027-01-01T09:00',
        source: { type: 'manual', stockChangeId: brought.id },
        delta: 1,
        balance: 1
      },
      {
        at: '2027-01-01T10:00',
        source: { type: 'trip', tripId: trip.id, assumed: true },
        delta: 4,
        balance: 5
      },
      {
        at: '2027-01-01T18:30',
        source: { type: 'mealtime', mealtimeId: dinner.mealtimes[0]!.id, mealId: dinner.id },
        delta: -3,
        balance: 2
      },
      {
        at: '2027-01-02T12:30',
        source: { type: 'mealtime', mealtimeId: lunch.mealtimes[0]!.id, mealId: lunch.id },
        delta: -2,
        balance: 0
      }
    ]);
  });
});
