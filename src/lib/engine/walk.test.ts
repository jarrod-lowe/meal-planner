import { describe, expect, it } from 'vitest';
import { EPSILON, plan } from './index.js';
import { factsBuilder } from './test/facts-builder.js';
import { permutations } from './test/permutations.js';
import type { MealSlot } from '#lib/model/slots.js';

const NOW = '2027-01-01T00:00';

/** A builder with one attendee and a helper for a meal needing `quantity` of an ingredient. */
function setup() {
  const b = factsBuilder();
  const [ann] = b.attendees('Ann');
  const beans = b.ingredient('Beans', 'can');
  const need = (
    ingredientId: string,
    quantity: number,
    at: string,
    name?: string,
    slot: MealSlot = 'dinner'
  ): { mealId: string; mealtimeId: string } => {
    const recipe = b.recipe(`Needs ${quantity}`, 1, [[ingredientId, quantity]]);
    const meal = b.meal({
      slot,
      at,
      recipe,
      eaters: [ann],
      ...(name !== undefined ? { name } : {})
    });
    return { mealId: meal.id, mealtimeId: meal.mealtimes[0]!.id };
  };
  const run = (now = NOW) => {
    const { facts, catalogue } = b.build();
    return plan(facts, catalogue, now);
  };
  return { b, beans, need, run };
}

describe('plan: the walk', () => {
  it('gives a shortfall of the full need when there is no stock', () => {
    const { beans, need, run } = setup();
    const dinner = need(beans, 3, '2027-01-02T18:30');

    expect(run().shortfalls).toEqual([
      {
        ...dinner,
        ingredientId: beans,
        at: '2027-01-02T18:30',
        needed: 3,
        available: 0,
        missing: 3,
        past: false
      }
    ]);
  });

  it('gives no shortfall when stock covers 3 + 2 cans, and ends at 0', () => {
    const { b, beans, need, run } = setup();
    b.add(beans, 5, '2027-01-01T09:00');
    need(beans, 3, '2027-01-01T18:30');
    need(beans, 2, '2027-01-02T12:30');
    const result = run();

    expect(result.shortfalls).toEqual([]);
    expect(result.stock.get(beans)?.map((e) => e.balance)).toEqual([5, 2, 0]);
  });

  it('takes what there is when it runs short, and the balance goes to 0', () => {
    const { b, beans, need, run } = setup();
    b.add(beans, 1, '2027-01-01T09:00');
    need(beans, 3, '2027-01-01T18:30');
    const result = run();

    expect(result.shortfalls).toMatchObject([{ needed: 3, available: 1, missing: 2 }]);
    expect(result.stock.get(beans)?.map((e) => [e.delta, e.balance])).toEqual([
      [1, 1],
      [-1, 0]
    ]);
  });

  it('lets a later add cover only later mealtimes', () => {
    const { b, beans, need, run } = setup();
    const early = need(beans, 2, '2027-01-01T18:30');
    b.add(beans, 2, '2027-01-02T09:00');
    need(beans, 2, '2027-01-02T18:30');

    expect(run().shortfalls).toEqual([
      expect.objectContaining({ mealtimeId: early.mealtimeId, missing: 2 })
    ]);
  });

  it('lets a remove take stock away from a later meal', () => {
    const { b, beans, need, run } = setup();
    b.add(beans, 3, '2027-01-01T09:00');
    b.remove(beans, 2, '2027-01-01T12:00');
    const dinner = need(beans, 3, '2027-01-01T18:30');

    expect(run().shortfalls).toEqual([
      expect.objectContaining({ ...dinner, needed: 3, available: 1, missing: 2 })
    ]);
  });

  it("marks a shortfall past only when it's before now", () => {
    const { beans, need, run } = setup();
    need(beans, 1, '2027-01-03T11:59');
    need(beans, 1, '2027-01-03T12:00');

    expect(run('2027-01-03T12:00').shortfalls.map((s) => [s.at, s.past])).toEqual([
      ['2027-01-03T11:59', true],
      ['2027-01-03T12:00', false]
    ]);
  });

  it('gives the stock to the lower meal id at the same time and slot, whatever their names', () => {
    const { b, beans, need, run } = setup();
    b.add(beans, 2, '2027-01-01T09:00');
    need(beans, 2, '2027-01-01T18:30', 'Dinner B');
    const dinnerA = need(beans, 2, '2027-01-01T18:30', 'Dinner A');

    expect(run().shortfalls).toEqual([
      expect.objectContaining({ mealId: dinnerA.mealId, available: 0, missing: 2 })
    ]);
  });

  it('gives the stock to the earlier slot at the same time, before the meal id', () => {
    const { b, beans, need, run } = setup();
    b.add(beans, 2, '2027-01-01T09:00');
    const dinnerA = need(beans, 2, '2027-01-01T18:30', 'Dinner A', 'dinner');
    need(beans, 2, '2027-01-01T18:30', 'Dinner B', 'lunch');

    expect(run().shortfalls).toEqual([
      expect.objectContaining({ mealId: dinnerA.mealId, available: 0, missing: 2 })
    ]);
  });

  it('gives the stock to the lower meal id of two nameless meals, not the lower mealtime id', () => {
    const { b, beans, need, run } = setup();
    b.add(beans, 2, '2027-01-01T09:00');
    const first = need(beans, 2, '2027-01-01T18:30', '');
    const second = need(beans, 2, '2027-01-01T18:30', '');
    const meal = b.build().facts.meals.find((m) => m.id === first.mealId)!;
    meal.mealtimes[0]!.id = 'z' + meal.mealtimes[0]!.id;

    expect(run().shortfalls).toEqual([
      expect.objectContaining({ mealId: second.mealId, available: 0, missing: 2 })
    ]);
  });

  it('reports the same shortfalls for every order of the meals', () => {
    const { b, beans, need } = setup();
    b.add(beans, 1, '2027-01-01T09:00');
    need(beans, 1, '2027-01-01T18:30', 'Dinner B');
    need(beans, 1, '2027-01-01T18:30', '');
    need(beans, 1, '2027-01-01T18:30', 'Dinner A', 'lunch');
    need(beans, 1, '2027-01-01T18:30', '', 'breakfast');
    const { facts, catalogue } = b.build();
    const shortfalls = (meals: typeof facts.meals) =>
      plan({ ...facts, meals }, catalogue, NOW).shortfalls;
    const expected = shortfalls(facts.meals);

    expect(expected).toHaveLength(3);
    for (const meals of permutations(facts.meals)) expect(shortfalls(meals)).toEqual(expected);
  });

  it("doesn't count differences under EPSILON as shortfalls", () => {
    const { b, beans, need, run } = setup();
    b.add(beans, 0.1, '2027-01-01T09:00');
    b.add(beans, 0.2, '2027-01-01T09:00');
    need(beans, 0.3, '2027-01-01T18:30');
    need(beans, EPSILON / 2, '2027-01-02T18:30');
    const result = run();

    expect(0.1 + 0.2).not.toBe(0.3);
    expect(result.shortfalls).toEqual([]);
    expect(result.stock.get(beans)?.at(-1)?.balance).toBeGreaterThanOrEqual(0);
  });

  it('records every event in the timeline, with deltas and balances, zeros included', () => {
    const { b, beans, need, run } = setup();
    const emptyRemove = b.remove(beans, 1, '2027-01-01T08:00');
    const hungry = need(beans, 1, '2027-01-01T08:30');
    const brought = b.add(beans, 4, '2027-01-01T09:00');
    const gave = b.remove(beans, 1, '2027-01-01T10:00');
    const dinner = need(beans, 2, '2027-01-01T18:30');

    expect(run().stock).toEqual(
      new Map([
        [
          beans,
          [
            {
              at: '2027-01-01T08:00',
              source: { type: 'manual', stockChangeId: emptyRemove.id },
              delta: 0,
              balance: 0
            },
            {
              at: '2027-01-01T08:30',
              source: { type: 'mealtime', ...hungry },
              delta: 0,
              balance: 0
            },
            {
              at: '2027-01-01T09:00',
              source: { type: 'manual', stockChangeId: brought.id },
              delta: 4,
              balance: 4
            },
            {
              at: '2027-01-01T10:00',
              source: { type: 'manual', stockChangeId: gave.id },
              delta: -1,
              balance: 3
            },
            {
              at: '2027-01-01T18:30',
              source: { type: 'mealtime', ...dinner },
              delta: -2,
              balance: 1
            }
          ]
        ]
      ])
    );
  });

  it('has no timeline for an ingredient with no events', () => {
    const { b, run } = setup();
    b.ingredient('Unused', 'g');
    expect(run().stock.size).toBe(0);
  });

  it('sorts shortfalls by at, ingredient name, unit and id, then slot, meal id and mealtime id', () => {
    const { b, beans, need, run } = setup();
    const beansTin = b.ingredient('Beans', 'tin');
    const apples = b.ingredient('apples', 'kg', 'produce');
    const twin = b.ingredient('Beans', 'can');
    const at = '2027-01-02T18:30';
    const later = need(apples, 1, '2027-01-03T18:30');
    const dinnerB = need(beans, 1, at, 'Dinner B');
    const dinnerA = need(beans, 1, at, 'Dinner A');
    const lunch = need(beans, 1, at, 'Zebra', 'lunch');
    const tin = need(beansTin, 1, at);
    const twinMeal = need(twin, 1, at);
    const apple = need(apples, 1, at);

    expect(run().shortfalls.map((s) => [s.ingredientId, s.mealtimeId])).toEqual([
      [apples, apple.mealtimeId],
      [beans, lunch.mealtimeId],
      [beans, dinnerB.mealtimeId],
      [beans, dinnerA.mealtimeId],
      [twin, twinMeal.mealtimeId],
      [beansTin, tin.mealtimeId],
      [apples, later.mealtimeId]
    ]);
  });

  it('uses soft-deleted ingredients normally', () => {
    const { b, need, run } = setup();
    const old = b.ingredient('Old beans', 'can', 'pantry', { deleted: true });
    b.add(old, 1, '2027-01-01T09:00');
    need(old, 3, '2027-01-01T18:30');
    const result = run();

    expect(result.shortfalls).toMatchObject([{ ingredientId: old, available: 1, missing: 2 }]);
    expect(result.stock.get(old)?.map((e) => e.balance)).toEqual([1, 0]);
  });

  it("doesn't change its inputs", () => {
    const { b, beans, need } = setup();
    b.add(beans, 1, '2027-01-01T09:00');
    need(beans, 3, '2027-01-01T18:30');
    const { facts, catalogue } = b.build();
    const before: unknown = JSON.parse(JSON.stringify({ facts, catalogue }));
    plan(facts, catalogue, NOW);
    expect({ facts, catalogue }).toEqual(before);
  });
});
