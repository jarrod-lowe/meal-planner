// What not getting an ingredient on a trip costs (DESIGN §7.4, The Got it
// sheet's cost line): the upcoming shortfall cards that a `notGetting` mark
// would add, from planning the facts with the mark and comparing that with
// the current plan, as the finish summary does with the trip done.
import {
  plan,
  type Catalogue,
  type HolidayFacts,
  type LocalDateTime,
  type NotGetting
} from '#lib/engine/index.js';
import { formatDay } from '#lib/format/dates.js';
import { t } from '#lib/i18n/en.js';
import { mealLabel } from '#lib/plan/meal-label.js';
import { addedShortfallCards } from './finish-summary.js';
import type { ShortfallCard } from './shortfall-cards.js';

export interface NotGettingCostShortfall {
  readonly card: ShortfallCard;
  /** "Dinner on Sat 26 Dec", or a nameless meal by its recipe or slot. */
  readonly text: string;
}

export interface NotGettingCost {
  /** The cards the mark would add, one per mealtime, in the plan's order. */
  readonly shortfalls: readonly NotGettingCostShortfall[];
  /**
   * "Without it, Dinner on Sat 26 Dec will be short.", "Without it, 2 meals
   * will be short: Dinner on Sat 26 Dec, Lunch on Sun 27 Dec.", or "Nothing
   * will be short without it."
   */
  readonly text: string;
}

function costText(meals: readonly string[]): string {
  const [first] = meals;
  if (first === undefined) return t('notGettingCost.none');
  if (meals.length === 1) return t('notGettingCost.one', { meal: first });
  return t('notGettingCost.several', {
    count: meals.length,
    meals: meals.join(t('notGettingCost.separator'))
  });
}

/** What marking `ingredientId` not getting on `tripId` would leave short. */
export function notGettingCost(
  facts: HolidayFacts,
  catalogue: Catalogue,
  now: LocalDateTime,
  tripId: string,
  ingredientId: string
): NotGettingCost {
  // Only the trip and ingredient count: two marks mean the same as one.
  const mark: NotGetting = {
    id: 'not-getting-cost',
    kind: 'notGetting',
    tripId,
    ingredientId,
    version: 0,
    updatedAt: '',
    updatedBy: ''
  };
  const marked: HolidayFacts = { ...facts, stockChanges: [...facts.stockChanges, mark] };
  const recipes = new Map(catalogue.recipes.map((recipe) => [recipe.id, recipe]));
  const meals = new Map(facts.meals.map((meal) => [meal.id, mealLabel(meal, recipes)]));
  const shortfalls = addedShortfallCards(
    plan(facts, catalogue, now).shortfalls,
    plan(marked, catalogue, now).shortfalls
  ).map((card) => ({
    card,
    text: t('notGettingCost.meal', {
      meal: meals.get(card.mealId) ?? t('finishSummary.unknownMeal'),
      day: formatDay(card.at.slice(0, 10))
    })
  }));
  return { shortfalls, text: costText(shortfalls.map((shortfall) => shortfall.text)) };
}
