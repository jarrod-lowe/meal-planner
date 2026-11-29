import { describe, expect, it } from 'vitest';
import { plan } from '../index.js';
import { LARGE_HOLIDAY_NOW, largeHoliday } from './large-holiday.js';

describe('largeHoliday', () => {
  const { facts, catalogue } = largeHoliday();
  const result = plan(facts, catalogue, LARGE_HOLIDAY_NOW);

  it('is ten times the expected size of DESIGN §3.7', () => {
    expect(facts.meals.flatMap((m) => m.mealtimes)).toHaveLength(1000);
    expect(facts.trips).toHaveLength(100);
    expect(facts.stockChanges).toHaveLength(2000);
    expect(catalogue.ingredients).toHaveLength(3000);
  });

  it('plans without warnings, so every fact counts', () => {
    expect(result.warnings).toEqual([]);
  });

  it('consumes at every mealtime and lists something on every planned trip', () => {
    expect(result.consumption.size).toBe(1000);
    const planned = facts.trips.filter((t) => t.status === 'planned');
    expect(planned.length).toBeGreaterThan(0);
    for (const trip of planned) {
      expect(result.shoppingLists.get(trip.id)?.length).toBeGreaterThan(0);
    }
  });

  it('gives most ingredients a timeline, and no upcoming shortfalls', () => {
    expect(result.stock.size).toBeGreaterThan(2000);
    expect(result.shortfalls.filter((s) => !s.past)).toEqual([]);
  });
});
