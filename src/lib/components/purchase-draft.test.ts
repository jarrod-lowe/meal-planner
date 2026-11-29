import { describe, expect, it } from 'vitest';
import type { Schemas } from '#lib/api/client.js';
import { meta } from '#lib/test/catalogue.js';
import {
  canStepDown,
  draftFromPurchase,
  hasErrors,
  newPurchaseDraft,
  purchaseErrors,
  purchaseFields,
  stepDown,
  stepUp
} from './purchase-draft.js';

const tripId = '0190a0b0-0000-7000-8000-0000000000b1';
const beansId = '0190a0b0-0000-7000-8000-0000000000a9';

describe('newPurchaseDraft', () => {
  it('prefills what’s still to get on the line', () => {
    expect(newPurchaseDraft(beansId, { listQuantity: 4, recordedQuantity: 1 })).toEqual({
      ingredientId: beansId,
      quantity: 3
    });
  });

  it('prefills in the display format', () => {
    expect(newPurchaseDraft(beansId, { listQuantity: 1, recordedQuantity: 1 / 3 }).quantity).toBe(
      0.67
    );
  });

  it('prefills 1 for something else, with no line', () => {
    expect(newPurchaseDraft(null)).toEqual({ ingredientId: null, quantity: 1 });
  });

  it('prefills 1 for a line already got in full', () => {
    expect(newPurchaseDraft(beansId, { listQuantity: 4, recordedQuantity: 4 }).quantity).toBe(1);
    expect(newPurchaseDraft(beansId, { listQuantity: 0, recordedQuantity: 2 }).quantity).toBe(1);
  });
});

describe('draftFromPurchase', () => {
  it('copies the stored purchase', () => {
    const purchase: Schemas['Purchase'] = {
      id: '0190a0b0-0000-7000-8000-0000000000f1',
      kind: 'purchase',
      tripId,
      ingredientId: beansId,
      quantity: 2.5,
      version: 3,
      ...meta
    };

    expect(draftFromPurchase(purchase)).toEqual({ ingredientId: beansId, quantity: 2.5 });
  });
});

describe('stepping', () => {
  it('steps up by 1, from empty to 1', () => {
    expect(stepUp(3)).toBe(4);
    expect(stepUp(0.33)).toBe(1.33);
    expect(stepUp(0.1)).toBe(1.1);
    expect(stepUp(null)).toBe(1);
  });

  it('steps down by 1', () => {
    expect(stepDown(4)).toBe(3);
    expect(stepDown(1.5)).toBe(0.5);
    expect(stepDown(1.1)).toBe(0.1);
  });

  it('can’t step down at 1 or less, so the quantity stays over 0', () => {
    expect(canStepDown(1.01)).toBe(true);
    expect(canStepDown(1)).toBe(false);
    expect(canStepDown(0.5)).toBe(false);
    expect(canStepDown(null)).toBe(false);
    expect(stepDown(1)).toBe(1);
    expect(stepDown(null)).toBeNull();
  });
});

describe('purchaseErrors', () => {
  it('rejects an empty quantity', () => {
    expect(purchaseErrors({ ingredientId: beansId, quantity: null })).toEqual({
      quantity: 'quantityRequired'
    });
    expect(purchaseErrors({ ingredientId: beansId, quantity: Number.NaN })).toEqual({
      quantity: 'quantityRequired'
    });
  });

  it('rejects a zero or negative quantity', () => {
    expect(purchaseErrors({ ingredientId: beansId, quantity: 0 })).toEqual({
      quantity: 'quantityPositive'
    });
    expect(purchaseErrors({ ingredientId: beansId, quantity: -1 })).toEqual({
      quantity: 'quantityPositive'
    });
  });

  it('needs an ingredient', () => {
    expect(purchaseErrors({ ingredientId: null, quantity: 1 })).toEqual({
      ingredient: 'ingredientRequired'
    });
  });

  it('passes a positive quantity of an ingredient', () => {
    const errors = purchaseErrors({ ingredientId: beansId, quantity: 0.25 });

    expect(errors).toEqual({});
    expect(hasErrors(errors)).toBe(false);
  });
});

describe('purchaseFields', () => {
  it('is a purchase on the trip, with no time or note', () => {
    expect(purchaseFields({ ingredientId: beansId, quantity: 3 }, tripId)).toEqual({
      kind: 'purchase',
      tripId,
      ingredientId: beansId,
      quantity: 3
    });
  });
});
