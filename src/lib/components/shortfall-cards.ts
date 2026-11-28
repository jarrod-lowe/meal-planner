// Overview's shortfall cards (DESIGN §7.4): one per mealtime that runs short,
// in the plan's shortfall order by each mealtime's first shortfall.
import type { LocalDateTime, Shortfall } from '#lib/engine/index.js';

export interface ShortfallCard {
  readonly mealtimeId: string;
  readonly mealId: string;
  readonly at: LocalDateTime;
  /** The mealtime's short ingredients, in the plan's order. */
  readonly shortfalls: readonly Shortfall[];
}

export interface ShortfallCards {
  readonly upcoming: readonly ShortfallCard[];
  readonly past: readonly ShortfallCard[];
}

/** Groups the plan's shortfalls (already sorted) by mealtime. */
export function shortfallCards(shortfalls: readonly Shortfall[]): ShortfallCards {
  const cards = new Map<string, { card: ShortfallCard; lines: Shortfall[]; past: boolean }>();
  for (const shortfall of shortfalls) {
    let entry = cards.get(shortfall.mealtimeId);
    if (!entry) {
      const lines: Shortfall[] = [];
      entry = {
        card: {
          mealtimeId: shortfall.mealtimeId,
          mealId: shortfall.mealId,
          at: shortfall.at,
          shortfalls: lines
        },
        lines,
        // One mealtime has one time, so its shortfalls are all past or all upcoming.
        past: shortfall.past
      };
      cards.set(shortfall.mealtimeId, entry);
    }
    entry.lines.push(shortfall);
  }
  const all = [...cards.values()];
  return {
    upcoming: all.filter((entry) => !entry.past).map((entry) => entry.card),
    past: all.filter((entry) => entry.past).map((entry) => entry.card)
  };
}
