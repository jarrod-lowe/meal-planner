import {
  compareIds,
  compareIngredients,
  compareMealtimes,
  isManual,
  stockEvents
} from './events.js';
import { batchWalker } from './freshness.js';
import type {
  Batch,
  Catalogue,
  ConsumptionLine,
  GoesOff,
  HolidayFacts,
  Ingredient,
  LocalDateTime,
  Meal,
  Plan,
  Recipe,
  ShoppingListLine,
  ShoppingTrip,
  StaleUse,
  Shortfall,
  StockEntry,
  Warning,
  WarningCode
} from './types.js';
import { walk } from './walk.js';

export { EPSILON } from './walk.js';

/**
 * Works out the plan from the facts (DESIGN §3). Pure: it doesn't change its
 * inputs. `now` is holiday-local.
 *
 * - `consumption` has an entry only for a mealtime with a resolvable recipe
 *   and servings > 0 (the entry may be empty if no line resolves).
 * - `mealtime-without-attendees` is given for past mealtimes too; only
 *   `meal-without-recipe` and `trip-not-finished` look at `now`.
 * - `missing-ingredient` is given once per used recipe and ingredient, whether
 *   or not anyone eats the meal.
 * - `stock` has a timeline for each ingredient with at least one manual
 *   change, mealtime or recorded purchase, in ingredient order (name, unit,
 *   id). Manual changes and mealtimes always have an entry, even when they
 *   moved nothing; a trip has one only when it moves stock.
 * - A trip is a covering event only for ingredients that already have one,
 *   and whose shop section it covers. Its list quantity is the peak net
 *   outflow of its window (up to the next covering trip; an extra purchase
 *   reduces it by what was recorded) less the balance, or 0 when that's at
 *   most `EPSILON`. Purchases are summed per trip and ingredient.
 * - A planned covering trip adds `max(listQuantity, recorded)`, a done one
 *   only `recorded`, and an extra purchase (a trip that doesn't cover the
 *   section) exactly `recorded`. A planned trip not getting the ingredient
 *   (a `notGetting` mark) adds only `recorded` too. A trip entry is
 *   `assumed` only when it adds more than was recorded. Being past doesn't change how a trip is walked.
 * - `shoppingLists` has an entry for every trip, by `at` then id, empty when
 *   it has nothing to buy or bought. Its lines are the ingredients with a list
 *   or recorded quantity over `EPSILON`, in ingredient order. A line whose trip
 *   is marked not getting the ingredient has `notGetting: true`, whatever the
 *   trip's status. A mark whose trip is missing is ignored.
 * - Shortfalls are sorted by `at`, then ingredient (name, unit, id), then
 *   slot (in `MEAL_SLOTS` order), meal id and mealtime id. `past` is `at < now`.
 * - A stock change or purchase whose ingredient is missing is skipped, with
 *   `missing-ingredient`. A purchase whose trip is missing is ignored, with
 *   no warning.
 * - `trip-not-finished` is given once per planned trip with `at < now`.
 * - `outside-holiday-dates` is given once per meal with a mealtime dated
 *   outside the holiday, and once per trip or manual stock change dated
 *   outside it (which still counts).
 * - Warnings are sorted by code (in `Warning` union order), then by their ids.
 * - An ingredient with a keep time and a timeline gets `batches` from a second
 *   pass over its timeline (`batchWalker`), which changes nothing above. Its
 *   stale uses (one per mealtime, ingredient and stale batch) sort like
 *   shortfalls, then oldest batch first; `goesOff` is in ingredient order,
 *   then oldest batch first.
 */
export function plan(facts: HolidayFacts, catalogue: Catalogue, now: LocalDateTime): Plan {
  const attendeeIds = new Set(facts.attendees.map((a) => a.id));
  const recipes = new Map<string, Recipe>(catalogue.recipes.map((r) => [r.id, r]));
  const ingredients = new Map<string, Ingredient>(catalogue.ingredients.map((i) => [i.id, i]));

  const consumption = new Map<string, ConsumptionLine[]>();
  const warnings: Warning[] = [];
  const usedRecipes = new Map<string, Recipe>();

  for (const meal of facts.meals) {
    const recipe = meal.recipeId === null ? undefined : recipes.get(meal.recipeId);
    if (meal.recipeId === null) {
      if (meal.mealtimes.some((m) => m.at >= now)) {
        warnings.push({ code: 'meal-without-recipe', mealId: meal.id });
      }
    } else if (!recipe) {
      warnings.push({ code: 'missing-recipe', mealId: meal.id, recipeId: meal.recipeId });
    } else {
      usedRecipes.set(recipe.id, recipe);
    }

    for (const mealtime of meal.mealtimes) {
      const servings = new Set(mealtime.attendeeIds.filter((id) => attendeeIds.has(id))).size;
      if (servings === 0) {
        warnings.push({
          code: 'mealtime-without-attendees',
          mealId: meal.id,
          mealtimeId: mealtime.id
        });
      } else if (recipe) {
        consumption.set(mealtime.id, scale(recipe, servings / recipe.servings, ingredients));
      }
    }
  }

  for (const recipe of usedRecipes.values()) {
    for (const ingredientId of new Set(recipe.lines.map((l) => l.ingredientId))) {
      if (!ingredients.has(ingredientId)) {
        warnings.push({ code: 'missing-ingredient', ingredientId, recipeId: recipe.id });
      }
    }
  }

  const { startDate, endDate } = facts.holiday;
  const outside = (at: LocalDateTime) => {
    const date = at.slice(0, 10);
    return date < startDate || date > endDate;
  };
  for (const meal of facts.meals) {
    if (meal.mealtimes.some((m) => outside(m.at))) {
      warnings.push({ code: 'outside-holiday-dates', mealId: meal.id });
    }
  }
  const tripIds = new Set<string>();
  for (const trip of facts.trips) {
    tripIds.add(trip.id);
    if (trip.status === 'planned' && trip.at < now) {
      warnings.push({ code: 'trip-not-finished', tripId: trip.id });
    }
    if (outside(trip.at)) warnings.push({ code: 'outside-holiday-dates', tripId: trip.id });
  }
  for (const change of facts.stockChanges) {
    // A purchase of a deleted trip is ignored, with no warning of its own.
    if (change.kind === 'purchase' && !tripIds.has(change.tripId)) continue;
    if (!ingredients.has(change.ingredientId)) {
      warnings.push({
        code: 'missing-ingredient',
        ingredientId: change.ingredientId,
        stockChangeId: change.id
      });
    }
    if (isManual(change) && outside(change.at)) {
      warnings.push({ code: 'outside-holiday-dates', stockChangeId: change.id });
    }
  }

  const stock = new Map<string, StockEntry[]>();
  const shortfalls: Shortfall[] = [];
  const shoppingLists = new Map<string, ShoppingListLine[]>(
    [...facts.trips].sort(compareTrips).map((t) => [t.id, []])
  );
  const batches = new Map<string, Batch[]>();
  const staleUses: StaleUse[] = [];
  const goesOff: GoesOff[] = [];
  const batchWalk = batchWalker(facts.holiday, now);
  for (const [ingredientId, events] of stockEvents(facts, consumption, ingredients)) {
    const result = walk(ingredientId, events, now);
    stock.set(ingredientId, result.stock);
    const keepsDays = ingredients.get(ingredientId)?.keepsDays;
    if (keepsDays !== undefined) {
      const fresh = batchWalk(ingredientId, keepsDays, result.stock);
      batches.set(ingredientId, fresh.batches);
      staleUses.push(...fresh.staleUses);
      goesOff.push(...fresh.goesOff);
    }
    shortfalls.push(...result.shortfalls);
    for (const { tripId, listQuantity, recordedQuantity, notGetting } of result.listed) {
      shoppingLists
        .get(tripId)
        ?.push({ ingredientId, listQuantity, recordedQuantity, ...(notGetting && { notGetting }) });
    }
    for (const { stockChangeId, excess } of result.overdraws) {
      warnings.push({ code: 'removed-more-than-stock', stockChangeId, ingredientId, excess });
    }
  }

  const meals = new Map<string, Meal>(facts.meals.map((m) => [m.id, m]));
  const byMealtime = compareShortfalls(ingredients, meals);
  return {
    consumption,
    shoppingLists,
    shortfalls: shortfalls.sort(byMealtime),
    stock,
    warnings: warnings.sort(compareWarnings),
    batches,
    // A stable sort, so one mealtime's stale uses of an ingredient stay oldest batch first.
    staleUses: staleUses.sort(byMealtime),
    goesOff
  };
}

/** A recipe's lines scaled by `factor`, skipping missing ingredients and summing repeats. */
function scale(
  recipe: Recipe,
  factor: number,
  ingredients: ReadonlyMap<string, Ingredient>
): ConsumptionLine[] {
  const quantities = new Map<string, number>();
  for (const line of recipe.lines) {
    if (!ingredients.has(line.ingredientId)) continue;
    const quantity = line.quantity * factor;
    quantities.set(line.ingredientId, (quantities.get(line.ingredientId) ?? 0) + quantity);
  }
  return [...quantities].map(([ingredientId, quantity]) => ({ ingredientId, quantity }));
}

/** By `at`, then id (DESIGN §3.4). */
function compareTrips(a: ShoppingTrip, b: ShoppingTrip): number {
  return a.at !== b.at ? (a.at < b.at ? -1 : 1) : compareIds(a.id, b.id);
}

/** What shortfalls and stale uses sort by. */
type MealtimeUse = Pick<Shortfall, 'at' | 'ingredientId' | 'mealId' | 'mealtimeId'>;

/** By `at`, then ingredient, then the meal tie-break of DESIGN §3.4. */
function compareShortfalls(
  ingredients: ReadonlyMap<string, Ingredient>,
  meals: ReadonlyMap<string, Meal>
): (a: MealtimeUse, b: MealtimeUse) => number {
  return (a, b) => {
    if (a.at !== b.at) return a.at < b.at ? -1 : 1;
    const ia = ingredients.get(a.ingredientId);
    const ib = ingredients.get(b.ingredientId);
    return (
      (ia && ib ? compareIngredients(ia, ib) : compareIds(a.ingredientId, b.ingredientId)) ||
      compareMealtimes(
        { ...a, slot: meals.get(a.mealId)?.slot },
        { ...b, slot: meals.get(b.mealId)?.slot }
      )
    );
  };
}

const WARNING_ORDER: readonly WarningCode[] = [
  'meal-without-recipe',
  'mealtime-without-attendees',
  'missing-recipe',
  'missing-ingredient',
  'removed-more-than-stock',
  'trip-not-finished',
  'outside-holiday-dates'
];

/** The ids a warning sorts by, after its code. */
function sortKey(w: Warning): string[] {
  switch (w.code) {
    case 'meal-without-recipe':
      return [w.mealId];
    case 'mealtime-without-attendees':
      return [w.mealId, w.mealtimeId];
    case 'missing-recipe':
      return [w.mealId, w.recipeId];
    case 'missing-ingredient':
      return [w.recipeId ?? '', w.stockChangeId ?? '', w.ingredientId];
    case 'removed-more-than-stock':
      return [w.stockChangeId, w.ingredientId];
    case 'trip-not-finished':
      return [w.tripId];
    case 'outside-holiday-dates':
      return [w.mealId ?? '', w.tripId ?? '', w.stockChangeId ?? ''];
  }
}

function compareWarnings(a: Warning, b: Warning): number {
  const byCode = WARNING_ORDER.indexOf(a.code) - WARNING_ORDER.indexOf(b.code);
  if (byCode !== 0) return byCode;
  const ka = sortKey(a);
  const kb = sortKey(b);
  for (let i = 0; i < ka.length; i++) {
    const x = ka[i] ?? '';
    const y = kb[i] ?? '';
    if (x !== y) return x < y ? -1 : 1;
  }
  return 0;
}
