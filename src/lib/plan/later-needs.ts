// What later shopping trips will buy (BUY_AHEAD.md): shown on a planned trip so
// the shopper can buy ahead. Read from the plan's shopping lists; nothing here
// changes the plan.
import type { Schemas } from '#lib/api/client.js';
import { compareIds } from '#lib/engine/events.js';
import { EPSILON, type LocalDateTime, type Plan } from '#lib/engine/index.js';
import { formatDay } from '#lib/format/dates.js';
import { t } from '#lib/i18n/en.js';

type ShoppingTrip = Schemas['ShoppingTrip'];

/** What one later trip still wants of an ingredient. */
export interface LaterNeed {
  readonly trip: ShoppingTrip;
  /** The later line's list quantity less what's recorded on it; over `EPSILON`. */
  readonly quantity: number;
}

/** By `at`, then id, as the engine orders trips (DESIGN §3.4). */
function compareTrips(a: ShoppingTrip, b: ShoppingTrip): number {
  return a.at !== b.at ? (a.at < b.at ? -1 : 1) : compareIds(a.id, b.id);
}

/**
 * By ingredient id, what the planned trips after `tripId` (by `at`, then id)
 * still want, in trip order. Done trips are left out. Empty for an unknown
 * trip.
 */
export function laterNeeds(
  plan: Pick<Plan, 'shoppingLists'>,
  trips: readonly ShoppingTrip[],
  tripId: string
): Map<string, LaterNeed[]> {
  const needs = new Map<string, LaterNeed[]>();
  const current = trips.find((trip) => trip.id === tripId);
  if (!current) return needs;
  const later = trips
    .filter((trip) => trip.status === 'planned' && compareTrips(trip, current) > 0)
    .sort(compareTrips);
  for (const trip of later) {
    for (const line of plan.shoppingLists.get(trip.id) ?? []) {
      const quantity = line.listQuantity - line.recordedQuantity;
      if (quantity <= EPSILON) continue;
      const list = needs.get(line.ingredientId) ?? [];
      list.push({ trip, quantity });
      needs.set(line.ingredientId, list);
    }
  }
  return needs;
}

/**
 * A later trip's day, from this trip's:
 * - `day`: "today", the weekday ("Tue") within 6 days, else the date
 *   ("Tue 24 Dec"), with non-breaking spaces so it wraps whole
 * - `distance`: "in 10 days" when 7 or more days off, else `null`; the UI
 *   shows it after the day, in the warning colour
 * - `far`: whether `distance` is set
 * - `days`: calendar days between the two dates
 */
export interface LaterDayLabel {
  readonly day: string;
  readonly distance: string | null;
  readonly far: boolean;
  readonly days: number;
}

const weekdayFormat = new Intl.DateTimeFormat('en-GB', { weekday: 'short', timeZone: 'UTC' });

const DAY_MS = 24 * 60 * 60 * 1000;

function utcDate(at: LocalDateTime): number {
  const [year = 0, month = 1, day = 1] = at.slice(0, 10).split('-').map(Number);
  return Date.UTC(year, month - 1, day);
}

/** Counted in calendar days, from the date parts of the two times. */
export function laterDayLabel(thisAt: LocalDateTime, laterAt: LocalDateTime): LaterDayLabel {
  const later = utcDate(laterAt);
  const days = Math.round((later - utcDate(thisAt)) / DAY_MS);
  if (days <= 0) return { day: t('later.today'), distance: null, far: false, days };
  if (days < 7) {
    return { day: weekdayFormat.format(new Date(later)), distance: null, far: false, days };
  }
  // Non-breaking spaces, so a narrow line wraps before the date or distance,
  // never inside it ("Mon 28 / Dec").
  const unbroken = (text: string) => text.replace(/ /g, ' ');
  return {
    day: unbroken(formatDay(laterAt.slice(0, 10))),
    distance: unbroken(t('later.inDays', { count: days })),
    far: true,
    days
  };
}
