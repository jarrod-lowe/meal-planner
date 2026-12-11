import { describe, expect, it } from 'vitest';
import type { Schemas } from '#lib/api/client.js';
import { plan as planOf } from '#lib/engine/index.js';
import { ingredient, recipe as recipeOf } from '#lib/test/catalogue.js';
import { facts, meta } from '#lib/test/holiday.js';
import { cookingView } from './cooking.js';

type Attendee = Schemas['Attendee'];
type Meal = Schemas['Meal'];
type Recipe = Schemas['Recipe'];
type Ingredient = Schemas['Ingredient'];

const now = '2026-12-26T00:00';

const person = (n: number): Attendee => ({
  id: `0190a0b0-0000-7000-8000-1000000000${String(n).padStart(2, '0')}`,
  name: `Person ${n}`,
  awayDates: [],
  dietaryNeeds: [],
  note: '',
  version: 1,
  ...meta
});
const people = [1, 2, 3, 4, 5, 6, 7].map(person);
const ids = (...ns: number[]) => ns.map((n) => person(n).id);

const pasta = ingredient('Pasta', 'g');
const sauce = ingredient('Sauce', 'jar');
const cheese = ingredient('Cheese', 'g');
const gone = ingredient('Gone', 'g');

const bolognese = recipeOf('Bolognese', {
  servings: 4,
  lines: [
    { ingredientId: sauce.id, quantity: 2 },
    { ingredientId: gone.id, quantity: 9 },
    { ingredientId: pasta.id, quantity: 400 },
    { ingredientId: cheese.id, quantity: 100 }
  ]
});

const lunchAt = '2026-12-27T12:00';
const dinnerAt = '2026-12-27T18:00';

function dinner(overrides: Partial<Meal> = {}): Meal {
  return {
    id: '0190a0b0-0000-7000-8000-200000000001',
    name: '',
    slot: 'dinner',
    recipeId: bolognese.id,
    mealtimes: [
      // A duplicate id and a deleted attendee don't count.
      {
        id: 'mt-dinner',
        at: dinnerAt,
        attendeeIds: [...ids(1, 2, 3, 4, 5, 6, 7, 1), 'gone'],
        cookIds: [],
        helpYourself: false
      },
      { id: 'mt-lunch', at: lunchAt, attendeeIds: ids(1, 2), cookIds: [], helpYourself: false },
      {
        id: 'mt-nobody',
        at: '2026-12-28T18:00',
        attendeeIds: ['gone'],
        cookIds: [],
        helpYourself: false
      }
    ],
    version: 1,
    ...meta,
    ...overrides
  };
}

/** The cooking view of `mealtimeId`, from the engine's real plan. */
function cook(
  mealtimeId: string,
  {
    meal = dinner(),
    recipe = bolognese,
    ingredients = [pasta, sauce, cheese],
    stock = []
  }: {
    meal?: Meal;
    recipe?: Recipe | null;
    ingredients?: Ingredient[];
    stock?: Schemas['StockChange'][];
  } = {}
) {
  const holiday = facts({ attendees: people, meals: [meal], stockChanges: stock });
  const catalogue = { recipes: recipe ? [recipe] : [], ingredients };
  const plan = planOf(holiday, catalogue, now);
  return cookingView(plan, meal, mealtimeId, recipe ?? undefined, ingredients, people);
}

const add = (
  item: Ingredient,
  quantity: number,
  at = '2026-12-26T09:00'
): Schemas['StockChange'] => ({
  id: `add-${item.id}`,
  kind: 'add',
  ingredientId: item.id,
  quantity,
  at,
  version: 1,
  ...meta
});

describe('cookingView', () => {
  it("scales the recipe to the mealtime's attendees", () => {
    const view = cook('mt-dinner');

    expect(view?.servings).toBe(7);
    expect(view?.recipeServes).toBe(4);
    expect(view?.lines.map((line) => [line.ingredient.name, line.quantity])).toEqual([
      ['Sauce', 3.5],
      ['Pasta', 700],
      ['Cheese', 175]
    ]);
  });

  it("lists the mealtime's eaters once each, in attendee order, with their indexes", () => {
    const meal = dinner({
      mealtimes: [
        {
          id: 'mt-dinner',
          at: dinnerAt,
          attendeeIds: [...ids(5, 2, 7, 2), 'gone'],
          cookIds: [],
          helpYourself: false
        }
      ]
    });

    const view = cook('mt-dinner', { meal });

    expect(view?.eaters.map(({ attendee, index }) => [attendee.name, index])).toEqual([
      ['Person 2', 1],
      ['Person 5', 4],
      ['Person 7', 6]
    ]);
  });

  it('scales each mealtime on its own', () => {
    const view = cook('mt-lunch');

    expect(view?.servings).toBe(2);
    expect(view?.lines.map((line) => line.quantity)).toEqual([1, 200, 50]);
  });

  it("keeps the recipe's line order, with a repeated ingredient once, summed", () => {
    const repeated = recipeOf('Repeated', {
      servings: 2,
      lines: [
        { ingredientId: cheese.id, quantity: 10 },
        { ingredientId: pasta.id, quantity: 100 },
        { ingredientId: cheese.id, quantity: 30 }
      ]
    });

    const view = cook('mt-lunch', {
      meal: dinner({ recipeId: repeated.id }),
      recipe: repeated
    });

    expect(view?.lines.map((line) => [line.ingredient.name, line.quantity])).toEqual([
      ['Cheese', 40],
      ['Pasta', 100]
    ]);
  });

  it('skips lines whose ingredient is missing from the catalogue', () => {
    const view = cook('mt-dinner');

    expect(view?.lines.map((line) => line.ingredient.id)).not.toContain(gone.id);
    expect(view?.lines).toHaveLength(3);
  });

  it("attaches the mealtime's shortfalls, and not other mealtimes'", () => {
    // Enough for lunch (first), then dinner runs short of sauce and pasta.
    const view = cook('mt-dinner', {
      stock: [add(sauce, 3), add(pasta, 900), add(cheese, 1000)]
    });

    // Lunch uses 1 sauce and 200 pasta, leaving 2 and 700.
    expect(view?.lines.map((line) => [line.ingredient.name, line.short])).toEqual([
      ['Sauce', 1.5],
      ['Pasta', undefined],
      ['Cheese', undefined]
    ]);
    expect(view?.lines[1]).not.toHaveProperty('short');
  });

  it('has no shortfalls when the mealtime has enough, even if a later one is short', () => {
    const view = cook('mt-lunch', { stock: [add(sauce, 1), add(pasta, 200), add(cheese, 50)] });

    expect(view?.lines.every((line) => line.short === undefined)).toBe(true);
    // Dinner, later, is short of everything.
    const dinnerView = cook('mt-dinner', {
      stock: [add(sauce, 1), add(pasta, 200), add(cheese, 50)]
    });
    expect(dinnerView?.lines.map((line) => line.short)).toEqual([3.5, 700, 175]);
  });

  it('is undefined for an unknown mealtime', () => {
    expect(cook('mt-unknown')).toBeUndefined();
  });

  it('is undefined for a meal without a recipe', () => {
    expect(cook('mt-dinner', { meal: dinner({ recipeId: null }) })).toBeUndefined();
  });

  it("is undefined when the meal's recipe isn't found", () => {
    expect(cook('mt-dinner', { recipe: null })).toBeUndefined();
    const other = recipeOf('Other', { lines: [] });
    expect(cook('mt-dinner', { recipe: other })).toBeUndefined();
  });

  it('is undefined for a mealtime with no attendees', () => {
    expect(cook('mt-nobody')).toBeUndefined();
  });
});

describe('cookingView cooks', () => {
  const viewWith = (fields: Partial<Schemas['Mealtime']>) =>
    cook('mt-dinner', {
      meal: dinner({
        mealtimes: [
          {
            id: 'mt-dinner',
            at: dinnerAt,
            attendeeIds: ids(1, 2),
            cookIds: [],
            helpYourself: false,
            ...fields
          }
        ]
      })
    });

  it("lists the mealtime's cooks once each, in attendee order, skipping deleted ones", () => {
    const view = viewWith({ cookIds: [...ids(5, 2, 5), 'gone'] });

    expect(view?.cooks.map(({ attendee, index }) => [attendee.name, index])).toEqual([
      ['Person 2', 1],
      ['Person 5', 4]
    ]);
    expect(view?.helpYourself).toBe(false);
  });

  it('shows a cook who isn’t eating, without adding them to the eaters or servings', () => {
    const view = viewWith({ cookIds: ids(3) });

    expect(view?.cooks.map(({ attendee }) => attendee.name)).toEqual(['Person 3']);
    expect(view?.eaters.map(({ attendee }) => attendee.name)).toEqual(['Person 1', 'Person 2']);
    expect(view?.servings).toBe(2);
  });

  it('has no cooks when there are none, or only deleted ones', () => {
    expect(viewWith({})?.cooks).toEqual([]);
    expect(viewWith({ cookIds: ['gone'] })?.cooks).toEqual([]);
  });

  it("gives the mealtime's help yourself", () => {
    expect(viewWith({ helpYourself: true })?.helpYourself).toBe(true);
  });
});
