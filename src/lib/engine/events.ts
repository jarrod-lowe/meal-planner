// Each ingredient's events, in walk order (DESIGN §3.4).
import type {
  ConsumptionLine,
  HolidayFacts,
  Ingredient,
  LocalDateTime,
  ManualStockChange,
  ShoppingTrip,
  StockChange
} from './types.js';

export interface ManualEvent {
  type: 'manual';
  at: LocalDateTime;
  change: ManualStockChange;
}

/** A trip covering the ingredient's shop section. */
export interface TripEvent {
  type: 'trip';
  at: LocalDateTime;
  trip: ShoppingTrip;
}

export interface MealtimeEvent {
  type: 'mealtime';
  at: LocalDateTime;
  mealId: string;
  /** For the tie-break between meals at the same time. */
  mealName: string;
  mealtimeId: string;
  /** What the mealtime consumes of the ingredient. */
  quantity: number;
}

export type StockEvent = ManualEvent | TripEvent | MealtimeEvent;

/** Text order that doesn't depend on the runtime's locale. */
const collator = new Intl.Collator('en', { sensitivity: 'base', numeric: true });

/** By code unit: for ids. */
export function compareIds(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

/** Compares text as people read it, then by code unit, so it's a total order. */
export function compareText(a: string, b: string): number {
  return collator.compare(a, b) || compareIds(a, b);
}

/** By name, then unit, then id. */
export function compareIngredients(a: Ingredient, b: Ingredient): number {
  return compareText(a.name, b.name) || compareText(a.unit, b.unit) || compareIds(a.id, b.id);
}

/** Manual changes, then trips, then mealtimes at the same time. */
const RANK: Record<StockEvent['type'], number> = { manual: 0, trip: 1, mealtime: 2 };

/**
 * By `at`, then type rank, then manual changes and trips by id, mealtimes by
 * meal name and mealtime id.
 */
export function compareEvents(a: StockEvent, b: StockEvent): number {
  if (a.at !== b.at) return a.at < b.at ? -1 : 1;
  if (a.type !== b.type) return RANK[a.type] - RANK[b.type];
  if (a.type === 'manual' && b.type === 'manual') return compareIds(a.change.id, b.change.id);
  if (a.type === 'trip' && b.type === 'trip') return compareIds(a.trip.id, b.trip.id);
  if (a.type === 'mealtime' && b.type === 'mealtime') {
    return compareText(a.mealName, b.mealName) || compareIds(a.mealtimeId, b.mealtimeId);
  }
  return 0;
}

const isManual = (change: StockChange): change is ManualStockChange => change.kind !== 'purchase';

/**
 * Each ingredient's events, sorted (DESIGN §3.4). Only ingredients with at
 * least one manual change or mealtime are present, in ingredient order
 * (`compareIngredients`).
 *
 * - Manual changes count when their ingredient exists (soft-deleted or not).
 * - Mealtimes come from `consumption`, which already skips missing
 *   ingredients.
 * - A trip is an event for each of those ingredients whose shop section it
 *   covers, whatever its status (a `done` trip is walked as planned until
 *   phase 8). An ingredient with no need and no stock gets no events just
 *   because a trip could buy it.
 * - Purchases make no events until phase 8.
 */
export function stockEvents(
  facts: HolidayFacts,
  consumption: ReadonlyMap<string, ConsumptionLine[]>,
  ingredients: ReadonlyMap<string, Ingredient>
): Map<string, StockEvent[]> {
  const byIngredient = new Map<string, StockEvent[]>();
  const push = (ingredientId: string, event: StockEvent) => {
    const events = byIngredient.get(ingredientId);
    if (events) events.push(event);
    else byIngredient.set(ingredientId, [event]);
  };

  for (const change of facts.stockChanges) {
    if (!isManual(change) || !ingredients.has(change.ingredientId)) continue;
    push(change.ingredientId, { type: 'manual', at: change.at, change });
  }

  for (const meal of facts.meals) {
    for (const mealtime of meal.mealtimes) {
      for (const line of consumption.get(mealtime.id) ?? []) {
        push(line.ingredientId, {
          type: 'mealtime',
          at: mealtime.at,
          mealId: meal.id,
          mealName: meal.name,
          mealtimeId: mealtime.id,
          quantity: line.quantity
        });
      }
    }
  }

  const ordered = [...byIngredient.keys()]
    .map((id) => ingredients.get(id))
    .filter((i): i is Ingredient => i !== undefined)
    .sort(compareIngredients);

  for (const trip of facts.trips) {
    const sections = new Set(trip.sections);
    for (const ingredient of ordered) {
      if (sections.has(ingredient.shopSection)) {
        push(ingredient.id, { type: 'trip', at: trip.at, trip });
      }
    }
  }

  return new Map(ordered.map((i) => [i.id, (byIngredient.get(i.id) ?? []).sort(compareEvents)]));
}
