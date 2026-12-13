// The cooking view's data (DESIGN §7.4, Cooking): one mealtime's recipe
// ingredients, scaled by the plan, with that mealtime's shortfalls and how
// fresh its stock is (INGREDIENT_LIFETIMES.md): never the keep time itself.
import type { Schemas } from '#lib/api/client.js';
import { dateOf, type Batch, type LocalDate, type Plan } from '#lib/engine/index.js';
import { cooksOf, eatersOf, type Eater } from '#lib/model/eaters.js';
import { daysLeftText, isUseSoon, remainingAt } from './freshness.js';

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
  /**
   * How fresh the oldest batch this mealtime takes from is, on the mealtime's
   * date; absent with over `USE_SOON_DAYS` left, no keep time or no batch.
   */
  readonly freshness?: Freshness;
}

export interface Freshness {
  /** "May have gone off 2 days ago", "May go off tomorrow" (`daysLeftText`). */
  readonly text: string;
  /** May already be off (0 days left or fewer); otherwise it's use soon. */
  readonly stale: boolean;
}

/** Another ingredient in stock at the mealtime that may be off, or soon will be. */
export interface UseSoonItem {
  readonly ingredient: Ingredient;
  /** What's left at the mealtime of its batches with `USE_SOON_DAYS` left or fewer. */
  readonly quantity: number;
  /** The oldest such batch's days-left text. */
  readonly text: string;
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
  /**
   * Ingredients not in the recipe with stock at the mealtime that may be off
   * within `USE_SOON_DAYS`, or already: soonest off first, then by name.
   */
  readonly useSoon: readonly UseSoonItem[];
}

/**
 * What to cook at `mealtimeId` of `meal`. The quantities are the plan's own
 * consumption, not scaled again here. Lines whose ingredient the catalogue
 * doesn't have are left out. `undefined` when there's nothing to cook: an
 * unknown mealtime, a meal without `recipe`, or a mealtime the plan has no
 * consumption for (no attendees).
 */
export function cookingView(
  plan: Pick<Plan, 'consumption' | 'shortfalls' | 'batches'>,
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
  const date = dateOf(mealtime.at);

  const lines: CookingLine[] = [];
  for (const ingredientId of new Set(recipe.lines.map((line) => line.ingredientId))) {
    const ingredient = byId.get(ingredientId);
    const quantity = quantities.get(ingredientId);
    if (!ingredient || quantity === undefined) continue;
    const missing = short.get(ingredientId);
    const freshness = lineFreshness(plan.batches.get(ingredientId), mealtimeId, date);
    lines.push({
      ingredient,
      quantity,
      ...(missing === undefined ? {} : { short: missing }),
      ...(freshness ? { freshness } : {})
    });
  }

  const eaters = eatersOf(mealtime, attendees);

  return {
    servings: eaters.length,
    eaters,
    cooks: cooksOf(mealtime, attendees),
    helpYourself: mealtime.helpYourself,
    recipeServes: recipe.servings,
    lines,
    useSoon: useSoonList(plan.batches, recipe, byId, mealtime.at)
  };
}

function freshnessOf(offFrom: LocalDate, date: LocalDate): Freshness | undefined {
  const text = daysLeftText(offFrom, date);
  return text === undefined ? undefined : { text, stale: !isUseSoon(offFrom, date) };
}

/** Batches are oldest first, so the first this mealtime takes from is the oldest. */
function lineFreshness(
  batches: readonly Batch[] | undefined,
  mealtimeId: string,
  date: LocalDate
): Freshness | undefined {
  const oldest = batches?.find((batch) =>
    batch.takes.some(
      (take) => take.source.type === 'mealtime' && take.source.mealtimeId === mealtimeId
    )
  );
  return oldest && freshnessOf(oldest.offFrom, date);
}

function useSoonList(
  batches: Plan['batches'],
  recipe: Recipe,
  byId: ReadonlyMap<string, Ingredient>,
  at: Schemas['Mealtime']['at']
): UseSoonItem[] {
  const date = dateOf(at);
  const own = new Set(recipe.lines.map((line) => line.ingredientId));
  const items: (UseSoonItem & { offFrom: LocalDate })[] = [];
  for (const [ingredientId, ingredientBatches] of batches) {
    const ingredient = byId.get(ingredientId);
    if (!ingredient || own.has(ingredientId)) continue;
    const soon = remainingAt(ingredientBatches, at).filter(
      ({ batch }) => daysLeftText(batch.offFrom, date) !== undefined
    );
    const first = soon[0];
    if (!first) continue;
    const offFrom = soon.reduce(
      (min, { batch }) => (batch.offFrom < min ? batch.offFrom : min),
      first.batch.offFrom
    );
    const text = daysLeftText(offFrom, date);
    if (text === undefined) continue;
    const quantity = soon.reduce((sum, item) => sum + item.quantity, 0);
    items.push({ ingredient, quantity, text, offFrom });
  }
  items.sort(
    (a, b) =>
      a.offFrom.localeCompare(b.offFrom) || a.ingredient.name.localeCompare(b.ingredient.name)
  );
  return items.map(({ ingredient, quantity, text }) => ({ ingredient, quantity, text }));
}
