// The alerts badge on Overview's navigation item (DESIGN §7.2): what Overview
// lists, its upcoming shortfall cards and its warnings.
import type { Plan } from '#lib/engine/index.js';
import { shortfallCards } from './shortfall-cards.js';

export function alertCount(plan: Pick<Plan, 'shortfalls' | 'warnings'>): number {
  return shortfallCards(plan.shortfalls).upcoming.length + plan.warnings.length;
}
