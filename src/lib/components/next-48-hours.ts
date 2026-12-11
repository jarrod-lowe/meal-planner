// Overview's next 48 hours (DESIGN §7.4, Overview): the mealtimes and trips
// from now until the same wall-clock time two days on, in event order.
import type { Schemas } from '#lib/api/client.js';
import type { LocalDateTime, Shortfall } from '#lib/engine/index.js';
import { addDays } from '#lib/model/dates.js';
import {
  dietNotes,
  type DietAttendee,
  type DietNote,
  type RecipeSuitability
} from '#lib/model/diet.js';
import { cooksOf, eatersOf, type Eater } from '#lib/model/eaters.js';
import { servings } from '#lib/model/meals.js';
import { MEAL_SLOTS } from '#lib/model/slots.js';
import { compareTrips } from '#lib/plan/upcoming-trips.js';

type Meal = Schemas['Meal'];
type Trip = Schemas['ShoppingTrip'];

export type Next48Item<A extends DietAttendee = DietAttendee> =
  | { readonly kind: 'trip'; readonly at: LocalDateTime; readonly trip: Trip }
  | {
      readonly kind: 'mealtime';
      readonly at: LocalDateTime;
      readonly meal: Meal;
      readonly mealtime: Schemas['Mealtime'];
      readonly servings: number;
      /** How many distinct ingredients it's short of, as the planner counts them. */
      readonly shortCount: number;
      /** Its diet notes for the meal's recipe (DESIGN §2.3): notes, not warnings. */
      readonly diet: readonly DietNote<A>[];
      /** Who's eating, each once, in the holiday's attendee order. */
      readonly eaters: readonly Eater<A>[];
      /** Who's cooking (COOKS.md), each once, in the holiday's attendee order. */
      readonly cooks: readonly Eater<A>[];
      /** Whether the mealtime is marked help yourself (COOKS.md). */
      readonly helpYourself: boolean;
    };

interface Facts<A extends DietAttendee> {
  readonly meals: readonly Meal[];
  readonly trips: readonly Trip[];
  readonly attendees: readonly A[];
  /** The plan's shortfalls. */
  readonly shortfalls: readonly Pick<Shortfall, 'mealtimeId' | 'ingredientId'>[];
  /** The catalogue's recipes by id, for diet notes; none if left out. */
  readonly recipes?: ReadonlyMap<string, { readonly suitability?: RecipeSuitability }>;
}

const byCode = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
const slotRank = (slot: Schemas['MealSlot']) => MEAL_SLOTS.indexOf(slot);

/**
 * By time; at the same time, trips (by name, then ID) before mealtimes. Parallel
 * mealtimes go as the planner shows them: by slot, then meal ID, then mealtime ID.
 */
function compareItems(a: Next48Item<DietAttendee>, b: Next48Item<DietAttendee>): number {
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
export function next48Hours<A extends DietAttendee>(
  facts: Facts<A>,
  now: LocalDateTime
): Next48Item<A>[] {
  const end = `${addDays(now.slice(0, 10), 2)}${now.slice(10)}`;
  const inWindow = (at: LocalDateTime) => at >= now && at < end;

  const short = new Map<string, Set<string>>();
  for (const { mealtimeId, ingredientId } of facts.shortfalls) {
    short.set(mealtimeId, (short.get(mealtimeId) ?? new Set()).add(ingredientId));
  }

  const items: Next48Item<A>[] = facts.trips
    .filter((trip) => inWindow(trip.at))
    .map((trip) => ({ kind: 'trip', at: trip.at, trip }));
  for (const meal of facts.meals) {
    const recipe = meal.recipeId === null ? undefined : facts.recipes?.get(meal.recipeId);
    for (const mealtime of meal.mealtimes) {
      if (!inWindow(mealtime.at)) continue;
      items.push({
        kind: 'mealtime',
        at: mealtime.at,
        meal,
        mealtime,
        servings: servings(mealtime, facts.attendees),
        shortCount: short.get(mealtime.id)?.size ?? 0,
        diet: dietNotes(mealtime, facts.attendees, recipe),
        eaters: eatersOf(mealtime, facts.attendees),
        cooks: cooksOf(mealtime, facts.attendees),
        helpYourself: mealtime.helpYourself
      });
    }
  }
  return items.sort(compareItems);
}
