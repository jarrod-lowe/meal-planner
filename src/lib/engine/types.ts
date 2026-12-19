// The engine's inputs and outputs (DESIGN §3). Stored facts come from the
// generated API types.
import type { components } from '#lib/api/types.js';

type Schemas = components['schemas'];

export type LocalDate = Schemas['LocalDate'];
export type LocalDateTime = Schemas['LocalDateTime'];
export type Holiday = Schemas['Holiday'];
export type Attendee = Schemas['Attendee'];
export type Meal = Schemas['Meal'];
export type Mealtime = Schemas['Mealtime'];
export type Recipe = Schemas['Recipe'];
export type RecipeLine = Schemas['RecipeLine'];
export type Ingredient = Schemas['Ingredient'];

/** A trip at a time, covering some shop sections; planned until it's finished. */
export type ShoppingTrip = Schemas['ShoppingTrip'];

/** An `add` or `remove` at its own time. */
export type ManualStockChange = Schemas['ManualStockChange'];

/** Happens at its trip's `at`; it has no time of its own. */
export type Purchase = Schemas['Purchase'];

/** A shopper's decision that a trip won't get an ingredient, or any more of it. */
export type NotGetting = Schemas['NotGetting'];

export type StockChange = Schemas['StockChange'];

export interface HolidayFacts {
  holiday: Holiday;
  attendees: Attendee[];
  meals: Meal[];
  trips: ShoppingTrip[];
  stockChanges: StockChange[];
}

export interface Catalogue {
  recipes: Recipe[];
  ingredients: Ingredient[];
}

/** Scaled to the mealtime's servings. */
export interface ConsumptionLine {
  ingredientId: string;
  quantity: number;
}

export interface ShoppingListLine {
  ingredientId: string;
  /** What the plan says to buy (0 if only recorded, not listed). */
  listQuantity: number;
  /** Sum of purchases recorded against this trip. */
  recordedQuantity: number;
  /**
   * Present, and true, only when the trip is marked not getting the ingredient
   * (a `notGetting` change), whatever its status.
   */
  notGetting?: true;
}

export interface Shortfall {
  mealtimeId: string;
  mealId: string;
  ingredientId: string;
  at: LocalDateTime;
  needed: number;
  available: number;
  missing: number;
  /** `at` < now */
  past: boolean;
}

export type StockSource =
  | { type: 'manual'; stockChangeId: string }
  /** `assumed`: a planned covering trip adding more than was recorded. */
  | { type: 'trip'; tripId: string; assumed: boolean }
  | { type: 'mealtime'; mealtimeId: string; mealId: string };

export interface StockEntry {
  at: LocalDateTime;
  source: StockSource;
  /** Signed; what actually moved. */
  delta: number;
  /** After this entry; never negative. */
  balance: number;
}

/** Where a batch came from: a manual add, or a trip (covering or an extra purchase). */
export type BatchSource = Extract<StockSource, { type: 'manual' | 'trip' }>;

/** A mealtime or manual removal taking from a batch: only what actually moved. */
export interface BatchTake {
  at: LocalDateTime;
  source: Extract<StockSource, { type: 'manual' | 'mealtime' }>;
  quantity: number;
}

/**
 * One addition of an ingredient with a keep time: the stock it added and what
 * took from it. Freshness is by calendar day only.
 */
export interface Batch {
  source: BatchSource;
  at: LocalDateTime;
  /** The date of `at` plus the ingredient's `keepsDays`. */
  goodThrough: LocalDate;
  /** The day after `goodThrough`: the first day it may be off. */
  offFrom: LocalDate;
  /** What the addition moved: a trip entry's `delta`. */
  quantity: number;
  /** A planned trip's batch whose timeline entry is assumed. */
  assumed: boolean;
  /** In walk order. */
  takes: BatchTake[];
}

/**
 * A mealtime taking from a batch on or after its `offFrom` date: one per
 * mealtime, ingredient and stale batch it takes from.
 */
export interface StaleUse {
  mealtimeId: string;
  mealId: string;
  ingredientId: string;
  at: LocalDateTime;
  /** What it took from this batch, all of it stale. */
  quantity: number;
  offFrom: LocalDate;
  /** The batch's `at`. */
  batchAt: LocalDateTime;
  /** `at` < now */
  past: boolean;
}

/** A batch with stock left at the end of its `goodThrough` date, within the holiday's dates. */
export interface GoesOff {
  ingredientId: string;
  /** What is left at the end of `goodThrough`, less what later mealtimes take from it (its stale uses). */
  quantity: number;
  goodThrough: LocalDate;
  batchAt: LocalDateTime;
  source: BatchSource;
  assumed: boolean;
}

/** DESIGN §3.6, in the order `plan()` sorts them. */
export type Warning =
  /** Only if one of the meal's mealtimes is at or after now. */
  | { code: 'meal-without-recipe'; mealId: string }
  | { code: 'mealtime-without-attendees'; mealId: string; mealtimeId: string }
  | { code: 'missing-recipe'; mealId: string; recipeId: string }
  | { code: 'missing-ingredient'; ingredientId: string; recipeId?: string; stockChangeId?: string }
  | { code: 'removed-more-than-stock'; stockChangeId: string; ingredientId: string; excess: number }
  /** Planned and at < now. */
  | { code: 'trip-not-finished'; tripId: string }
  | { code: 'outside-holiday-dates'; mealId?: string; tripId?: string; stockChangeId?: string };

export type WarningCode = Warning['code'];

export interface Plan {
  /** By mealtime id. Only mealtimes that consume: a resolvable recipe and servings > 0. */
  consumption: Map<string, ConsumptionLine[]>;
  /** By trip id. */
  shoppingLists: Map<string, ShoppingListLine[]>;
  /** Sorted by time, then ingredient name. */
  shortfalls: Shortfall[];
  /** By ingredient id: its full timeline. */
  stock: Map<string, StockEntry[]>;
  warnings: Warning[];
  /**
   * By ingredient id, only for ingredients with a keep time and a timeline:
   * their batches in the order they were added. Advice only: nothing else
   * in the plan depends on them.
   */
  batches: Map<string, Batch[]>;
  /** Sorted like `shortfalls`, then by batch (oldest first). */
  staleUses: StaleUse[];
  /** By ingredient (name, unit, id), then batch (oldest first). */
  goesOff: GoesOff[];
}
