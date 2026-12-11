// How the tools show a meal and a shopping trip (docs/design/MCP.md, "Tools"):
// one renderer each, shared by the reads (`get_meals`, `get_trips`) and the
// edits that answer with what they changed, so both look the same.
import type { components } from '#lib/api/types.js';
import { compareIds } from '#lib/engine/events.js';
import type { Plan } from '#lib/engine/index.js';
import { isAwayOn } from '#lib/model/away.js';
import { DIETARY_NEEDS, dietNotes } from '#lib/model/diet.js';
import { cooksOf } from '#lib/model/eaters.js';
import { eaters, servings } from '#lib/model/meals.js';
import { mealLabel, mealLabelOn } from '#lib/plan/meal-label.js';
import { tripSectionsText } from '#lib/plan/shopping-list.js';

type Schemas = components['schemas'];

/** The trips the engine flags as past and still planned. */
export const unfinishedTrips = (plan: Plan): ReadonlySet<string> =>
  new Set(plan.warnings.flatMap((w) => (w.code === 'trip-not-finished' ? [w.tripId] : [])));

/** Mealtimes by time, then by ID. */
export const compareByTime = (a: Schemas['Mealtime'], b: Schemas['Mealtime']): number =>
  (a.at < b.at ? -1 : a.at > b.at ? 1 : 0) || compareIds(a.id, b.id);

/**
 * A meal as `get_meals` shows it: its label, slot, recipe's name (null
 * without one, with `recipeHidden` when the recipe is hidden) and its
 * mealtimes by time, each with its label, who's eating (in the holiday's
 * attendee order, with their dietary needs and whether they're away that day),
 * its cooks and help yourself when set (only labels), and its diet notes.
 */
export function mealView(
  meal: Schemas['Meal'],
  attendees: readonly Schemas['Attendee'][],
  recipes: ReadonlyMap<string, Schemas['Recipe']>
) {
  const recipe = meal.recipeId === null ? undefined : recipes.get(meal.recipeId);
  const mealtimes = [...meal.mealtimes].sort(compareByTime);
  return {
    id: meal.id,
    label: mealLabel(meal, recipes),
    slot: meal.slot,
    recipe: recipe?.name ?? null,
    ...(recipe?.deleted ? { recipeHidden: true } : {}),
    mealtimes: mealtimes.map((mealtime) => {
      const eating = eaters(mealtime, attendees);
      // DESIGN §2.3's diet notes, shared with the app: notes for the cook, never warnings.
      const notes = dietNotes(mealtime, attendees, recipe).map(
        ({ attendee, need, suitability }) => ({
          attendeeId: attendee.id,
          name: attendee.name,
          need,
          suitability
        })
      );
      const day = mealtime.at.slice(0, 10);
      // COOKS.md: cooks and help yourself are only labels, shown when set.
      const cooks = cooksOf(mealtime, attendees).map(({ attendee }) => ({
        id: attendee.id,
        name: attendee.name,
        ...(isAwayOn(attendee, day) ? { away: true } : {})
      }));
      return {
        id: mealtime.id,
        at: mealtime.at,
        label: mealLabelOn(meal, mealtime, recipes),
        eating: servings(mealtime, attendees),
        attendees: eating.map((attendee) => ({
          id: attendee.id,
          name: attendee.name,
          ...(attendee.dietaryNeeds.length > 0
            ? {
                dietaryNeeds: DIETARY_NEEDS.filter((need) => attendee.dietaryNeeds.includes(need))
              }
            : {}),
          ...(isAwayOn(attendee, day) ? { away: true } : {})
        })),
        ...(cooks.length > 0 ? { cooks } : {}),
        ...(mealtime.helpYourself ? { helpYourself: true as const } : {}),
        ...(notes.length > 0 ? { dietNotes: notes } : {})
      };
    })
  };
}

/**
 * A meal as `get_meals` shows it with `compact`: each mealtime without its
 * attendees, but with `away`, the names of anyone eating on a day they're away.
 * Cooks are kept as names only.
 */
export function compactMealView(
  meal: Schemas['Meal'],
  attendees: readonly Schemas['Attendee'][],
  recipes: ReadonlyMap<string, Schemas['Recipe']>
) {
  const full = mealView(meal, attendees, recipes);
  return {
    ...full,
    mealtimes: full.mealtimes.map(
      ({ attendees: eating, cooks, helpYourself, dietNotes: notes, ...rest }) => {
        const away = eating.filter((each) => each.away).map((each) => each.name);
        return {
          ...rest,
          ...(away.length > 0 ? { away } : {}),
          ...(cooks ? { cooks: cooks.map((cook) => cook.name) } : {}),
          ...(helpYourself ? { helpYourself } : {}),
          ...(notes ? { dietNotes: notes } : {})
        };
      }
    )
  };
}

/**
 * A shopping trip as `get_trips` shows it: its sections, status, whether its
 * time has passed while it's still planned, and how many items are on its list.
 */
export function tripView(trip: Schemas['ShoppingTrip'], plan: Plan) {
  return {
    id: trip.id,
    name: trip.name,
    at: trip.at,
    sections: tripSectionsText(trip.sections),
    status: trip.status,
    notFinished: unfinishedTrips(plan).has(trip.id),
    items: plan.shoppingLists.get(trip.id)?.length ?? 0
  };
}
