// One ingredient's walk through its sorted events (DESIGN §3.5).
import type { StockEvent } from './events.js';
import type { LocalDateTime, Shortfall, StockEntry } from './types.js';

/** Differences smaller than this are treated as zero (DESIGN §1). */
export const EPSILON = 1e-9;

/** A removal of more than was in stock: `excess` is what couldn't be taken. */
export interface Overdraw {
  stockChangeId: string;
  excess: number;
}

/** A trip's shopping list line for the ingredient: one quantity is over `EPSILON`. */
export interface Listed {
  tripId: string;
  listQuantity: number;
  recordedQuantity: number;
  /** Whether the trip is marked not getting the ingredient. */
  notGetting: boolean;
}

export interface WalkResult {
  /**
   * In event order: one entry per manual change and mealtime, and one per
   * trip event that moves stock.
   */
  stock: StockEntry[];
  /** In event order. */
  shortfalls: Shortfall[];
  overdraws: Overdraw[];
  /** In event order: only trips with something to buy or bought. */
  listed: Listed[];
}

const over = (quantity: number) => (quantity > EPSILON ? quantity : 0);

/**
 * The least a covering trip at `index` must buy so that its window (the
 * events after it, up to the next covering trip) never runs short, starting
 * from `balance`: the window's peak net outflow less the balance, or 0 when
 * that's at most `EPSILON`. An extra purchase in the window reduces the
 * outflow by what was recorded, and doesn't end it.
 */
function listQuantity(events: StockEvent[], index: number, balance: number): number {
  let out = 0;
  let peak = 0;
  for (let i = index + 1; i < events.length; i++) {
    const event = events[i]!;
    if (event.type === 'trip') break;
    if (event.type === 'mealtime') out += event.quantity;
    else if (event.type === 'extra') out -= event.recorded;
    else if (event.change.kind === 'add') out -= event.change.quantity;
    else out += event.change.quantity;
    peak = Math.max(peak, out);
  }
  return over(peak - balance);
}

/**
 * Walks one ingredient's events from a balance of 0. A remove or a mealtime
 * takes at most the balance, so the balance never goes negative; what moved
 * is the entry's `delta`.
 *
 * - A planned covering trip contributes `max(listQuantity, recorded)`: buying
 *   more than listed counts at once, and less is assumed made up until the
 *   trip is finished. Its entry is `assumed` only when it contributes more
 *   than was recorded.
 * - A planned covering trip not getting the ingredient (a `notGetting` mark)
 *   contributes only `recorded`, as a done one does, so it's never assumed;
 *   its list quantity is still worked out, for the line.
 * - A done covering trip contributes only `recorded`; its list quantity is
 *   still worked out from the balance, for the line. A mark changes
 *   nothing on it.
 * - An extra purchase contributes exactly `recorded`, whatever the trip's
 *   status, with the line `{ listQuantity: 0, recordedQuantity }`.
 */
export function walk(ingredientId: string, events: StockEvent[], now: LocalDateTime): WalkResult {
  const result: WalkResult = { stock: [], shortfalls: [], overdraws: [], listed: [] };
  let balance = 0;

  events.forEach((event, index) => {
    let delta: number;
    if (event.type === 'manual') {
      const { change } = event;
      if (change.kind === 'add') {
        delta = change.quantity;
      } else {
        const taken = Math.min(change.quantity, balance);
        delta = 0 - taken;
        if (change.quantity - taken > EPSILON) {
          result.overdraws.push({ stockChangeId: change.id, excess: change.quantity - taken });
        }
      }
      balance += delta;
      result.stock.push({
        at: event.at,
        source: { type: 'manual', stockChangeId: change.id },
        delta,
        balance
      });
    } else if (event.type === 'trip' || event.type === 'extra') {
      const recorded = over(event.recorded);
      const list = event.type === 'trip' ? listQuantity(events, index, balance) : 0;
      // Not getting it: only what was recorded, as on a done trip.
      const assumesList =
        event.type === 'trip' && event.trip.status === 'planned' && !event.notGetting;
      delta = assumesList ? Math.max(list, recorded) : recorded;
      if (list > 0 || recorded > 0) {
        result.listed.push({
          tripId: event.trip.id,
          listQuantity: list,
          recordedQuantity: event.recorded,
          notGetting: event.notGetting
        });
      }
      if (delta === 0) return;
      balance += delta;
      result.stock.push({
        at: event.at,
        source: { type: 'trip', tripId: event.trip.id, assumed: delta - recorded > EPSILON },
        delta,
        balance
      });
    } else {
      const needed = event.quantity;
      const available = balance;
      if (needed - available > EPSILON) {
        result.shortfalls.push({
          mealtimeId: event.mealtimeId,
          mealId: event.mealId,
          ingredientId,
          at: event.at,
          needed,
          available,
          missing: needed - available,
          past: event.at < now
        });
      }
      delta = 0 - Math.min(needed, available);
      balance += delta;
      result.stock.push({
        at: event.at,
        source: { type: 'mealtime', mealtimeId: event.mealtimeId, mealId: event.mealId },
        delta,
        balance
      });
    }
  });

  return result;
}
