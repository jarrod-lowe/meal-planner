// The engine's inputs from the API's shapes (DESIGN §3, §7.3): what the app's
// plan store and the MCP server both hand to `plan()`.
import type { components } from '#lib/api/types.js';
import type { Catalogue, HolidayFacts, Ingredient, Recipe } from './types.js';

type ApiFacts = components['schemas']['HolidayFacts'];

/** The engine's facts from the API's: the members aren't part of the plan. */
export function engineFacts(facts: ApiFacts): HolidayFacts {
  return {
    holiday: facts.holiday,
    attendees: facts.attendees,
    meals: facts.meals,
    trips: facts.trips,
    stockChanges: facts.stockChanges
  };
}

/** The engine's catalogue from read-only lists, such as the catalogue store's. */
export function engineCatalogue(lists: {
  readonly recipes: readonly Recipe[];
  readonly ingredients: readonly Ingredient[];
}): Catalogue {
  return { recipes: [...lists.recipes], ingredients: [...lists.ingredients] };
}
