import { describe, expect, it } from 'vitest';
import type { Schemas } from '#lib/api/client.js';
import { ingredient, meta, recipe } from '#lib/test/catalogue.js';
import { facts } from '#lib/test/holiday.js';
import { finishSummary } from './finish-summary.js';

const beans = ingredient('Beans', 'can');
const milk = ingredient('Milk', 'l', { shopSection: 'dairy' });
const flour = ingredient('Flour', 'kg', { shopSection: 'bakery' });
const salt = ingredient('Salt', 'g', { shopSection: 'other' });
const breakfast = recipe('Pancakes', {
  servings: 1,
  lines: [
    { ingredientId: beans.id, quantity: 2 },
    { ingredientId: milk.id, quantity: 0.5 },
    { ingredientId: flour.id, quantity: 1 / 3 }
  ]
});
const salty = recipe('Salty', { servings: 1, lines: [{ ingredientId: salt.id, quantity: 5 }] });
const catalogue = { recipes: [breakfast, salty], ingredients: [beans, milk, flour, salt] };

const ann = {
  id: '0190a0b0-0000-7000-8000-0000000000a1',
  name: 'Ann',
  awayDates: [],
  dietaryNeeds: [],
  note: '',
  version: 1,
  ...meta
};
const mealtime = (id: string, at: string): Schemas['Mealtime'] => ({
  id,
  at,
  attendeeIds: [ann.id],
  cookIds: [],
  helpYourself: false
});
const meal = (overrides: Partial<Schemas['Meal']> = {}): Schemas['Meal'] => ({
  id: '0190a0b0-0000-7000-8000-0000000000c1',
  name: 'Brekkie',
  slot: 'breakfast',
  recipeId: breakfast.id,
  mealtimes: [
    mealtime('0190a0b0-0000-7000-8000-0000000000d1', '2027-01-01T18:00'),
    mealtime('0190a0b0-0000-7000-8000-0000000000d2', '2027-01-02T08:00')
  ],
  version: 1,
  ...meta,
  ...overrides
});
const tripId = '0190a0b0-0000-7000-8000-0000000000f1';
const trip: Schemas['ShoppingTrip'] = {
  id: tripId,
  name: 'Big shop',
  at: '2027-01-01T10:00',
  sections: ['produce', 'bakery', 'meat-fish', 'dairy', 'frozen', 'pantry', 'drinks', 'household'],
  status: 'planned',
  version: 1,
  ...meta
};
let nextPurchase = 0;
const purchase = (ingredientId: string, quantity: number): Schemas['Purchase'] => ({
  id: `0190a0b0-0000-7000-8000-${String(0xe00 + ++nextPurchase).padStart(12, '0')}`,
  kind: 'purchase',
  tripId,
  ingredientId,
  quantity,
  version: 1,
  ...meta
});

function summary(
  options: {
    meals?: Schemas['Meal'][];
    stockChanges?: Schemas['StockChange'][];
    now?: string;
  } = {}
) {
  return finishSummary(
    facts({
      attendees: [ann],
      meals: options.meals ?? [meal()],
      trips: [trip],
      stockChanges: options.stockChanges ?? []
    }),
    catalogue,
    options.now ?? '2026-12-27T12:00',
    tripId
  );
}

describe('finishSummary', () => {
  it('has nothing short when every line is bought in full, so the trip finishes at once', () => {
    const result = summary({
      stockChanges: [purchase(beans.id, 4), purchase(milk.id, 1), purchase(flour.id, 1)]
    });

    expect(result.lines).toEqual([]);
    expect(result.shortfalls).toEqual([]);
  });

  it('says "3 items not bought; this creates 2 shortfalls", listing each short line in list order', () => {
    const result = summary({ stockChanges: [purchase(beans.id, 1)] });

    expect(result.text).toBe('3 items not bought; this creates 2 shortfalls');
    expect(result.lines.map((line) => line.text)).toEqual([
      'Flour: 0.67 kg not bought',
      'Milk: 1 l not bought',
      'Beans: 3 can not bought'
    ]);
    expect(result.shortfalls.map((card) => card.text)).toEqual([
      'Brekkie · Fri 1 Jan 18:00',
      'Brekkie · Sat 2 Jan 08:00'
    ]);
  });

  it('says "1 item" for a single short line', () => {
    const result = summary({ stockChanges: [purchase(beans.id, 4), purchase(milk.id, 1)] });

    expect(result.text).toBe('1 item not bought; this creates 2 shortfalls');
    expect(result.lines.map((line) => line.text)).toEqual(['Flour: 0.67 kg not bought']);
  });

  it('says "1 shortfall" for one new card', () => {
    const result = summary({
      meals: [
        meal({ mealtimes: [mealtime('0190a0b0-0000-7000-8000-0000000000d1', '2027-01-01T18:00')] })
      ]
    });

    expect(result.text).toBe('3 items not bought; this creates 1 shortfall');
  });

  it('counts no shortfall for a short line whose mealtime has already passed', () => {
    const result = summary({
      stockChanges: [purchase(beans.id, 4), purchase(milk.id, 1)],
      meals: [
        meal({ mealtimes: [mealtime('0190a0b0-0000-7000-8000-0000000000d1', '2027-01-01T18:00')] })
      ],
      now: '2027-01-01T20:00'
    });

    expect(result.text).toBe('1 item not bought; this creates no shortfalls');
    expect(result.shortfalls).toEqual([]);
  });

  it('counts shortfalls per mealtime card, leaving out a mealtime that is already short', () => {
    const saltyLunch = meal({
      id: '0190a0b0-0000-7000-8000-0000000000c2',
      name: 'Salty lunch',
      slot: 'lunch',
      recipeId: salty.id,
      // Salt is in "other", which the trip doesn't cover: this mealtime is short already.
      mealtimes: [mealtime('0190a0b0-0000-7000-8000-0000000000d1', '2027-01-01T18:00')]
    });
    const result = summary({
      meals: [
        meal({ mealtimes: [mealtime('0190a0b0-0000-7000-8000-0000000000d3', '2027-01-02T08:00')] }),
        saltyLunch
      ]
    });

    // Three short lines make three shortfalls at Brekkie, but one card.
    expect(result.shortfalls.map((card) => card.card.shortfalls.length)).toEqual([3]);
    expect(result.text).toBe('3 items not bought; this creates 1 shortfall');
  });

  it('names a nameless meal’s shortfall by its recipe, then the day and time', () => {
    const result = summary({ meals: [meal({ name: '' })], stockChanges: [purchase(beans.id, 1)] });

    expect(result.shortfalls.map((card) => card.text)).toEqual([
      'Pancakes · Fri 1 Jan 18:00',
      'Pancakes · Sat 2 Jan 08:00'
    ]);
  });
});
