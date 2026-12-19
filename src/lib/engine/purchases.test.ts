// Recorded purchases in the walk (DESIGN §3.5): planned and done covering
// trips, extra purchases, their lines and their timeline entries.
import { describe, expect, it } from 'vitest';
import { plan, type ShoppingListLine, type StockEntry } from './index.js';
import { factsBuilder } from './test/facts-builder.js';

const NOW = '2027-01-01T00:00';

/** A builder with one attendee, Beans (Pantry), and a helper for a meal needing an ingredient. */
function setup() {
  const b = factsBuilder();
  const [ann] = b.attendees('Ann');
  const beans = b.ingredient('Beans', 'can', 'pantry');
  const need = (ingredientId: string, quantity: number, at: string) => {
    const recipe = b.recipe(`Needs ${quantity}`, 1, [[ingredientId, quantity]]);
    return b.meal({ slot: 'dinner', at, recipe, eaters: [ann] });
  };
  const run = (now = NOW) => {
    const { facts, catalogue } = b.build();
    return plan(facts, catalogue, now);
  };
  return { b, beans, need, run };
}

const line = (
  ingredientId: string,
  listQuantity: number,
  recordedQuantity: number
): ShoppingListLine => ({ ingredientId, listQuantity, recordedQuantity });

/** An ingredient's trip entries, as `[tripId, delta, balance, assumed]`. */
const tripEntries = (entries: StockEntry[] | undefined) =>
  (entries ?? []).flatMap((e) =>
    e.source.type === 'trip' ? [[e.source.tripId, e.delta, e.balance, e.source.assumed]] : []
  );

/** Each shortfall as `[mealId, missing]`. */
const short = (result: ReturnType<typeof plan>) =>
  result.shortfalls.map((s) => [s.mealId, s.missing]);

describe('plan: purchases on a planned trip', () => {
  it('counts recorded purchases above the list at once', () => {
    const { b, beans, need, run } = setup();
    const big = b.trip('Big shop', '2027-01-01T10:00', ['pantry']);
    need(beans, 2, '2027-01-01T18:30');
    const top = b.trip('Top-up', '2027-01-03T10:00', ['pantry']);
    need(beans, 2, '2027-01-04T18:30');
    b.purchase(big.id, beans, 5);
    const result = run();

    expect(result.shoppingLists.get(big.id)).toEqual([line(beans, 2, 5)]);
    expect(result.shoppingLists.get(top.id)).toEqual([]);
    expect(tripEntries(result.stock.get(beans))).toEqual([[big.id, 5, 5, false]]);
    expect(result.shortfalls).toEqual([]);
  });

  it('still assumes the rest of the list is bought when less is recorded, with no shortfall', () => {
    const { b, beans, need, run } = setup();
    const big = b.trip('Big shop', '2027-01-01T10:00', ['pantry']);
    need(beans, 4, '2027-01-01T18:30');
    b.purchase(big.id, beans, 1);
    const result = run();

    expect(result.shoppingLists.get(big.id)).toEqual([line(beans, 4, 1)]);
    expect(tripEntries(result.stock.get(beans))).toEqual([[big.id, 4, 4, true]]);
    expect(result.shortfalls).toEqual([]);
  });

  it('assumes nothing once what was recorded covers the list', () => {
    const { b, beans, need, run } = setup();
    const big = b.trip('Big shop', '2027-01-01T10:00', ['pantry']);
    need(beans, 3, '2027-01-01T18:30');
    b.purchase(big.id, beans, 2);
    b.purchase(big.id, beans, 1);
    const result = run();

    expect(result.shoppingLists.get(big.id)).toEqual([line(beans, 3, 3)]);
    expect(tripEntries(result.stock.get(beans))).toEqual([[big.id, 3, 3, false]]);
  });

  it('lists something bought that the plan never needed', () => {
    const { b, beans, run } = setup();
    const big = b.trip('Big shop', '2027-01-01T10:00', ['pantry']);
    b.purchase(big.id, beans, 2);
    const result = run();

    expect(result.shoppingLists.get(big.id)).toEqual([line(beans, 0, 2)]);
    expect(tripEntries(result.stock.get(beans))).toEqual([[big.id, 2, 2, false]]);
  });
});

describe('plan: purchases on a done trip', () => {
  it('counts only what was recorded, and gives a shortfall before the next covering trip', () => {
    const { b, beans, need, run } = setup();
    const big = b.trip('Big shop', '2027-01-01T10:00', ['pantry'], { status: 'done' });
    const dinner = need(beans, 4, '2027-01-01T18:30');
    const top = b.trip('Top-up', '2027-01-03T10:00', ['pantry']);
    need(beans, 2, '2027-01-04T18:30');
    b.purchase(big.id, beans, 1);
    const result = run();

    expect(result.shoppingLists.get(big.id)).toEqual([line(beans, 4, 1)]);
    expect(tripEntries(result.stock.get(beans))).toEqual([
      [big.id, 1, 1, false],
      [top.id, 2, 2, true]
    ]);
    expect(short(result)).toEqual([[dinner.id, 3]]);
  });

  it('keeps the list quantity of an item not bought', () => {
    const { b, beans, need, run } = setup();
    const rice = b.ingredient('Rice', 'bag');
    const big = b.trip('Big shop', '2027-01-01T10:00', ['pantry'], { status: 'done' });
    const dinner = need(beans, 2, '2027-01-01T18:30');
    need(rice, 1, '2027-01-01T18:30');
    b.purchase(big.id, rice, 1);
    const result = run();

    expect(result.shoppingLists.get(big.id)).toEqual([line(beans, 2, 0), line(rice, 1, 1)]);
    expect(tripEntries(result.stock.get(beans))).toEqual([]);
    expect(short(result)).toEqual([[dinner.id, 2]]);
  });

  it('gives no line and no entry when nothing was recorded or needed', () => {
    const { b, beans, run } = setup();
    const brought = b.add(beans, 1, '2027-01-01T09:00');
    const big = b.trip('Big shop', '2027-01-01T10:00', ['pantry'], { status: 'done' });
    const result = run();

    expect(result.shoppingLists.get(big.id)).toEqual([]);
    expect(result.stock.get(beans)).toEqual([
      {
        at: '2027-01-01T09:00',
        source: { type: 'manual', stockChangeId: brought.id },
        delta: 1,
        balance: 1
      }
    ]);
  });
});

describe('plan: extra purchases', () => {
  // DESIGN §3.5's corner-dairy example.
  for (const status of ['planned', 'done'] as const) {
    it(`lists 9 cans on P1 and no shortfall when C is ${status}`, () => {
      const { b, beans, need, run } = setup();
      const p1 = b.trip('P1', '2027-01-01T10:00', ['pantry']);
      const c = b.trip('Corner dairy', '2027-01-02T10:00', ['dairy', 'bakery'], { status });
      b.purchase(c.id, beans, 1);
      need(beans, 10, '2027-01-03T18:30');
      const result = run();

      expect(result.shoppingLists.get(p1.id)).toEqual([line(beans, 9, 0)]);
      expect(result.shoppingLists.get(c.id)).toEqual([line(beans, 0, 1)]);
      expect(tripEntries(result.stock.get(beans))).toEqual([
        [p1.id, 9, 9, true],
        [c.id, 1, 10, false]
      ]);
      expect(result.shortfalls).toEqual([]);
    });
  }

  it('assumes nothing beyond what was recorded', () => {
    const { b, beans, need, run } = setup();
    const c = b.trip('Corner dairy', '2027-01-01T10:00', ['dairy']);
    b.purchase(c.id, beans, 1);
    const dinner = need(beans, 3, '2027-01-01T18:30');
    const result = run();

    expect(result.shoppingLists.get(c.id)).toEqual([line(beans, 0, 1)]);
    expect(tripEntries(result.stock.get(beans))).toEqual([[c.id, 1, 1, false]]);
    expect(short(result)).toEqual([[dinner.id, 2]]);
  });

  it("doesn't end an earlier trip's window", () => {
    const { b, beans, need, run } = setup();
    const p1 = b.trip('P1', '2027-01-01T10:00', ['pantry']);
    const c = b.trip('Corner dairy', '2027-01-02T10:00', ['dairy']);
    b.purchase(c.id, beans, 1);
    need(beans, 2, '2027-01-02T18:30');
    need(beans, 3, '2027-01-03T18:30');
    const p2 = b.trip('P2', '2027-01-04T10:00', ['pantry']);
    need(beans, 1, '2027-01-04T18:30');
    const result = run();

    expect(result.shoppingLists.get(p1.id)).toEqual([line(beans, 4, 0)]);
    expect(result.shoppingLists.get(p2.id)).toEqual([line(beans, 1, 0)]);
    expect(result.shortfalls).toEqual([]);
  });
});
describe('plan: summing purchases', () => {
  it("sums a trip's purchases of an ingredient the same whatever their order", () => {
    // (0.1 + 0.2) + 0.3 and (0.3 + 0.2) + 0.1 differ in binary floating point.
    const { b, beans } = setup();
    const trip = b.trip('Shop', '2027-01-01T10:00', ['pantry'], { status: 'done' });
    for (const quantity of [0.1, 0.2, 0.3]) b.purchase(trip.id, beans, quantity);
    const { facts, catalogue } = b.build();
    const recorded = (stockChanges: typeof facts.stockChanges) =>
      plan({ ...facts, stockChanges }, catalogue, NOW).shoppingLists.get(trip.id);

    expect(recorded([...facts.stockChanges].reverse())).toEqual(recorded(facts.stockChanges));
  });
});

describe('plan: not getting', () => {
  /** A line marked not getting. */
  const notGetting = (
    ingredientId: string,
    listQuantity: number,
    recordedQuantity: number
  ): ShoppingListLine => ({
    ...line(ingredientId, listQuantity, recordedQuantity),
    notGetting: true
  });

  it('counts nothing for a planned trip not getting an unrecorded item, so a shortfall appears', () => {
    const { b, beans, need, run } = setup();
    const big = b.trip('Big shop', '2027-01-01T10:00', ['pantry']);
    const dinner = need(beans, 4, '2027-01-01T18:30');
    b.notGetting(big.id, beans);
    const result = run();

    expect(result.shoppingLists.get(big.id)).toEqual([notGetting(beans, 4, 0)]);
    expect(tripEntries(result.stock.get(beans))).toEqual([]);
    expect(short(result)).toEqual([[dinner.id, 4]]);
  });

  it('counts only the part got when the rest is not got, never assumed', () => {
    const { b, beans, need, run } = setup();
    const big = b.trip('Big shop', '2027-01-01T10:00', ['pantry']);
    const dinner = need(beans, 4, '2027-01-01T18:30');
    b.purchase(big.id, beans, 1);
    b.notGetting(big.id, beans);
    const result = run();

    expect(result.shoppingLists.get(big.id)).toEqual([notGetting(beans, 4, 1)]);
    expect(tripEntries(result.stock.get(beans))).toEqual([[big.id, 1, 1, false]]);
    expect(short(result)).toEqual([[dinner.id, 3]]);
  });

  it("leaves the shortfall in the trip's window: a later trip's list doesn't make it up", () => {
    const { b, beans, need, run } = setup();
    const big = b.trip('Big shop', '2027-01-01T10:00', ['pantry']);
    const dinner = need(beans, 2, '2027-01-01T18:30');
    const top = b.trip('Top-up', '2027-01-03T10:00', ['pantry']);
    need(beans, 3, '2027-01-04T18:30');
    b.notGetting(big.id, beans);
    const result = run();

    expect(result.shoppingLists.get(big.id)).toEqual([notGetting(beans, 2, 0)]);
    expect(result.shoppingLists.get(top.id)).toEqual([line(beans, 3, 0)]);
    expect(short(result)).toEqual([[dinner.id, 2]]);
  });

  it('still counts what was bought ahead for a later trip, so its list stays down', () => {
    const { b, beans, need, run } = setup();
    const big = b.trip('Big shop', '2027-01-01T10:00', ['pantry']);
    need(beans, 2, '2027-01-01T18:30');
    const top = b.trip('Top-up', '2027-01-03T10:00', ['pantry']);
    need(beans, 3, '2027-01-04T18:30');
    b.purchase(big.id, beans, 3);
    b.notGetting(big.id, beans);
    const result = run();

    expect(result.shoppingLists.get(big.id)).toEqual([notGetting(beans, 2, 3)]);
    expect(result.shoppingLists.get(top.id)).toEqual([line(beans, 2, 0)]);
    expect(tripEntries(result.stock.get(beans))).toEqual([
      [big.id, 3, 3, false],
      [top.id, 2, 3, true]
    ]);
    expect(result.shortfalls).toEqual([]);
  });

  it('changes nothing on a done trip, but the line still carries it', () => {
    const { b, beans, need, run } = setup();
    const big = b.trip('Big shop', '2027-01-01T10:00', ['pantry'], { status: 'done' });
    const dinner = need(beans, 4, '2027-01-01T18:30');
    b.purchase(big.id, beans, 1);
    const without = run();
    b.notGetting(big.id, beans);
    const result = run();

    expect(result.shoppingLists.get(big.id)).toEqual([notGetting(beans, 4, 1)]);
    expect(result.stock).toEqual(without.stock);
    expect(result.shortfalls).toEqual(without.shortfalls);
    expect(short(result)).toEqual([[dinner.id, 3]]);
  });

  it('counts two marks for the same trip and ingredient as one', () => {
    const one = setup();
    const big1 = one.b.trip('Big shop', '2027-01-01T10:00', ['pantry']);
    one.need(one.beans, 4, '2027-01-01T18:30');
    one.b.purchase(big1.id, one.beans, 1);
    one.b.notGetting(big1.id, one.beans);
    const two = setup();
    const big2 = two.b.trip('Big shop', '2027-01-01T10:00', ['pantry']);
    two.need(two.beans, 4, '2027-01-01T18:30');
    two.b.purchase(big2.id, two.beans, 1);
    two.b.notGetting(big2.id, two.beans);
    two.b.notGetting(big2.id, two.beans);

    const a = one.run();
    const c = two.run();
    expect(c.shoppingLists.get(big2.id)).toEqual(a.shoppingLists.get(big1.id));
    expect(tripEntries(c.stock.get(two.beans))).toEqual([[big2.id, 1, 1, false]]);
    expect(c.shortfalls.map((s) => s.missing)).toEqual(a.shortfalls.map((s) => s.missing));
  });

  it('changes nothing for another trip or another ingredient', () => {
    const { b, beans, need, run } = setup();
    const rice = b.ingredient('Rice', 'bag');
    const big = b.trip('Big shop', '2027-01-01T10:00', ['pantry']);
    need(beans, 2, '2027-01-01T18:30');
    need(rice, 1, '2027-01-01T18:30');
    const top = b.trip('Top-up', '2027-01-03T10:00', ['pantry']);
    const dinner = need(beans, 3, '2027-01-04T18:30');
    need(rice, 1, '2027-01-04T18:30');
    b.notGetting(top.id, beans);
    const result = run();

    expect(result.shoppingLists.get(big.id)).toEqual([line(beans, 2, 0), line(rice, 1, 0)]);
    expect(result.shoppingLists.get(top.id)).toEqual([notGetting(beans, 3, 0), line(rice, 1, 0)]);
    expect(tripEntries(result.stock.get(beans))).toEqual([[big.id, 2, 2, true]]);
    expect(tripEntries(result.stock.get(rice))).toEqual([
      [big.id, 1, 1, true],
      [top.id, 1, 1, true]
    ]);
    expect(short(result)).toEqual([[dinner.id, 3]]);
  });

  it('ignores a mark on a deleted trip', () => {
    const { b, beans, need, run } = setup();
    const big = b.trip('Big shop', '2027-01-01T10:00', ['pantry']);
    need(beans, 4, '2027-01-01T18:30');
    b.notGetting(b.id(), beans);
    const result = run();

    expect(result.shoppingLists.get(big.id)).toEqual([line(beans, 4, 0)]);
    expect(tripEntries(result.stock.get(beans))).toEqual([[big.id, 4, 4, true]]);
    expect(result.shortfalls).toEqual([]);
    expect(result.warnings).toEqual([]);
  });

  it('gives an ingredient with only a mark no timeline', () => {
    const { b, beans, run } = setup();
    const big = b.trip('Big shop', '2027-01-01T10:00', ['pantry']);
    b.notGetting(big.id, beans);
    const result = run();

    expect(result.stock.has(beans)).toBe(false);
    expect(result.shoppingLists.get(big.id)).toEqual([]);
  });
});
