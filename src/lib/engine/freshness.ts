// The batch walk (DESIGN §3): a second pass over the timeline of an
// ingredient with a keep time, splitting its stock into batches. Advice only:
// it reads the walk's timeline and changes nothing in it.
import { addDays, dateOf } from './dates.js';
import type {
  Batch,
  GoesOff,
  Holiday,
  LocalDate,
  LocalDateTime,
  StaleUse,
  StockEntry
} from './types.js';
import { EPSILON as EPSILON_EXPORT } from './walk.js';

// Read once: under Vitest every read of an imported binding is a getter call.
const EPSILON = EPSILON_EXPORT;

export interface FreshnessResult {
  /** In the order they were added. */
  batches: Batch[];
  /** In timeline order, then oldest batch first. */
  staleUses: StaleUse[];
  /** Oldest batch first. */
  goesOff: GoesOff[];
}

/** One ingredient's batch walk: see `batchWalker`. */
export type BatchWalk = (
  ingredientId: string,
  keepsDays: number,
  stock: readonly StockEntry[]
) => FreshnessResult;

/**
 * A batch walk for one plan's holiday and `now`. It remembers each date's
 * good-through and off-from dates, as batches share few dates and `addDays`
 * is most of the walk's cost.
 *
 * The walk splits one ingredient's timeline (the walk's `stock`, in event
 * order) into batches, for an ingredient that keeps `keepsDays` days:
 *
 * - Each entry that adds stock (a manual add, or a trip or extra purchase that
 *   moves stock) starts a batch of its `delta`, good through its date plus
 *   `keepsDays` and off from the day after. It's `assumed` when the trip entry
 *   is.
 * - Each entry that takes stock (a mealtime or a manual removal) takes its
 *   `delta`, which is only what actually moved, from the oldest batches first.
 *   So after every entry the batches' remaining quantities sum to its balance.
 * - A mealtime taking from a batch on or after its off-from date is a stale use
 *   of what it took from that batch, one per batch; `past` is `at < now`. A
 *   removal is never a stale use.
 * - A batch with stock left at the end of its good-through date, when that
 *   date is within the holiday's dates, goes off unused: what was left less
 *   what later mealtimes take from it (its stale uses), when that's more than
 *   `EPSILON`. A later removal doesn't reduce it: stock thrown out still went
 *   off unused.
 */
export function batchWalker(
  holiday: Pick<Holiday, 'startDate' | 'endDate'>,
  now: LocalDateTime
): BatchWalk {
  /** By keep time, then date added: `[goodThrough, offFrom]`. */
  const dates = new Map<number, Map<LocalDate, [LocalDate, LocalDate]>>();
  const keep = (date: LocalDate, keepsDays: number): [LocalDate, LocalDate] => {
    let byDate = dates.get(keepsDays);
    if (!byDate) dates.set(keepsDays, (byDate = new Map<LocalDate, [LocalDate, LocalDate]>()));
    let found = byDate.get(date);
    if (!found) {
      const goodThrough = addDays(date, keepsDays);
      byDate.set(date, (found = [goodThrough, addDays(goodThrough, 1)]));
    }
    return found;
  };

  return (ingredientId, keepsDays, stock) => {
    const result: FreshnessResult = { batches: [], staleUses: [], goesOff: [] };
    const { batches } = result;
    /** Each batch's remaining quantity. */
    const left: number[] = [];
    /** The first batch that may have stock left. */
    let oldest = 0;
    /** The first batch whose good-through date hasn't ended yet. */
    let open = 0;
    /** Each closed batch's index in `result.goesOff`, if it has an entry. */
    const goesOffAt: (number | undefined)[] = [];

    /** Ends every open batch good through before `date` (or all of them). */
    const close = (date?: LocalDate) => {
      // Batches are added in date order with one keep time, so their
      // good-through dates never decrease.
      while (open < batches.length && (date === undefined || batches[open]!.goodThrough < date)) {
        const batch = batches[open]!;
        const quantity = left[open]!;
        const { goodThrough } = batch;
        if (
          quantity > EPSILON &&
          goodThrough >= holiday.startDate &&
          goodThrough <= holiday.endDate
        ) {
          goesOffAt[open] = result.goesOff.length;
          result.goesOff.push({
            ingredientId,
            quantity,
            goodThrough,
            batchAt: batch.at,
            source: batch.source,
            assumed: batch.assumed
          });
        }
        open++;
      }
    };

    for (const { at, source, delta } of stock) {
      const date = dateOf(at);
      close(date);
      if (delta > 0 && source.type !== 'mealtime') {
        const [goodThrough, offFrom] = keep(date, keepsDays);
        batches.push({
          source,
          at,
          goodThrough,
          offFrom,
          quantity: delta,
          assumed: source.type === 'trip' && source.assumed,
          takes: []
        });
        left.push(delta);
      } else if (delta < 0 && source.type !== 'trip') {
        let rest = -delta;
        for (let i = oldest; i < batches.length && rest > EPSILON; i++) {
          const quantity = Math.min(left[i]!, rest);
          if (quantity <= EPSILON) continue;
          const batch = batches[i]!;
          left[i]! -= quantity;
          rest -= quantity;
          batch.takes.push({ at, source, quantity });
          if (source.type === 'mealtime' && batch.offFrom <= date) {
            result.staleUses.push({
              mealtimeId: source.mealtimeId,
              mealId: source.mealId,
              ingredientId,
              at,
              quantity,
              offFrom: batch.offFrom,
              batchAt: batch.at,
              past: at < now
            });
            // Eaten, so not unused.
            const g = goesOffAt[i];
            if (g !== undefined) result.goesOff[g]!.quantity -= quantity;
          }
        }
        while (oldest < batches.length && left[oldest]! <= EPSILON) oldest++;
      }
    }
    close();
    result.goesOff = result.goesOff.filter((g) => g.quantity > EPSILON);

    return result;
  };
}
