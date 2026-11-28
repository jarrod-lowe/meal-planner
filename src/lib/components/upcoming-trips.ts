// Overview's upcoming trips (DESIGN §7.4, Overview): the next few trips from
// now on.
import type { Schemas } from '#lib/api/client.js';
import type { LocalDateTime } from '#lib/engine/index.js';

type Trip = Schemas['ShoppingTrip'];

/** Text order that doesn't depend on the runtime's locale. */
const collator = new Intl.Collator('en', { sensitivity: 'base', numeric: true });
const byCode = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

/** Trips by time, then name, then ID. */
export const compareTrips = (a: Trip, b: Trip) =>
  byCode(a.at, b.at) ||
  collator.compare(a.name, b.name) ||
  byCode(a.name, b.name) ||
  byCode(a.id, b.id);

/** The first `limit` trips at or after `now`, by time, then name, then ID. */
export function upcomingTrips(trips: readonly Trip[], now: LocalDateTime, limit = 3): Trip[] {
  return trips
    .filter((trip) => trip.at >= now)
    .sort(compareTrips)
    .slice(0, limit);
}
