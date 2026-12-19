// The finish summary (DESIGN §7.4, Shopping mode): the lines still short on a
// trip and not marked not getting, the lines marked, and every upcoming
// shortfall card finishing it leaves, from planning the facts with the trip
// done and comparing that with the plan with this trip's marks left out.
import {
  EPSILON,
  plan,
  type Catalogue,
  type HolidayFacts,
  type Ingredient,
  type LocalDateTime,
  type Shortfall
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

/** A line marked not getting, with less than its list got. */
export interface FinishSummaryNotGetting {
  readonly ingredient: Ingredient;
  /** Whether some was got, so it's "the rest of" the ingredient that isn't. */
  readonly rest: boolean;
}

export interface FinishSummary {
  /**
   * Whether to show the summary: a line is short and not marked, or marked
   * not getting. Otherwise the trip finishes at once.
   */
  readonly show: boolean;
  /** The lines recorded short of their list and not marked, in the list's order. */
  readonly lines: readonly FinishSummaryLine[];
  /** The lines marked not getting with less than the list got, in the list's order. */
  readonly notGetting: readonly FinishSummaryNotGetting[];
  /**
   * "You chose not to get Basmati rice and the rest of Sourdough bread.", or
   * `null` with no marked lines.
   */
  readonly notGettingText: string | null;
  /**
   * Upcoming shortfall cards that finishing leaves, one per mealtime, in the
   * plan's order: those a mark already made, too.
   */
  readonly shortfalls: readonly FinishSummaryShortfall[];
  /** "3 items not bought; this creates 2 shortfalls", or "2 meals will be short." with none. */
  readonly text: string;
}

/**
 * "3 items not bought; this creates 2 shortfalls", or with every short line
 * marked not getting, "2 meals will be short."
 */
function summaryText(items: number, shortfalls: number): string {
  if (items === 0) {
    if (shortfalls === 0) return t('finishSummary.noneShort');
    return shortfalls === 1
      ? t('finishSummary.oneMealShort')
      : t('finishSummary.mealsShort', { count: shortfalls });
  }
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

/** "Basmati rice", "Basmati rice and the rest of Sourdough bread", or "A, B and C". */
function notGettingText(items: readonly FinishSummaryNotGetting[]): string | null {
  const names = items.map(({ ingredient, rest }) =>
    rest ? t('finishSummary.theRestOf', { ingredient: ingredient.name }) : ingredient.name
  );
  const last = names.pop();
  if (last === undefined) return null;
  const list =
    names.length === 0
      ? last
      : names.join(t('finishSummary.separator')) + t('finishSummary.lastSeparator') + last;
  return t('finishSummary.notGetting', { items: list });
}

/** One mealtime short of one ingredient. */
function shortfallKey(shortfall: Shortfall): string {
  return `${shortfall.mealtimeId} ${shortfall.ingredientId}`;
}

/**
 * The upcoming shortfall cards in `after` short of an ingredient that their
 * mealtime isn't short of in `before`: one per mealtime, in `after`'s order.
 * A mealtime already short of rice still counts when it becomes short of beans.
 */
export function addedShortfallCards(
  before: readonly Shortfall[],
  after: readonly Shortfall[]
): ShortfallCard[] {
  const short = new Set(before.map(shortfallKey));
  return shortfallCards(after).upcoming.filter((card) =>
    card.shortfalls.some((shortfall) => !short.has(shortfallKey(shortfall)))
  );
}

/** What finishing `tripId` leaves unbought, what was chosen not to get, and the shortfalls left. */
export function finishSummary(
  facts: HolidayFacts,
  catalogue: Catalogue,
  now: LocalDateTime,
  tripId: string
): FinishSummary {
  const current = plan(facts, catalogue, now);
  const groups = shoppingListGroups(current.shoppingLists.get(tripId) ?? [], catalogue.ingredients);
  const lines: FinishSummaryLine[] = [];
  const notGetting: FinishSummaryNotGetting[] = [];
  for (const { ingredient, line } of groups.flatMap((group) => group.lines)) {
    const missing = line.listQuantity - line.recordedQuantity;
    if (missing <= EPSILON) continue;
    if (line.notGetting) {
      notGetting.push({ ingredient, rest: line.recordedQuantity > EPSILON });
      continue;
    }
    const text = t('finishSummary.line', {
      ingredient: ingredient.name,
      quantity: formatQuantity(missing),
      unit: ingredient.unit
    });
    lines.push({ ingredient, missing, text });
  }
  const show = lines.length > 0 || notGetting.length > 0;
  if (!show) {
    return {
      show,
      lines,
      notGetting,
      notGettingText: null,
      shortfalls: [],
      text: summaryText(0, 0)
    };
  }

  // Measured from the plan without this trip's marks, so the shortfalls a
  // mark already made are listed too.
  const unmarked: HolidayFacts = {
    ...facts,
    stockChanges: facts.stockChanges.filter(
      (change) => change.kind !== 'notGetting' || change.tripId !== tripId
    )
  };
  const done: HolidayFacts = {
    ...facts,
    trips: facts.trips.map((trip) => (trip.id === tripId ? { ...trip, status: 'done' } : trip))
  };
  const before = notGetting.length > 0 ? plan(unmarked, catalogue, now) : current;
  const recipes = new Map(catalogue.recipes.map((recipe) => [recipe.id, recipe]));
  const meals = new Map(facts.meals.map((meal) => [meal.id, mealLabel(meal, recipes)]));
  const shortfalls = addedShortfallCards(
    before.shortfalls,
    plan(done, catalogue, now).shortfalls
  ).map((card) => ({
    card,
    text: t('finishSummary.shortfall', {
      meal: meals.get(card.mealId) ?? t('finishSummary.unknownMeal'),
      day: formatDay(card.at.slice(0, 10)),
      time: card.at.slice(11, 16)
    })
  }));
  return {
    show,
    lines,
    notGetting,
    notGettingText: notGettingText(notGetting),
    shortfalls,
    text: summaryText(lines.length, shortfalls.length)
  };
}
