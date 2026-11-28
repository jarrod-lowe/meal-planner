import { describe, expect, it } from 'vitest';
import type { Shortfall, Warning } from '#lib/engine/index.js';
import { alertCount } from './alerts.js';

const short = (mealtimeId: string, ingredientId: string, past = false): Shortfall => ({
  mealtimeId,
  mealId: 'meal',
  ingredientId,
  at: '2027-01-03T18:30',
  needed: 3,
  available: 1,
  missing: 2,
  past
});
const warning: Warning = { code: 'meal-without-recipe', mealId: 'meal' };

describe('alertCount', () => {
  it('is 0 for a plan with no shortfalls or warnings', () => {
    expect(alertCount({ shortfalls: [], warnings: [] })).toBe(0);
  });

  it('counts upcoming shortfall cards, not short ingredients', () => {
    const shortfalls = [short('mt-1', 'beans'), short('mt-1', 'rice'), short('mt-2', 'beans')];

    expect(alertCount({ shortfalls, warnings: [] })).toBe(2);
  });

  it('leaves out past shortfalls', () => {
    const shortfalls = [short('mt-old', 'beans', true), short('mt-new', 'beans')];

    expect(alertCount({ shortfalls, warnings: [] })).toBe(1);
  });

  it('adds the warnings', () => {
    const shortfalls = [short('mt-1', 'beans')];

    expect(alertCount({ shortfalls, warnings: [warning, warning] })).toBe(3);
  });
});
