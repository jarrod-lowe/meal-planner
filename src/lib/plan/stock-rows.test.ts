import { describe, expect, it } from 'vitest';
import type { Plan, Shortfall, StockEntry } from '#lib/engine/index.js';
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

function planOf(stock: [string, StockEntry[]][], shortfalls: Shortfall[] = []) {
  return { stock: new Map(stock), shortfalls } satisfies Pick<Plan, 'stock' | 'shortfalls'>;
}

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
});
