import { describe, expect, it } from 'vitest';
import type { Schemas } from '#lib/api/client.js';
import { engineFacts } from '#lib/engine/inputs.js';
import { ingredient, meta, recipe } from '#lib/test/catalogue.js';
import { facts } from '#lib/test/holiday.js';
import {
  canMarkNotGetting,
  canStepDown,
  draftFromPurchase,
  hasErrors,
  matchingPick,
  newPurchaseDraft,
  purchaseErrors,
  purchaseFields,
  quantityPicks,
  staleIfBought,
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

describe('quantity picks', () => {
  const laterTrip = (id: string, at: string): Schemas['ShoppingTrip'] => ({
    id,
    name: `Trip ${id}`,
    at,
    sections: ['dairy'],
    status: 'planned',
    version: 1,
    ...meta
  });
  const tue = laterTrip('0190a0b0-0000-7000-8000-0000000000b2', '2027-01-05T10:00');
  const far = laterTrip('0190a0b0-0000-7000-8000-0000000000b3', '2027-01-11T10:00');
  const later = [
    { trip: tue, quantity: 3 },
    { trip: far, quantity: 1 / 3 }
  ];

  it('starts with this trip’s remaining quantity, then adds each later trip in order', () => {
    expect(quantityPicks(later, { listQuantity: 4, recordedQuantity: 1 })).toEqual([
      { quantity: 3, need: null },
      { quantity: 6, need: later[0] },
      { quantity: 6.33, need: later[1] }
    ]);
  });

  it('has no this-trip pick without a line, or with nothing left on it', () => {
    expect(quantityPicks(later)).toEqual([
      { quantity: 3, need: later[0] },
      { quantity: 3.33, need: later[1] }
    ]);
    expect(quantityPicks(later, { listQuantity: 2, recordedQuantity: 2 })[0]).toEqual({
      quantity: 3,
      need: later[0]
    });
  });

  it('has no picks without later needs', () => {
    expect(quantityPicks([], { listQuantity: 4, recordedQuantity: 0 })).toEqual([]);
  });

  it('finds the pick a quantity matches, or -1 for another amount', () => {
    const picks = quantityPicks(later, { listQuantity: 4, recordedQuantity: 1 });
    expect(matchingPick(picks, 6)).toBe(1);
    expect(matchingPick(picks, 6.33)).toBe(2);
    expect(matchingPick(picks, 5)).toBe(-1);
    expect(matchingPick(picks, null)).toBe(-1);
  });

  it('prefills a new purchase with the first pick', () => {
    expect(newPurchaseDraft(beansId, undefined, later).quantity).toBe(3);
    expect(
      newPurchaseDraft(beansId, { listQuantity: 2, recordedQuantity: 0 }, later).quantity
    ).toBe(2);
  });
});

describe('staleIfBought', () => {
  const freshMilk = ingredient('Fresh milk', 'l', { shopSection: 'dairy', keepsDays: 4 });
  const cereal = recipe('Cereal', {
    servings: 1,
    lines: [{ ingredientId: freshMilk.id, quantity: 1 }]
  });
  const ann = {
    id: '0190a0b0-0000-7000-8000-0000000000a1',
    name: 'Ann',
    awayDates: [],
    dietaryNeeds: [],
    note: '',
    version: 1,
    ...meta
  };
  /** Sun 27 Dec to Sat 2 Jan, 1 l each. */
  const breakfasts: Schemas['Meal'] = {
    id: '0190a0b0-0000-7000-8000-0000000000c1',
    name: '',
    slot: 'breakfast',
    recipeId: cereal.id,
    mealtimes: [27, 28, 29, 30, 31, 32, 33].map((day, index) => ({
      id: `0190a0b0-0000-7000-8000-0000000000d${String(index)}`,
      at: day <= 31 ? `2026-12-${String(day)}T08:00` : `2027-01-0${String(day - 31)}T08:00`,
      attendeeIds: [ann.id],
      cookIds: [],
      helpYourself: false
    })),
    version: 1,
    ...meta
  };
  const trip = (id: string, at: string): Schemas['ShoppingTrip'] => ({
    id,
    name: 'Shop',
    at,
    sections: ['dairy'],
    status: 'planned',
    version: 1,
    ...meta
  });
  /** Sat 26 Dec: milk bought then is good through Wed 30. */
  const big = trip(tripId, '2026-12-26T10:00');
  const corner = trip('0190a0b0-0000-7000-8000-0000000000b2', '2026-12-30T10:00');
  const holiday = engineFacts(
    facts({ attendees: [ann], meals: [breakfasts], trips: [big, corner] })
  );
  const catalogue = { recipes: [cereal], ingredients: [freshMilk] };
  const bought = (quantity: number) =>
    staleIfBought(holiday, catalogue, '2026-12-20T12:00', {
      id: '0190a0b0-0000-7000-8000-0000000000f9',
      tripId,
      ingredientId: freshMilk.id,
      quantity
    });

  it('is undefined for an amount used within the keep time', () => {
    expect(bought(4)).toBeUndefined();
  });

  it('gives what would be eaten past the keep time, with its dates', () => {
    expect(bought(7)).toEqual({
      quantity: 3,
      dates: ['2026-12-31', '2027-01-01', '2027-01-02']
    });
    expect(bought(5)).toEqual({ quantity: 1, dates: ['2026-12-31'] });
  });
});

describe('staleIfBought, against what is entered rather than the list', () => {
  const freshMilk = ingredient('Fresh milk', 'l', { shopSection: 'dairy', keepsDays: 4 });
  const cereal = recipe('Cereal', {
    servings: 1,
    lines: [{ ingredientId: freshMilk.id, quantity: 1 }]
  });
  const ann = {
    id: '0190a0b0-0000-7000-8000-0000000000a1',
    name: 'Ann',
    awayDates: [],
    dietaryNeeds: [],
    note: '',
    version: 1,
    ...meta
  };
  /** Sat 2 to Fri 8 Jan, 1 l each. */
  const breakfasts: Schemas['Meal'] = {
    id: '0190a0b0-0000-7000-8000-0000000000c1',
    name: '',
    slot: 'breakfast',
    recipeId: cereal.id,
    mealtimes: [2, 3, 4, 5, 6, 7, 8].map((day, index) => ({
      id: `0190a0b0-0000-7000-8000-0000000000d${String(index)}`,
      at: `2027-01-0${String(day)}T08:00`,
      attendeeIds: [ann.id],
      cookIds: [],
      helpYourself: false
    })),
    version: 1,
    ...meta
  };
  /** Fri 1 Jan, the only trip: its list is all 7 l; milk bought then is good through Tue 5. */
  const trip: Schemas['ShoppingTrip'] = {
    id: tripId,
    name: 'Shop',
    at: '2027-01-01T10:00',
    sections: ['dairy'],
    status: 'planned',
    version: 1,
    ...meta
  };
  const recorded = (quantity: number): Schemas['Purchase'] => ({
    id: '0190a0b0-0000-7000-8000-0000000000e1',
    kind: 'purchase',
    tripId,
    ingredientId: freshMilk.id,
    quantity,
    version: 1,
    ...meta
  });
  const catalogue = { recipes: [cereal], ingredients: [freshMilk] };
  const bought = (quantity: number, stockChanges: Schemas['StockChange'][] = []) =>
    staleIfBought(
      engineFacts(
        facts({
          holiday: { ...facts().holiday, startDate: '2027-01-01', endDate: '2027-01-08' },
          attendees: [ann],
          meals: [breakfasts],
          trips: [trip],
          stockChanges
        })
      ),
      catalogue,
      '2026-12-20T12:00',
      { id: '0190a0b0-0000-7000-8000-0000000000f9', tripId, ingredientId: freshMilk.id, quantity }
    );

  it('says nothing for less than the list that would be eaten fresh', () => {
    expect(bought(1)).toBeUndefined();
    expect(bought(4)).toBeUndefined();
  });

  it('gives the uses on or after the off-from date for the whole list', () => {
    expect(bought(7)).toEqual({
      quantity: 3,
      dates: ['2027-01-06', '2027-01-07', '2027-01-08']
    });
  });

  it('counts what is already recorded on the trip with the draft', () => {
    expect(bought(1, [recorded(2)])).toBeUndefined();
    expect(bought(3, [recorded(2)])).toEqual({ quantity: 1, dates: ['2027-01-06'] });
    expect(bought(5, [recorded(2)])).toEqual({
      quantity: 3,
      dates: ['2027-01-06', '2027-01-07', '2027-01-08']
    });
  });
});

describe('canMarkNotGetting', () => {
  it('is true for a line with some of its list still to get', () => {
    expect(canMarkNotGetting({ listQuantity: 2, recordedQuantity: 0 })).toBe(true);
    expect(canMarkNotGetting({ listQuantity: 2, recordedQuantity: 1 })).toBe(true);
  });

  it('is false for a line got in full, or with nothing on the list', () => {
    expect(canMarkNotGetting({ listQuantity: 2, recordedQuantity: 2 })).toBe(false);
    expect(canMarkNotGetting({ listQuantity: 2, recordedQuantity: 2 - 1e-12 })).toBe(false);
    expect(canMarkNotGetting({ listQuantity: 0, recordedQuantity: 1 })).toBe(false);
  });
});
