// The Got it sheet's working copy (DESIGN §7.4, Shopping mode): the prefill,
// the − and + steps, the checks before saving, and what a save sends.
import type { Schemas } from '#lib/api/client.js';
import { EPSILON, type ShoppingListLine } from '#lib/engine/index.js';
import { formatQuantity } from '#lib/format/quantity.js';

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
 * else, with `ingredientId: null` to pick it first), a stored one, or a
 * recorded line's purchases.
 */
export type PurchaseRequest =
  | {
      readonly mode: 'new';
      readonly tripId: string;
      readonly ingredientId: string | null;
      readonly line?: Pick<ShoppingListLine, 'listQuantity' | 'recordedQuantity'>;
    }
  | { readonly mode: 'edit'; readonly purchaseId: string }
  | {
      readonly mode: 'line';
      readonly tripId: string;
      readonly ingredientId: string;
      readonly line: Pick<ShoppingListLine, 'listQuantity' | 'recordedQuantity'>;
    };

/** Rounds to the display format (at most 2 decimal places). */
const display = (quantity: number) => Number(formatQuantity(quantity));

/**
 * A new purchase, prefilled with what's still to get on the line
 * (`listQuantity − recordedQuantity`, in the display format), or 1 for
 * something else or a line already got in full.
 */
export function newPurchaseDraft(
  ingredientId: string | null,
  line?: Pick<ShoppingListLine, 'listQuantity' | 'recordedQuantity'>
): PurchaseDraft {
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
