import { describe, expect, it } from 'vitest';
import type { Batch, Plan, Shortfall, StockEntry } from '#lib/engine/index.js';
import { ingredient } from '#lib/test/catalogue.js';
import { stockRows } from './stock-rows.js';

const now = '2026-12-27T12:00';
const beans = ingredient('Beans', 'can', { shopSection: 'pantry' });
const beansTins = ingredient('beans', 'tin', { shopSection: 'pantry' });
const apples = ingredient('Apples', 'each', { shopSection: 'produce' });
const milk = ingredient('Milk', 'l', { shopSection: 'dairy' });
const used = ingredient('Used up', 'g', { shopSection: 'pantry' });
const past = ingredient('Past only', 'g', { shopSection: 'pantry' });

const manual = (at: string, delta: number, balance: number): StockEntry => ({
  at,
  source: { type: 'manual', stockChangeId: `change-${at}` },
  delta,
  balance
});
const meal = (at: string, delta: number, balance: number): StockEntry => ({
  at,
  source: { type: 'mealtime', mealtimeId: `mt-${at}`, mealId: 'meal' },
  delta,
  balance
});
const short = (ingredientId: string, at: string, missing: number): Shortfall => ({
  mealtimeId: `mt-${at}`,
  mealId: 'meal',
  ingredientId,
  at,
  needed: missing,
  available: 0,
  missing,
  past: at < now
});

function planOf(
  stock: [string, StockEntry[]][],
  shortfalls: Shortfall[] = [],
  batches: [string, Batch[]][] = []
) {
  return { stock: new Map(stock), shortfalls, batches: new Map(batches) } satisfies Pick<
    Plan,
    'stock' | 'shortfalls' | 'batches'
  >;
}

/** A batch good through `goodThrough`, added at `at`, with what was taken from it by `taken`. */
const batch = (
  at: string,
  goodThrough: string,
  offFrom: string,
  quantity: number,
  taken: [string, number][] = []
): Batch => ({
  source: { type: 'manual', stockChangeId: `change-${at}` },
  at,
  goodThrough,
  offFrom,
  quantity,
  assumed: false,
  takes: taken.map(([takeAt, q]) => ({
    at: takeAt,
    source: { type: 'mealtime', mealtimeId: `mt-${takeAt}`, mealId: 'meal' },
    quantity: q
  }))
});

describe('stockRows', () => {
  it('has nothing for an empty plan', () => {
    expect(stockRows(planOf([]), [beans], now)).toEqual([]);
  });

  it('picks ingredients in stock now, or with a mealtime from now on', () => {
    const plan = planOf([
      [beans.id, [manual('2026-12-26T09:00', 2, 2)]],
      // Used up already, and nothing ahead.
      [used.id, [manual('2026-12-26T09:00', 1, 1), meal('2026-12-26T18:00', -1, 0)]],
      // Nothing now, but a meal at exactly now still counts as upcoming.
      [milk.id, [meal(now, 0, 0)]],
      [past.id, [meal('2026-12-26T18:00', 0, 0)]]
    ]);

    const rows = stockRows(plan, [beans, used, milk, past], now);

    expect(
      rows.map((group) => [group.section, group.rows.map((row) => row.ingredient.name)])
    ).toEqual([
      ['dairy', ['Milk']],
      ['pantry', ['Beans']]
    ]);
    expect(rows[1]?.rows[0]?.balance).toBe(2);
    expect(rows[0]?.rows[0]?.balance).toBe(0);
  });

  it('orders sections as on a shopping list, then by name and unit', () => {
    const entry = [manual('2026-12-26T09:00', 1, 1)];
    const plan = planOf([
      [beansTins.id, entry],
      [beans.id, entry],
      [milk.id, entry],
      [apples.id, entry]
    ]);

    const rows = stockRows(plan, [beansTins, milk, beans, apples], now);

    expect(rows.map((group) => group.section)).toEqual(['produce', 'dairy', 'pantry']);
    expect(rows[2]?.rows.map((row) => `${row.ingredient.name} ${row.ingredient.unit}`)).toEqual([
      'Beans can',
      'beans tin'
    ]);
  });

  it('gives each row its first upcoming shortfall', () => {
    const plan = planOf(
      [[beans.id, [meal('2026-12-26T18:00', 0, 0), meal('2026-12-28T18:00', 0, 0)]]],
      [
        short(beans.id, '2026-12-26T18:00', 1),
        short(beans.id, '2026-12-28T18:00', 2),
        short(beans.id, '2026-12-29T18:00', 3)
      ]
    );

    const [group] = stockRows(plan, [beans], now);

    expect(group?.rows[0]?.shortfall).toMatchObject({ at: '2026-12-28T18:00', missing: 2 });
  });

  it('picks the first shortfall at or after the time asked for, not the plan’s now', () => {
    // The plan was run earlier, so its `past` flags are relative to an earlier now.
    const earlier = (s: Shortfall): Shortfall => ({ ...s, past: false });
    const plan = planOf(
      [[beans.id, [meal('2026-12-26T18:00', 0, 0), meal('2026-12-28T18:00', 0, 0)]]],
      [
        earlier(short(beans.id, '2026-12-26T18:00', 1)),
        earlier(short(beans.id, '2026-12-28T18:00', 2))
      ]
    );

    const [group] = stockRows(plan, [beans], now);

    expect(group?.rows[0]?.shortfall).toMatchObject({ at: '2026-12-28T18:00', missing: 2 });
  });

  it('skips ingredients the catalogue doesn’t have', () => {
    const plan = planOf([['0190a0b0-0000-7000-8000-00000000ffff', [manual(now, 1, 1)]]]);

    expect(stockRows(plan, [beans], now)).toEqual([]);
  });

  it('marks a row out when its balance is 0, or within EPSILON of it', () => {
    const plan = planOf([
      [beans.id, [manual('2026-12-26T09:00', 2, 2), meal('2026-12-28T18:00', -2, 0)]],
      [milk.id, [manual('2026-12-26T09:00', 1e-12, 1e-12), meal('2026-12-28T18:00', 0, 0)]],
      [apples.id, [meal('2026-12-28T18:00', 0, 0)]]
    ]);

    const rows = stockRows(plan, [beans, milk, apples], now).flatMap((group) => group.rows);

    expect(rows.map((row) => [row.ingredient.name, row.out])).toEqual([
      ['Apples', true],
      ['Milk', true],
      ['Beans', false]
    ]);
  });

  describe('freshness', () => {
    const lettuce = ingredient('Lettuce', 'head', { shopSection: 'produce', keepsDays: 3 });
    const rowOf = (balance: number, batches: Batch[], ingredients = [lettuce]) =>
      stockRows(
        planOf(
          [[lettuce.id, [manual('2026-12-20T09:00', balance, balance)]]],
          [],
          [[lettuce.id, batches]]
        ),
        ingredients,
        now
      )[0]?.rows[0];

    it('gives one batch one part, and no stale stock', () => {
      const row = rowOf(2, [batch('2026-12-26T09:00', '2026-12-29', '2026-12-30', 2)]);

      expect(row?.parts).toEqual([{ off: false, goodThrough: '2026-12-29', quantity: 2 }]);
      expect(row?.stale).toBeUndefined();
    });

    it('splits batches with different dates, the stale part first', () => {
      // Off from today: it may be off now.
      const row = rowOf(3, [
        batch('2026-12-23T09:00', '2026-12-26', '2026-12-27', 1),
        batch('2026-12-26T09:00', '2027-01-03', '2027-01-04', 2)
      ]);

      expect(row?.parts).toEqual([
        { off: true, quantity: 1 },
        { off: false, goodThrough: '2027-01-03', quantity: 2 }
      ]);
      expect(row?.stale).toBe(1);
    });

    it('merges batches sharing a date, counting only what’s left now', () => {
      const row = rowOf(2.5, [
        batch('2026-12-26T09:00', '2026-12-29', '2026-12-30', 1, [['2026-12-26T18:00', 0.5]]),
        batch('2026-12-26T15:00', '2026-12-29', '2026-12-30', 2, [['2026-12-28T18:00', 2]])
      ]);

      expect(row?.parts).toEqual([{ off: false, goodThrough: '2026-12-29', quantity: 2.5 }]);
    });

    it('puts all stale stock in one part, whatever its dates', () => {
      const row = rowOf(3, [
        batch('2026-12-20T09:00', '2026-12-23', '2026-12-24', 1),
        batch('2026-12-22T09:00', '2026-12-25', '2026-12-26', 2)
      ]);

      expect(row?.parts).toEqual([{ off: true, quantity: 3 }]);
      expect(row?.stale).toBe(3);
    });

    it('drops used-up batches and those not added yet', () => {
      const row = rowOf(2, [
        batch('2026-12-20T09:00', '2026-12-23', '2026-12-24', 1, [['2026-12-21T18:00', 1]]),
        batch('2026-12-26T09:00', '2026-12-29', '2026-12-30', 2),
        batch('2026-12-28T09:00', '2026-12-31', '2027-01-01', 4)
      ]);

      expect(row?.parts).toEqual([{ off: false, goodThrough: '2026-12-29', quantity: 2 }]);
      expect(row?.stale).toBeUndefined();
    });

    it('leaves a row with no batches as it was', () => {
      const plan = planOf([[beans.id, [manual('2026-12-26T09:00', 2, 2)]]]);

      expect(stockRows(plan, [beans], now)[0]?.rows[0]).toEqual({
        ingredient: beans,
        balance: 2,
        out: false
      });
    });
  });
});
