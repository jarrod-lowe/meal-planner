// Overview's next 48 hours (DESIGN §7.4, Overview): the mealtimes and trips
// from now until the same wall-clock time two days on, in event order.
import type { Schemas } from '#lib/api/client.js';
import type { LocalDateTime, Shortfall } from '#lib/engine/index.js';
import { addDays } from '#lib/model/dates.js';
import { servings } from '#lib/model/meals.js';
import { MEAL_SLOTS } from '#lib/model/slots.js';
import { compareTrips } from '#lib/plan/upcoming-trips.js';

type Meal = Schemas['Meal'];
type Trip = Schemas['ShoppingTrip'];

export type Next48Item =
  | { readonly kind: 'trip'; readonly at: LocalDateTime; readonly trip: Trip }
  | {
      readonly kind: 'mealtime';
      readonly at: LocalDateTime;
      readonly meal: Meal;
      readonly mealtime: Schemas['Mealtime'];
      readonly servings: number;
      /** How many distinct ingredients it's short of, as the planner counts them. */
      readonly shortCount: number;
    };

interface Facts {
  readonly meals: readonly Meal[];
  readonly trips: readonly Trip[];
  readonly attendees: readonly { readonly id: string }[];
  /** The plan's shortfalls. */
  readonly shortfalls: readonly Pick<Shortfall, 'mealtimeId' | 'ingredientId'>[];
}

const byCode = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
const slotRank = (slot: Schemas['MealSlot']) => MEAL_SLOTS.indexOf(slot);

/**
 * By time; at the same time, trips (by name, then ID) before mealtimes. Parallel
 * mealtimes go as the planner shows them: by slot, then meal ID, then mealtime ID.
 */
function compareItems(a: Next48Item, b: Next48Item): number {
  if (a.at !== b.at) return byCode(a.at, b.at);
  if (a.kind === 'trip') return b.kind === 'trip' ? compareTrips(a.trip, b.trip) : -1;
  if (b.kind === 'trip') return 1;
  return (
    slotRank(a.meal.slot) - slotRank(b.meal.slot) ||
    byCode(a.meal.id, b.meal.id) ||
    byCode(a.mealtime.id, b.mealtime.id)
  );
}

/** Items at or after `now` and before the same time two days later. */
export function next48Hours(facts: Facts, now: LocalDateTime): Next48Item[] {
  const end = `${addDays(now.slice(0, 10), 2)}${now.slice(10)}`;
  const inWindow = (at: LocalDateTime) => at >= now && at < end;

  const short = new Map<string, Set<string>>();
  for (const { mealtimeId, ingredientId } of facts.shortfalls) {
    short.set(mealtimeId, (short.get(mealtimeId) ?? new Set()).add(ingredientId));
  }

  const items: Next48Item[] = facts.trips
    .filter((trip) => inWindow(trip.at))
    .map((trip) => ({ kind: 'trip', at: trip.at, trip }));
  for (const meal of facts.meals) {
    for (const mealtime of meal.mealtimes) {
      if (!inWindow(mealtime.at)) continue;
      items.push({
        kind: 'mealtime',
        at: mealtime.at,
        meal,
        mealtime,
        servings: servings(mealtime, facts.attendees),
        shortCount: short.get(mealtime.id)?.size ?? 0
      });
    }
  }
  return items.sort(compareItems);
}
