import { describe, expect, it } from 'vitest';
import type { Schemas } from '#lib/api/client.js';
import { meta } from '#lib/test/holiday.js';
import { upcomingTrips } from './upcoming-trips.js';

const trip = (id: string, name: string, at: string): Schemas['ShoppingTrip'] => ({
  id: `0190a0b0-0000-7000-8000-0000000000${id}`,
  name,
  at,
  sections: ['pantry'],
  status: 'planned',
  version: 1,
  ...meta
});

const names = (trips: readonly Schemas['ShoppingTrip'][]) => trips.map((item) => item.name);

describe('upcomingTrips', () => {
  it('gives the next three trips at or after now, in time order', () => {
    const trips = [
      trip('f5', 'Fifth', '2027-01-01T10:00'),
      trip('f1', 'Gone', '2026-12-27T11:59'),
      trip('f3', 'Third', '2026-12-29T09:00'),
      trip('f2', 'Second', '2026-12-28T10:00'),
      trip('f4', 'Fourth', '2026-12-30T09:00')
    ];

    expect(names(upcomingTrips(trips, '2026-12-27T12:00'))).toEqual(['Second', 'Third', 'Fourth']);
  });

  it('counts a trip at exactly now as upcoming', () => {
    const trips = [trip('f1', 'Now', '2026-12-27T12:00')];

    expect(names(upcomingTrips(trips, '2026-12-27T12:00'))).toEqual(['Now']);
  });

  it('orders trips at the same time by name, then ID', () => {
    const trips = [
      trip('f3', 'Corner dairy', '2026-12-28T10:00'),
      trip('f2', 'Big shop', '2026-12-28T10:00'),
      trip('f1', 'Corner dairy', '2026-12-28T10:00')
    ];

    expect(upcomingTrips(trips, '2026-12-27T12:00').map((item) => item.id.slice(-2))).toEqual([
      'f2',
      'f1',
      'f3'
    ]);
  });

  it('is empty when every trip is past', () => {
    expect(upcomingTrips([trip('f1', 'Gone', '2026-12-26T10:00')], '2026-12-27T12:00')).toEqual([]);
  });
});
