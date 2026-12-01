// The finish summary (DESIGN §7.4, Shopping mode): the lines still short on a
// trip, and the upcoming shortfall cards that finishing it would create, from
// planning the facts with the trip done and comparing the two plans.
import {
  EPSILON,
  plan,
  type Catalogue,
  type HolidayFacts,
  type Ingredient,
  type LocalDateTime
} from '#lib/engine/index.js';
import { formatDay } from '#lib/format/dates.js';
import { formatQuantity } from '#lib/format/quantity.js';
import { t } from '#lib/i18n/en.js';
import { mealLabel } from '#lib/plan/meal-label.js';
import { shoppingListGroups } from '#lib/plan/shopping-list.js';
import { shortfallCards, type ShortfallCard } from './shortfall-cards.js';

export interface FinishSummaryLine {
  readonly ingredient: Ingredient;
  /** `listQuantity − recordedQuantity`. */
  readonly missing: number;
  /** "Beans: 2 can not bought". */
  readonly text: string;
}

export interface FinishSummaryShortfall {
  readonly card: ShortfallCard;
  /** "Brekkie · Fri 1 Jan 18:00", or a nameless meal by its recipe or slot. */
  readonly text: string;
}

export interface FinishSummary {
  /** The lines recorded short of their list, in the list's order. Empty: finish at once. */
  readonly lines: readonly FinishSummaryLine[];
  /** Upcoming shortfall cards that finishing creates, one per mealtime, in the plan's order. */
  readonly shortfalls: readonly FinishSummaryShortfall[];
  /** "3 items not bought; this creates 2 shortfalls". */
  readonly text: string;
}

function summaryText(items: number, shortfalls: number): string {
  return t('finishSummary.summary', {
    items: items === 1 ? t('finishSummary.oneItem') : t('finishSummary.items', { count: items }),
    shortfalls:
      shortfalls === 0
        ? t('finishSummary.noShortfalls')
        : shortfalls === 1
          ? t('finishSummary.oneShortfall')
          : t('finishSummary.shortfalls', { count: shortfalls })
  });
}

/** What finishing `tripId` leaves unbought, and the shortfalls it creates. */
export function finishSummary(
  facts: HolidayFacts,
  catalogue: Catalogue,
  now: LocalDateTime,
  tripId: string
): FinishSummary {
  const current = plan(facts, catalogue, now);
  const groups = shoppingListGroups(current.shoppingLists.get(tripId) ?? [], catalogue.ingredients);
  const lines = groups.flatMap((group) =>
    group.lines.flatMap(({ ingredient, line }) => {
      const missing = line.listQuantity - line.recordedQuantity;
      if (missing <= EPSILON) return [];
      const text = t('finishSummary.line', {
        ingredient: ingredient.name,
        quantity: formatQuantity(missing),
        unit: ingredient.unit
      });
      return [{ ingredient, missing, text }];
    })
  );
  if (lines.length === 0) return { lines, shortfalls: [], text: summaryText(0, 0) };

  const done: HolidayFacts = {
    ...facts,
    trips: facts.trips.map((trip) => (trip.id === tripId ? { ...trip, status: 'done' } : trip))
  };
  const before = new Set(
    shortfallCards(current.shortfalls).upcoming.map((card) => card.mealtimeId)
  );
  const recipes = new Map(catalogue.recipes.map((recipe) => [recipe.id, recipe]));
  const meals = new Map(facts.meals.map((meal) => [meal.id, mealLabel(meal, recipes)]));
  const shortfalls = shortfallCards(plan(done, catalogue, now).shortfalls)
    .upcoming.filter((card) => !before.has(card.mealtimeId))
    .map((card) => ({
      card,
      text: t('finishSummary.shortfall', {
        meal: meals.get(card.mealId) ?? t('finishSummary.unknownMeal'),
        day: formatDay(card.at.slice(0, 10)),
        time: card.at.slice(11, 16)
      })
    }));
  return { lines, shortfalls, text: summaryText(lines.length, shortfalls.length) };
}
