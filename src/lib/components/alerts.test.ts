import { describe, expect, it } from 'vitest';
import type { Shortfall, StaleUse, Warning } from '#lib/engine/index.js';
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
    expect(alertCount({ shortfalls: [], warnings: [], staleUses: [] })).toBe(0);
  });

  it('counts upcoming shortfall cards, not short ingredients', () => {
    const shortfalls = [short('mt-1', 'beans'), short('mt-1', 'rice'), short('mt-2', 'beans')];

    expect(alertCount({ shortfalls, warnings: [], staleUses: [] })).toBe(2);
  });

  it('leaves out past shortfalls', () => {
    const shortfalls = [short('mt-old', 'beans', true), short('mt-new', 'beans')];

    expect(alertCount({ shortfalls, warnings: [], staleUses: [] })).toBe(1);
  });

  it('adds the warnings', () => {
    const shortfalls = [short('mt-1', 'beans')];

    expect(alertCount({ shortfalls, warnings: [warning, warning], staleUses: [] })).toBe(3);
  });
});

const staleUse = (mealtimeId: string, ingredientId: string, past = false): StaleUse => ({
  mealtimeId,
  mealId: 'meal',
  ingredientId,
  at: '2027-01-03T12:00',
  quantity: 1,
  offFrom: '2027-01-02',
  batchAt: '2026-12-30T10:00',
  past
});

describe('alertCount, stale uses', () => {
  it('counts one per upcoming mealtime with a stale use', () => {
    const staleUses = [
      staleUse('mt-1', 'lettuce'),
      staleUse('mt-1', 'milk'),
      { ...staleUse('mt-1', 'lettuce'), batchAt: '2026-12-31T10:00' },
      staleUse('mt-2', 'lettuce')
    ];

    expect(alertCount({ shortfalls: [], warnings: [], staleUses })).toBe(2);
  });

  it('leaves out past stale uses', () => {
    const staleUses = [staleUse('mt-old', 'lettuce', true), staleUse('mt-new', 'lettuce')];

    expect(alertCount({ shortfalls: [], warnings: [], staleUses })).toBe(1);
  });

  it('adds them to the shortfall cards and warnings, even for a mealtime that runs short', () => {
    const shortfalls = [short('mt-1', 'beans')];
    const staleUses = [staleUse('mt-1', 'lettuce')];

    expect(alertCount({ shortfalls, warnings: [warning], staleUses })).toBe(3);
  });
});
