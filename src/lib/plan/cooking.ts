// The cooking view's data (DESIGN §7.4, Cooking): one mealtime's recipe
// ingredients, scaled by the plan, with that mealtime's shortfalls.
import type { Schemas } from '#lib/api/client.js';
import type { Plan } from '#lib/engine/index.js';
import { cooksOf, eatersOf, type Eater } from '#lib/model/eaters.js';

type Attendee = Schemas['Attendee'];
type Ingredient = Schemas['Ingredient'];
type Meal = Schemas['Meal'];
type Recipe = Schemas['Recipe'];

export interface CookingLine {
  readonly ingredient: Ingredient;
  /** The plan's consumption at the mealtime, unrounded. */
  readonly quantity: number;
  /** The plan's shortfall `missing` at this mealtime; absent when there's none. */
  readonly short?: number;
}

export interface CookingView {
  /** The mealtime's attendees who still exist, each once: what the plan scales to. */
  readonly servings: number;
  /** Those attendees, in the holiday's attendee order. */
  readonly eaters: readonly Eater[];
  /** Who's cooking (COOKS.md), in the holiday's attendee order; only a label, not among the eaters. */
  readonly cooks: readonly Eater[];
  /** Whether the mealtime is marked help yourself (COOKS.md). */
  readonly helpYourself: boolean;
  /** The recipe's `servings`. */
  readonly recipeServes: number;
  /** In the recipe's line order, each ingredient once. */
  readonly lines: readonly CookingLine[];
}

/**
 * What to cook at `mealtimeId` of `meal`. The quantities are the plan's own
 * consumption, not scaled again here. Lines whose ingredient the catalogue
 * doesn't have are left out. `undefined` when there's nothing to cook: an
 * unknown mealtime, a meal without `recipe`, or a mealtime the plan has no
 * consumption for (no attendees).
 */
export function cookingView(
  plan: Pick<Plan, 'consumption' | 'shortfalls'>,
  meal: Meal,
  mealtimeId: string,
  recipe: Recipe | undefined,
  ingredients: readonly Ingredient[],
  attendees: readonly Attendee[]
): CookingView | undefined {
  const mealtime = meal.mealtimes.find((m) => m.id === mealtimeId);
  if (!mealtime || !recipe || meal.recipeId !== recipe.id) return undefined;
  const consumption = plan.consumption.get(mealtimeId);
  if (!consumption) return undefined;

  const quantities = new Map(consumption.map((line) => [line.ingredientId, line.quantity]));
  const short = new Map(
    plan.shortfalls
      .filter((shortfall) => shortfall.mealtimeId === mealtimeId)
      .map((shortfall) => [shortfall.ingredientId, shortfall.missing])
  );
  const byId = new Map(ingredients.map((item) => [item.id, item]));

  const lines: CookingLine[] = [];
  for (const ingredientId of new Set(recipe.lines.map((line) => line.ingredientId))) {
    const ingredient = byId.get(ingredientId);
    const quantity = quantities.get(ingredientId);
    if (!ingredient || quantity === undefined) continue;
    const missing = short.get(ingredientId);
    lines.push(
      missing === undefined ? { ingredient, quantity } : { ingredient, quantity, short: missing }
    );
  }

  const eaters = eatersOf(mealtime, attendees);

  return {
    servings: eaters.length,
    eaters,
    cooks: cooksOf(mealtime, attendees),
    helpYourself: mealtime.helpYourself,
    recipeServes: recipe.servings,
    lines
  };
}
