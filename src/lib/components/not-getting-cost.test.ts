import { describe, expect, it } from 'vitest';
import type { Schemas } from '#lib/api/client.js';
import { ingredient, meta, recipe } from '#lib/test/catalogue.js';
import { facts } from '#lib/test/holiday.js';
import { notGettingCost } from './not-getting-cost.js';

const beans = ingredient('Beans', 'can');
const salt = ingredient('Salt', 'g', { shopSection: 'other' });
const breakfast = recipe('Pancakes', {
  servings: 1,
  lines: [{ ingredientId: beans.id, quantity: 2 }]
});
const rice = ingredient('Rice', 'kg', { shopSection: 'pantry' });
const salty = recipe('Salty', { servings: 1, lines: [{ ingredientId: salt.id, quantity: 5 }] });
const riceBeans = recipe('Rice and beans', {
  servings: 1,
  lines: [
    { ingredientId: rice.id, quantity: 0.5 },
    { ingredientId: beans.id, quantity: 2 }
  ]
});
const catalogue = { recipes: [breakfast, salty, riceBeans], ingredients: [beans, salt, rice] };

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
const friday = mealtime('0190a0b0-0000-7000-8000-0000000000d1', '2027-01-01T18:00');
const saturday = mealtime('0190a0b0-0000-7000-8000-0000000000d2', '2027-01-02T08:00');
const meal = (overrides: Partial<Schemas['Meal']> = {}): Schemas['Meal'] => ({
  id: '0190a0b0-0000-7000-8000-0000000000c1',
  name: 'Brekkie',
  slot: 'breakfast',
  recipeId: breakfast.id,
  mealtimes: [friday, saturday],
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
const purchase = (quantity: number): Schemas['Purchase'] => ({
  id: '0190a0b0-0000-7000-8000-000000000e01',
  kind: 'purchase',
  tripId,
  ingredientId: beans.id,
  quantity,
  version: 1,
  ...meta
});

function cost(
  options: { meals?: Schemas['Meal'][]; stockChanges?: Schemas['StockChange'][] } = {}
) {
  return notGettingCost(
    facts({
      attendees: [ann],
      meals: options.meals ?? [meal()],
      trips: [trip],
      stockChanges: options.stockChanges ?? []
    }),
    catalogue,
    '2026-12-27T12:00',
    tripId,
    beans.id
  );
}

describe('notGettingCost', () => {
  it('names each meal marking would leave short, by its label and day', () => {
    const result = cost();

    expect(result.shortfalls.map((card) => card.card.mealtimeId)).toEqual([friday.id, saturday.id]);
    expect(result.text).toBe(
      'Without it, 2 meals will be short: Brekkie on Fri 1 Jan, Brekkie on Sat 2 Jan.'
    );
  });

  it('says "Without it, Brekkie on Sat 2 Jan will be short." for one meal', () => {
    // 2 can got covers Friday; not getting the rest leaves Saturday short.
    const result = cost({ stockChanges: [purchase(2)] });

    expect(result.shortfalls.map((card) => card.text)).toEqual(['Brekkie on Sat 2 Jan']);
    expect(result.text).toBe('Without it, Brekkie on Sat 2 Jan will be short.');
  });

  it('says "Nothing will be short without it." when marking leaves nothing short', () => {
    const result = cost({ stockChanges: [purchase(4)] });

    expect(result.shortfalls).toEqual([]);
    expect(result.text).toBe('Nothing will be short without it.');
  });

  it('leaves out a mealtime that is already short', () => {
    const saltyLunch = meal({
      id: '0190a0b0-0000-7000-8000-0000000000c2',
      name: 'Salty lunch',
      slot: 'lunch',
      recipeId: salty.id,
      // Salt is in "other", which the trip doesn't cover: this mealtime is short already.
      mealtimes: [friday]
    });
    const result = cost({ meals: [meal({ mealtimes: [saturday] }), saltyLunch] });

    expect(result.text).toBe('Without it, Brekkie on Sat 2 Jan will be short.');
  });

  it('names a meal already short of a marked ingredient that marking leaves short of this one too', () => {
    const markRice: Schemas['NotGetting'] = {
      id: '0190a0b0-0000-7000-8000-000000000a01',
      kind: 'notGetting',
      tripId,
      ingredientId: rice.id,
      version: 1,
      ...meta
    };
    const result = cost({
      meals: [meal({ recipeId: riceBeans.id, mealtimes: [friday] })],
      stockChanges: [markRice]
    });

    expect(result.text).toBe('Without it, Brekkie on Fri 1 Jan will be short.');
  });

  it('names a nameless meal by its recipe', () => {
    expect(cost({ meals: [meal({ name: '', mealtimes: [friday] })] }).text).toBe(
      'Without it, Pancakes on Fri 1 Jan will be short.'
    );
  });
});
