// The alerts badge on Overview's navigation item (DESIGN §7.2): what Overview
// lists, its upcoming shortfall cards and its warnings, plus one per upcoming
// mealtime that uses stock that may have gone off. Past stale uses and stock
// that goes off unused don't count.
import type { Plan } from '#lib/engine/index.js';
import { shortfallCards } from './shortfall-cards.js';

export function alertCount(plan: Pick<Plan, 'shortfalls' | 'warnings' | 'staleUses'>): number {
  const staleMealtimes = new Set(
    plan.staleUses.filter((use) => !use.past).map((use) => use.mealtimeId)
  );
  return (
    shortfallCards(plan.shortfalls).upcoming.length + plan.warnings.length + staleMealtimes.size
  );
}
