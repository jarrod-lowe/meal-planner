// The Got it sheet's working copy (DESIGN §7.4, Shopping mode): the prefill,
// the − and + steps, the checks before saving, and what a save sends.
import type { Schemas } from '#lib/api/client.js';
import {
  EPSILON,
  plan as runEngine,
  type Catalogue,
  type HolidayFacts,
  type LocalDateTime,
  type Plan,
  type ShoppingListLine
} from '#lib/engine/index.js';
import { formatQuantity } from '#lib/format/quantity.js';
import { tripBatchStale, type TripStale } from '#lib/plan/freshness.js';
import type { LaterNeed } from '#lib/plan/later-needs.js';

export interface PurchaseDraft {
  /** `null` until something else is picked. */
  ingredientId: string | null;
  /** `null` while the quantity input is empty. */
  quantity: number | null;
}

export type PurchaseFields = Omit<Schemas['PurchaseInput'], 'version'>;

export interface PurchaseErrors {
  ingredient?: 'ingredientRequired';
  quantity?: 'quantityRequired' | 'quantityPositive';
}

/**
 * What the Got it sheet opens for: a new purchase (of a line, or something
 * else, with `ingredientId: null` to pick it first), a stored one, a
 * recorded line's purchases, or a line marked not getting (to undo it).
 */
export type PurchaseRequest =
  | {
      readonly mode: 'new';
      readonly tripId: string;
      readonly ingredientId: string | null;
      readonly line?: Pick<ShoppingListLine, 'listQuantity' | 'recordedQuantity'>;
      /** What later trips want of the ingredient, for the sheet's picks; from Got it or Buy now. */
      readonly later?: readonly LaterNeed[];
      /** Opened from Buy now, for an ingredient only later trips want. */
      readonly buyNow?: boolean;
    }
  | { readonly mode: 'edit'; readonly purchaseId: string }
  | {
      readonly mode: 'line';
      readonly tripId: string;
      readonly ingredientId: string;
      readonly line: Pick<ShoppingListLine, 'listQuantity' | 'recordedQuantity'>;
    }
  | {
      readonly mode: 'notGetting';
      readonly tripId: string;
      readonly ingredientId: string;
      readonly line: Pick<ShoppingListLine, 'listQuantity' | 'recordedQuantity'>;
    };

/** Rounds to the display format (at most 2 decimal places). */
const display = (quantity: number) => Number(formatQuantity(quantity));

/**
 * A new purchase, prefilled with what's still to get on the line
 * (`listQuantity − recordedQuantity`, in the display format), or 1 for
 * something else or a line already got in full. With later needs, the first
 * of `quantityPicks`.
 */
export function newPurchaseDraft(
  ingredientId: string | null,
  line?: Pick<ShoppingListLine, 'listQuantity' | 'recordedQuantity'>,
  later: readonly LaterNeed[] = []
): PurchaseDraft {
  const first = quantityPicks(later, line)[0];
  if (first) return { ingredientId, quantity: first.quantity };
  const left = line ? display(line.listQuantity - line.recordedQuantity) : 0;
  return { ingredientId, quantity: left > EPSILON ? left : 1 };
}

/** The working copy of a stored purchase, for editing it. */
export function draftFromPurchase(purchase: Schemas['Purchase']): PurchaseDraft {
  return { ingredientId: purchase.ingredientId, quantity: purchase.quantity };
}

/** Drops float noise from a step, such as `0.1 + 1`, without rounding what was typed. */
const clean = (quantity: number) => Math.round(quantity * 1e9) / 1e9;

/** One more; an empty quantity becomes 1. */
export function stepUp(quantity: number | null): number {
  return quantity === null || !Number.isFinite(quantity) ? 1 : clean(quantity + 1);
}

/** **−** is disabled at 1 or less, so stepping never takes the quantity to 0 or below. */
export function canStepDown(quantity: number | null): boolean {
  return quantity !== null && Number.isFinite(quantity) && quantity > 1;
}

/** One less, or the quantity unchanged when it can't step down. */
export function stepDown(quantity: number | null): number | null {
  return quantity !== null && canStepDown(quantity) ? clean(quantity - 1) : quantity;
}

export function purchaseErrors(draft: PurchaseDraft): PurchaseErrors {
  const errors: PurchaseErrors = {};
  if (draft.ingredientId === null) errors.ingredient = 'ingredientRequired';
  const { quantity } = draft;
  if (quantity === null || !Number.isFinite(quantity)) errors.quantity = 'quantityRequired';
  else if (quantity <= 0) errors.quantity = 'quantityPositive';
  return errors;
}

/**
 * Whether the Got it sheet offers **Not getting it** for a line: some of its
 * list is still to get (DESIGN §7.4, Not getting it).
 */
export const canMarkNotGetting = (
  line: Pick<ShoppingListLine, 'listQuantity' | 'recordedQuantity'>
) => line.listQuantity - line.recordedQuantity > EPSILON;

export const hasErrors = (errors: PurchaseErrors) => Object.keys(errors).length > 0;

/** What a save sends, less the version: a purchase on `tripId`, with no `at` or note. Only for a draft without errors. */
export function purchaseFields(draft: PurchaseDraft, tripId: string): PurchaseFields {
  return {
    kind: 'purchase',
    tripId,
    ingredientId: draft.ingredientId ?? '',
    quantity: draft.quantity ?? 0
  };
}

/** A quantity the sheet offers when later trips want the ingredient. */
export interface QuantityPick {
  /** The running total, in the display format. */
  readonly quantity: number;
  /** The later trip this total also covers; `null` for this trip only. */
  readonly need: LaterNeed | null;
}

/**
 * This trip's remaining quantity (when there's a line with some left), then
 * running totals adding each later trip's in order. Empty without later needs.
 */
export function quantityPicks(
  later: readonly LaterNeed[],
  line?: Pick<ShoppingListLine, 'listQuantity' | 'recordedQuantity'>
): QuantityPick[] {
  if (later.length === 0) return [];
  const picks: QuantityPick[] = [];
  const left = line ? line.listQuantity - line.recordedQuantity : 0;
  let total = left > EPSILON ? left : 0;
  if (total > 0) picks.push({ quantity: display(total), need: null });
  for (const need of later) {
    total += need.quantity;
    picks.push({ quantity: display(total), need });
  }
  return picks;
}

/** The index of the pick `quantity` matches, or -1 for another amount. */
export function matchingPick(picks: readonly QuantityPick[], quantity: number | null): number {
  if (quantity === null || !Number.isFinite(quantity)) return -1;
  return picks.findIndex((pick) => Math.abs(pick.quantity - quantity) <= EPSILON);
}

/** A draft purchase as the engine reads it: on `tripId`, of `quantity`. */
export type DraftPurchase = Pick<
  Schemas['Purchase'],
  'id' | 'tripId' | 'ingredientId' | 'quantity'
>;

/**
 * The plan with `purchase` added to the facts' stock changes, or the facts as
 * they are for `null`: what the Got it sheet shows for a draft.
 */
export function planWithPurchase(
  facts: HolidayFacts,
  catalogue: Catalogue,
  now: LocalDateTime,
  purchase: DraftPurchase | null
): Plan {
  const stockChanges = purchase
    ? [
        ...facts.stockChanges,
        { ...purchase, kind: 'purchase' as const, version: 0, updatedAt: '', updatedBy: '' }
      ]
    : facts.stockChanges;
  return runEngine({ ...facts, stockChanges }, catalogue, now);
}

/**
 * What of the trip's stock of the ingredient mealtimes would eat past its keep
 * time with `purchase` bought, or undefined when none would be. The trip is
 * taken as done for this run, so its batch is only what's recorded plus
 * `purchase`: a planned trip would otherwise assume its whole list was bought
 * (DESIGN §7.4, Got it sheet, Keep times).
 */
export function staleIfBought(
  facts: HolidayFacts,
  catalogue: Catalogue,
  now: LocalDateTime,
  purchase: DraftPurchase
): TripStale | undefined {
  const trips = facts.trips.map((trip) =>
    trip.id === purchase.tripId ? { ...trip, status: 'done' as const } : trip
  );
  const result = planWithPurchase({ ...facts, trips }, catalogue, now, purchase);
  return tripBatchStale(result.batches.get(purchase.ingredientId), purchase.tripId);
}
