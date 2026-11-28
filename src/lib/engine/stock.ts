// Reading the stock timeline (DESIGN §3.1).
import type { LocalDateTime, Plan } from './types.js';

/**
 * An ingredient's balance after every timeline entry at or before `at`, or 0
 * when there is none (or the ingredient has no timeline). The stock view calls
 * it with now.
 */
export function stockAt(
  plan: Pick<Plan, 'stock'>,
  ingredientId: string,
  at: LocalDateTime
): number {
  let balance = 0;
  for (const entry of plan.stock.get(ingredientId) ?? []) {
    if (entry.at > at) break;
    balance = entry.balance;
  }
  return balance;
}
