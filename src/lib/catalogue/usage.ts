// The recipe editor's "Used in" list (DESIGN §7.4): the meals in a loaded
// holiday that use a recipe. A convenience, not a guarantee.
import type { Schemas } from '#lib/api/client.js';

type Meal = Schemas['Meal'];

/** Mealtimes are stored sorted by `at`, so the first is the earliest. */
const firstAt = (meal: Meal): string | undefined => meal.mealtimes[0]?.at;

function byFirstMealtime(a: Meal, b: Meal): number {
  const at = firstAt(a);
  const bt = firstAt(b);
  if (at !== bt) {
    if (at === undefined) return 1;
    if (bt === undefined) return -1;
    return at.localeCompare(bt);
  }
  return a.name.localeCompare(b.name);
}

/** The meals that use `recipeId`, by first mealtime, then name. */
export function recipeUsage(meals: readonly Meal[], recipeId: string): Meal[] {
  return meals.filter((meal) => meal.recipeId === recipeId).sort(byFirstMealtime);
}
