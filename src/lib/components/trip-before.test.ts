import { describe, expect, it } from 'vitest';
import { tripTimeBefore } from './trip-before.js';

describe('tripTimeBefore', () => {
  it('is 2 hours before the mealtime', () => {
    expect(tripTimeBefore('2026-12-26T18:30')).toBe('2026-12-26T16:30');
  });

  it('is 00:00 the same day when 2 hours before would be the day before', () => {
    expect(tripTimeBefore('2026-12-26T01:00')).toBe('2026-12-26T00:00');
    expect(tripTimeBefore('2026-12-26T01:59')).toBe('2026-12-26T00:00');
  });

  it('is 00:00 for a mealtime at exactly 02:00', () => {
    expect(tripTimeBefore('2026-12-26T02:00')).toBe('2026-12-26T00:00');
  });
});
