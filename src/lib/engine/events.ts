// Each ingredient's events, in walk order (DESIGN §3.4).
import { MEAL_SLOTS, type MealSlot } from '#lib/model/slots.js';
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
  /** The sum of the trip's purchases of the ingredient; 0 when there are none. */
  recorded: number;
  /** Whether the trip has a `notGetting` change for the ingredient. */
  notGetting: boolean;
}

/** A trip that doesn't cover the ingredient's section, but has purchases of it. */
export interface ExtraPurchaseEvent {
  type: 'extra';
  at: LocalDateTime;
  trip: ShoppingTrip;
  /** The sum of the trip's purchases of the ingredient; over 0. */
  recorded: number;
  /** Whether the trip has a `notGetting` change for the ingredient. */
  notGetting: boolean;
}

export interface MealtimeEvent {
  type: 'mealtime';
  at: LocalDateTime;
  mealId: string;
  /** The meal's slot: with `mealId`, the tie-break between meals at the same time. */
  slot: MealSlot;
  mealtimeId: string;
  /** What the mealtime consumes of the ingredient. */
  quantity: number;
}

export type StockEvent = ManualEvent | TripEvent | ExtraPurchaseEvent | MealtimeEvent;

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

/** A slot's position in `MEAL_SLOTS`, the planner's column order. */
const SLOT_RANK = new Map<MealSlot | undefined, number>(MEAL_SLOTS.map((slot, i) => [slot, i]));

/** What the mealtime tie-break of DESIGN §3.4 looks at. */
export interface MealtimeKey {
  /** Absent only for a meal that can't be found, which sorts after every slot. */
  slot: MealSlot | undefined;
  mealId: string;
  mealtimeId: string;
}

/**
 * The tie-break between mealtimes at the same time: by slot (in `MEAL_SLOTS`
 * order), then meal id, then mealtime id. The planner's order, and not the
 * meals' names, which may be empty.
 */
export function compareMealtimes(a: MealtimeKey, b: MealtimeKey): number {
  return (
    (SLOT_RANK.get(a.slot) ?? MEAL_SLOTS.length) - (SLOT_RANK.get(b.slot) ?? MEAL_SLOTS.length) ||
    compareIds(a.mealId, b.mealId) ||
    compareIds(a.mealtimeId, b.mealtimeId)
  );
}

/** Manual changes, then trips (covering or extra purchases), then mealtimes at the same time. */
const RANK: Record<StockEvent['type'], number> = { manual: 0, trip: 1, extra: 1, mealtime: 2 };

const isTrip = (e: StockEvent): e is TripEvent | ExtraPurchaseEvent =>
  e.type === 'trip' || e.type === 'extra';

/**
 * By `at`, then type rank, then manual changes and trips (covering or extra
 * purchases, together) by id, mealtimes by `compareMealtimes`.
 */
export function compareEvents(a: StockEvent, b: StockEvent): number {
  if (a.at !== b.at) return a.at < b.at ? -1 : 1;
  if (RANK[a.type] !== RANK[b.type]) return RANK[a.type] - RANK[b.type];
  if (a.type === 'manual' && b.type === 'manual') return compareIds(a.change.id, b.change.id);
  if (isTrip(a) && isTrip(b)) return compareIds(a.trip.id, b.trip.id);
  if (a.type === 'mealtime' && b.type === 'mealtime') return compareMealtimes(a, b);
  return 0;
}

export const isManual = (change: StockChange): change is ManualStockChange =>
  change.kind === 'add' || change.kind === 'remove';

/**
 * Each ingredient's events, sorted (DESIGN §3.4). Only ingredients with at
 * least one manual change, mealtime or recorded purchase are present, in
 * ingredient order (`compareIngredients`).
 *
 * - Manual changes and purchases count when their ingredient exists
 *   (soft-deleted or not). A purchase whose trip doesn't exist is ignored.
 *   A trip's purchases of an ingredient are summed in id order.
 * - Mealtimes come from `consumption`, which already skips missing
 *   ingredients.
 * - A trip is a covering event for each of those ingredients whose shop
 *   section it covers, whatever its status, carrying what it recorded of the
 *   ingredient (0 when nothing). An ingredient with no need, stock or purchase
 *   gets no events just because a trip could buy it.
 * - A trip that doesn't cover the section but recorded purchases of the
 *   ingredient is an extra purchase event.
 * - A `notGetting` change marks its trip's event for its ingredient, covering
 *   or extra, whatever the trip's status. One on a trip that doesn't exist is
 *   ignored, and two for the same trip and ingredient are one. A mark alone
 *   gives an ingredient no events.
 */
export function stockEvents(
  facts: HolidayFacts,
  consumption: ReadonlyMap<string, ConsumptionLine[]>,
  ingredients: ReadonlyMap<string, Ingredient>
): Map<string, StockEvent[]> {
  const byIngredient = new Map<string, StockEvent[]>();
  const push = (ingredientId: string, event?: StockEvent) => {
    const events = byIngredient.get(ingredientId);
    if (!events) byIngredient.set(ingredientId, event ? [event] : []);
    else if (event) events.push(event);
  };

  const tripIds = new Set(facts.trips.map((t) => t.id));
  /** By trip id, then ingredient id: the sum of its purchases. */
  const bought = new Map<string, Map<string, number>>();
  /** By trip id: the ingredients it isn't getting. */
  const marked = new Map<string, Set<string>>();

  // By id, so purchases sum in the same order whatever the facts' order:
  // floating-point addition isn't associative.
  const changes = [...facts.stockChanges].sort((a, b) => compareIds(a.id, b.id));
  for (const change of changes) {
    if (!ingredients.has(change.ingredientId)) continue;
    if (isManual(change)) {
      push(change.ingredientId, { type: 'manual', at: change.at, change });
    } else if (change.kind === 'purchase' && tripIds.has(change.tripId)) {
      const byTrip = bought.get(change.tripId) ?? new Map<string, number>();
      bought.set(change.tripId, byTrip);
      byTrip.set(change.ingredientId, (byTrip.get(change.ingredientId) ?? 0) + change.quantity);
      push(change.ingredientId);
    } else if (change.kind === 'notGetting' && tripIds.has(change.tripId)) {
      const byTrip = marked.get(change.tripId) ?? new Set<string>();
      marked.set(change.tripId, byTrip);
      byTrip.add(change.ingredientId);
    }
  }

  for (const meal of facts.meals) {
    for (const mealtime of meal.mealtimes) {
      for (const line of consumption.get(mealtime.id) ?? []) {
        push(line.ingredientId, {
          type: 'mealtime',
          at: mealtime.at,
          mealId: meal.id,
          slot: meal.slot,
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
    const byTrip = bought.get(trip.id);
    const notGetting = marked.get(trip.id);
    for (const ingredient of ordered) {
      const recorded = byTrip?.get(ingredient.id) ?? 0;
      const event = {
        at: trip.at,
        trip,
        recorded,
        notGetting: notGetting?.has(ingredient.id) ?? false
      };
      if (sections.has(ingredient.shopSection)) {
        push(ingredient.id, { type: 'trip', ...event });
      } else if (byTrip?.has(ingredient.id)) {
        push(ingredient.id, { type: 'extra', ...event });
      }
    }
  }

  return new Map(ordered.map((i) => [i.id, (byIngredient.get(i.id) ?? []).sort(compareEvents)]));
}
