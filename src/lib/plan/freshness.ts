// Freshness advice (docs/plans/INGREDIENT_LIFETIMES.md): how many calendar
// days stock has left before it may go off, as text, and what's left of an
// ingredient's batches at a time.
import {
  EPSILON,
  dateOf,
  daysBetween,
  type Batch,
  type LocalDate,
  type LocalDateTime
} from '#lib/engine/index.js';
import { t } from '#lib/i18n/en.js';

/** Stock with this many days left, or fewer (but not yet off), should be used soon. */
export const USE_SOON_DAYS = 3;

/** Calendar days from `date` to `offFrom`: 0 on the day it may go off, negative after. */
const daysLeft = (offFrom: LocalDate, date: LocalDate) => daysBetween(date, offFrom);

/**
 * What to say on `date` about stock that may be off from `offFrom`, or
 * nothing when it has more than `USE_SOON_DAYS` left.
 */
export function daysLeftText(offFrom: LocalDate, date: LocalDate): string | undefined {
  const days = daysLeft(offFrom, date);
  if (days < -1) return t('freshness.goneOffDays', { days: -days });
  if (days === -1) return t('freshness.goneOffDay');
  if (days === 0) return t('freshness.goneOffToday');
  if (days === 1) return t('freshness.offTomorrow');
  if (days <= USE_SOON_DAYS) return t('freshness.offInDays', { days });
  return undefined;
}

/** Whether stock off from `offFrom` has 1 to `USE_SOON_DAYS` days left on `date`. */
export function isUseSoon(offFrom: LocalDate, date: LocalDate): boolean {
  const days = daysLeft(offFrom, date);
  return days >= 1 && days <= USE_SOON_DAYS;
}

export interface RemainingBatch {
  readonly batch: Batch;
  /** The batch's quantity less its takes at or before the time asked for. */
  readonly quantity: number;
}

/**
 * An ingredient's batches (`plan.batches`) added at or before `at`, each with
 * what's left of it after its takes at or before `at`, oldest first. Used-up
 * batches (at most `EPSILON` left) are dropped.
 */
export function remainingAt(
  batches: readonly Batch[] | undefined,
  at: LocalDateTime
): RemainingBatch[] {
  const result: RemainingBatch[] = [];
  for (const batch of batches ?? []) {
    if (batch.at > at) continue;
    let quantity = batch.quantity;
    for (const take of batch.takes) if (take.at <= at) quantity -= take.quantity;
    if (quantity > EPSILON) result.push({ batch, quantity });
  }
  return result;
}

/** "past its 3 days", "past its 1 day", or "past the day it’s bought" for a keep time of 0. */
export function pastKeepText(keepsDays: number): string {
  if (keepsDays === 0) return t('freshness.pastSameDay');
  if (keepsDays === 1) return t('freshness.pastDay');
  return t('freshness.pastDays', { days: keepsDays });
}

/** What mealtimes would eat of a trip's batch on or after its off-from date. */
export interface TripStale {
  /** Over `EPSILON`. */
  readonly quantity: number;
  /** The mealtimes' dates, each once, in order. */
  readonly dates: readonly LocalDate[];
}

/**
 * The stale takes of the batch a trip added (`plan.batches` for one
 * ingredient): its mealtime takes dated on or after its `offFrom`, which are
 * its stale uses. Undefined when the trip added no batch or none of it is
 * eaten stale.
 */
export function tripBatchStale(
  batches: readonly Batch[] | undefined,
  tripId: string
): TripStale | undefined {
  const batch = batches?.find(
    (item) => item.source.type === 'trip' && item.source.tripId === tripId
  );
  if (!batch) return undefined;
  let quantity = 0;
  const dates: LocalDate[] = [];
  for (const take of batch.takes) {
    const date = dateOf(take.at);
    if (take.source.type !== 'mealtime' || date < batch.offFrom) continue;
    quantity += take.quantity;
    if (dates.at(-1) !== date) dates.push(date);
  }
  return quantity > EPSILON ? { quantity, dates } : undefined;
}
