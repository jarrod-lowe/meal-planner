// Overview's *Going off* section (DESIGN §7.4, docs/plans/INGREDIENT_LIFETIMES.md
// "Suggested trip window"): one card per batch with upcoming stale uses, the
// trip window that would keep them fresh, and stock that goes off unused.
import {
  EPSILON,
  addDays,
  dateOf,
  type GoesOff,
  type LocalDateTime,
  type Meal,
  type StaleUse
} from '#lib/engine/index.js';
import { t } from '#lib/i18n/en.js';
import { mealLabelOn, type RecipeNames } from '#lib/plan/meal-label.js';
import { tripTimeBefore } from './trip-before.js';
import { nextWholeHour } from './trip-draft.js';

export interface GoingOffCard {
  readonly ingredientId: string;
  /** The batch's `at`. */
  readonly batchAt: LocalDateTime;
  /** The batch's upcoming stale uses, in the plan's order (by time). */
  readonly uses: readonly StaleUse[];
  /** What they take, all of it stale. */
  readonly quantity: number;
}

/** The upcoming stale uses (already sorted), grouped by batch, by each batch's first use. */
export function goingOffCards(staleUses: readonly StaleUse[]): GoingOffCard[] {
  const cards = new Map<string, { ingredientId: string; batchAt: string; uses: StaleUse[] }>();
  for (const use of staleUses) {
    if (use.past) continue;
    const key = `${use.ingredientId} ${use.batchAt}`;
    let card = cards.get(key);
    if (!card) {
      card = { ingredientId: use.ingredientId, batchAt: use.batchAt, uses: [] };
      cards.set(key, card);
    }
    card.uses.push(use);
  }
  return [...cards.values()].map((card) => ({
    ...card,
    quantity: card.uses.reduce((sum, use) => sum + use.quantity, 0)
  }));
}

/**
 * When a trip keeps a card's uses fresh: from the last use's date less the
 * keep time, at 00:00 (but no earlier than the next whole hour after now), to
 * the first use's time. When that's empty, one trip can't, and the suggestion
 * is a trip before the first use, as *Add a trip before this* times it.
 */
export type TripWindow =
  | { readonly kind: 'window'; readonly start: LocalDateTime; readonly end: LocalDateTime }
  | { readonly kind: 'before'; readonly at: LocalDateTime };

/** The hour a suggested trip opens at on the window's start date, rather than 00:00. */
export const SUGGESTED_TRIP_TIME = '10:00';

const later = (a: LocalDateTime, b: LocalDateTime) => (a < b ? b : a);
const earlier = (a: LocalDateTime, b: LocalDateTime) => (a < b ? a : b);

/** The window for `uses` (non-empty, by time) of an ingredient keeping `keepsDays`. */
export function tripWindow(
  uses: readonly StaleUse[],
  keepsDays: number,
  now: LocalDateTime | null
): TripWindow {
  const first = uses[0];
  const last = uses.at(-1);
  if (!first || !last) throw new Error('tripWindow needs at least one use');
  const fresh = `${addDays(dateOf(last.at), -keepsDays)}T00:00`;
  const start = now === null ? fresh : later(fresh, nextWholeHour(now));
  if (start >= first.at) return { kind: 'before', at: tripTimeBefore(first.at) };
  return { kind: 'window', start, end: first.at };
}

/**
 * The time **Add a trip** opens the trips sheet at: `SUGGESTED_TRIP_TIME` on
 * the window's start date, but no later than *Add a trip before this* would
 * time a trip before the window's end, and no earlier than the window's start
 * or the next whole hour after `now`. For an empty window, the trip before the
 * first use, no earlier than the next whole hour.
 */
export function suggestedTripAt(window: TripWindow, now: LocalDateTime | null): LocalDateTime {
  let at: LocalDateTime;
  if (window.kind === 'window') {
    const ideal = `${dateOf(window.start)}T${SUGGESTED_TRIP_TIME}`;
    at = later(earlier(ideal, tripTimeBefore(window.end)), window.start);
  } else at = window.at;
  return now === null ? at : later(at, nextWholeHour(now));
}

/** The goes-off-unused entries good through `now`'s date or later, in the plan's order. */
export function upcomingGoesOff(goesOff: readonly GoesOff[], now: LocalDateTime | null): GoesOff[] {
  if (now === null) return [...goesOff];
  const today = dateOf(now);
  return goesOff.filter((item) => item.goodThrough >= today && item.quantity > EPSILON);
}

export interface GoingOffMeal {
  readonly mealId: string;
  readonly label: string;
}

/**
 * The meals a card's uses are for, each once, by its first use: one use is
 * `mealLabelOn` its mealtime ("Salad · Lunch, Wed 16 Dec"); a run of the same
 * meal across days is `mealLabelOn` those mealtimes' range ("Salad · Lunch,
 * 16–18 Dec").
 */
export function goingOffMeals(
  uses: readonly StaleUse[],
  meals: ReadonlyMap<string, Pick<Meal, 'name' | 'slot' | 'recipeId' | 'mealtimes'>>,
  recipes: RecipeNames
): GoingOffMeal[] {
  const byMeal = new Map<string, StaleUse[]>();
  for (const use of uses) {
    const list = byMeal.get(use.mealId);
    if (list) list.push(use);
    else byMeal.set(use.mealId, [use]);
  }
  return [...byMeal].map(([mealId, list]) => {
    const meal = meals.get(mealId);
    if (!meal) return { mealId, label: t('overview.goingOff.unknownMeal') };
    const ids = new Set(list.map((use) => use.mealtimeId));
    const mealtimes = meal.mealtimes.filter((mealtime) => ids.has(mealtime.id));
    const only = mealtimes.length === 1 ? mealtimes[0] : undefined;
    const label = only
      ? mealLabelOn(meal, only, recipes)
      : mealLabelOn({ ...meal, mealtimes }, null, recipes);
    return { mealId, label };
  });
}
