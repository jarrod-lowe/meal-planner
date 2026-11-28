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

/** What a covering trip is to buy of the ingredient; over `EPSILON`. */
export interface Listed {
  tripId: string;
  listQuantity: number;
}

export interface WalkResult {
  /**
   * In event order: one entry per manual change and mealtime, and one per
   * trip that buys something.
   */
  stock: StockEntry[];
  /** In event order. */
  shortfalls: Shortfall[];
  overdraws: Overdraw[];
  /** In event order: only trips that buy something. */
  listed: Listed[];
}

/**
 * The least a covering trip at `index` must buy so that its window (the
 * events after it, up to the next covering trip) never runs short, starting
 * from `balance`: the window's peak net outflow less the balance, or 0 when
 * that's at most `EPSILON`.
 */
function listQuantity(events: StockEvent[], index: number, balance: number): number {
  let out = 0;
  let peak = 0;
  for (let i = index + 1; i < events.length; i++) {
    const event = events[i]!;
    if (event.type === 'trip') break;
    if (event.type === 'mealtime') out += event.quantity;
    else if (event.change.kind === 'add') out -= event.change.quantity;
    else out += event.change.quantity;
    peak = Math.max(peak, out);
  }
  const quantity = peak - balance;
  return quantity > EPSILON ? quantity : 0;
}

/**
 * Walks one ingredient's events from a balance of 0. A remove or a mealtime
 * takes at most the balance, so the balance never goes negative; what moved
 * is the entry's `delta`.
 *
 * Every trip event is a covering trip, and is walked as planned: assumed to
 * buy its list, whatever its time or status, until phase 8 records purchases.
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
    } else if (event.type === 'trip') {
      delta = listQuantity(events, index, balance);
      if (delta === 0) return;
      balance += delta;
      result.listed.push({ tripId: event.trip.id, listQuantity: delta });
      result.stock.push({
        at: event.at,
        source: { type: 'trip', tripId: event.trip.id, assumed: true },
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
