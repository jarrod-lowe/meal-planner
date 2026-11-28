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

export interface WalkResult {
  /** One entry per event, in event order. */
  stock: StockEntry[];
  /** In event order. */
  shortfalls: Shortfall[];
  overdraws: Overdraw[];
}

/**
 * Walks one ingredient's events from a balance of 0. A remove or a mealtime
 * takes at most the balance, so the balance never goes negative; what moved
 * is the entry's `delta`.
 */
export function walk(ingredientId: string, events: StockEvent[], now: LocalDateTime): WalkResult {
  const result: WalkResult = { stock: [], shortfalls: [], overdraws: [] };
  let balance = 0;

  for (const event of events) {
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
  }

  return result;
}
