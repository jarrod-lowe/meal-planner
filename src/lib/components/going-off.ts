// Overview's *Going off* section (DESIGN §7.4, docs/plans/INGREDIENT_LIFETIMES.md
// "Suggested trip window"): one card per batch with upcoming stale uses, the
// trip window that would keep them fresh, and stock that goes off unused.
import {
  EPSILON,
  addDays,
  dateOf,
  type Batch,
  type GoesOff,
  type LocalDateTime,
  type LocalDate,
  type Meal,
  type ShoppingTrip,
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
  /** The batch's `offFrom`: the first day it may be off. */
  readonly offFrom: LocalDate;
  /** The batch's upcoming stale uses, in the plan's order (by time). */
  readonly uses: readonly StaleUse[];
  /** What they take, all of it stale. */
  readonly quantity: number;
}

/** The upcoming stale uses (already sorted), grouped by batch, by each batch's first use. */
export function goingOffCards(staleUses: readonly StaleUse[]): GoingOffCard[] {
  const cards = new Map<
    string,
    { ingredientId: string; batchAt: string; offFrom: string; uses: StaleUse[] }
  >();
  for (const use of staleUses) {
    if (use.past) continue;
    const key = `${use.ingredientId} ${use.batchAt}`;
    let card = cards.get(key);
    if (!card) {
      card = {
        ingredientId: use.ingredientId,
        batchAt: use.batchAt,
        offFrom: use.offFrom,
        uses: []
      };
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

/**
 * Whether a card's batch is stock already on hand: a manual add, or a trip's
 * recorded purchase. A trip's suggestion can't replace that stock, as the
 * walk takes it first and a planned trip's list counts it as in stock, so the
 * card says to throw it out first. A planned trip's assumed list (or a batch
 * that can't be found) isn't.
 */
export const onHand = (batch: Pick<Batch, 'assumed'> | undefined): boolean =>
  batch !== undefined && !batch.assumed;

type Section = ShoppingTrip['sections'][number];

/**
 * The first planned trip covering `section` that falls after stock on hand
 * may be off and while its own stock keeps `uses` (non-empty, by time) fresh:
 * at or after 00:00 on `offFrom` and the window's start (the last use's date
 * less `keepsDays`, at 00:00, not clamped to now), and before the first use.
 * Once the old stock is thrown out, that trip's list buys it fresh.
 */
export function coveringTripFor<
  T extends Pick<ShoppingTrip, 'at' | 'status'> & { sections: readonly string[] }
>(
  trips: readonly T[],
  section: Section,
  offFrom: LocalDate,
  uses: readonly StaleUse[],
  keepsDays: number
): T | undefined {
  const first = uses[0];
  const last = uses.at(-1);
  if (!first || !last) return undefined;
  const from = later(`${offFrom}T00:00`, `${addDays(dateOf(last.at), -keepsDays)}T00:00`);
  let found: T | undefined;
  for (const trip of trips) {
    if (trip.status !== 'planned' || !trip.sections.includes(section)) continue;
    if (trip.at < from || trip.at >= first.at) continue;
    if (!found || trip.at < found.at) found = trip;
  }
  return found;
}

/**
 * When *Plan to throw it out* times the removal: 00:00 on the batch's
 * `offFrom` while that's still to come, else `null`, for the Remove sheet's
 * default of now.
 */
export function throwOutAt(offFrom: LocalDate, now: LocalDateTime | null): LocalDateTime | null {
  const at = `${offFrom}T00:00`;
  return now === null || at > now ? at : null;
}
