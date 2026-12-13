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

/** An add with its own id, for several of one ingredient. */
const addOn = (item: Ingredient, quantity: number, at: string, n = 1): Schemas['StockChange'] => ({
  ...add(item, quantity, at),
  id: `add-${item.id}-${String(n)}`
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

describe('cookingView freshness', () => {
  // Dinner is on the 27th. Stock added on D with keepsDays N is off from D + N + 1.
  const keeping = (keepsDays: number) => ingredient('Fresh pasta', 'g', { keepsDays });
  const dinnerOnly = {
    id: 'mt-dinner',
    at: dinnerAt,
    attendeeIds: ids(1, 2, 3, 4, 5, 6, 7),
    cookIds: [],
    helpYourself: false
  };
  // Serves 7 with 100 of `item`: dinner (7 eating) takes 100.
  const plainOf = (item: Ingredient) =>
    recipeOf('Plain', { servings: 7, lines: [{ ingredientId: item.id, quantity: 100 }] });
  const lineOf = (
    item: Ingredient,
    stock: Schemas['StockChange'][],
    mealtimes?: Meal['mealtimes']
  ) => {
    const recipe = plainOf(item);
    return cook('mt-dinner', {
      meal: dinner({ recipeId: recipe.id, mealtimes: mealtimes ?? [dinnerOnly] }),
      recipe,
      ingredients: [item],
      stock
    })?.lines[0];
  };
  const freshnessOf = (item: Ingredient, stock: Schemas['StockChange'][]) =>
    lineOf(item, stock)?.freshness;

  it.each([
    [0, '2026-12-24T09:00', { text: 'May have gone off 2 days ago', stale: true }],
    [0, '2026-12-26T09:00', { text: 'May have gone off today', stale: true }],
    [1, '2026-12-26T09:00', { text: 'May go off tomorrow', stale: false }],
    [3, '2026-12-26T09:00', { text: 'May go off in 3 days', stale: false }]
  ])('keeping %i days from %s, says %j', (keepsDays, at, expected) => {
    const item = keeping(keepsDays);

    expect(freshnessOf(item, [addOn(item, 1000, at)])).toEqual(expected);
  });

  it('says nothing with over 3 days left, or no keep time', () => {
    const item = keeping(4);
    expect(freshnessOf(item, [addOn(item, 1000, '2026-12-26T09:00')])).toBeUndefined();

    const keeps = ingredient('Dried pasta', 'g');
    expect(freshnessOf(keeps, [addOn(keeps, 1000, '2026-12-20T09:00')])).toBeUndefined();
  });

  it('says nothing for a line with no stock to take from', () => {
    const item = keeping(0);

    expect(freshnessOf(item, [])).toBeUndefined();
  });

  it('uses the oldest batch a line takes from', () => {
    const item = keeping(1);

    // Dinner takes 100: the 24th's 50 (off from the 26th), then 50 of the 26th's.
    const view = freshnessOf(item, [
      addOn(item, 50, '2026-12-24T09:00', 1),
      addOn(item, 1000, '2026-12-26T09:00', 2)
    ]);

    expect(view).toEqual({ text: 'May have gone off 1 day ago', stale: true });
  });

  it("skips batches used up before the mealtime, and other mealtimes' batches", () => {
    const item = keeping(1);
    // Lunch, with 2 eating, takes 200/7 g: all of the 24th's 10 g, and some of the 26th's.
    const line = lineOf(
      item,
      [addOn(item, 10, '2026-12-24T09:00', 1), addOn(item, 1000, '2026-12-26T09:00', 2)],
      [
        { id: 'mt-lunch', at: lunchAt, attendeeIds: ids(1, 2), cookIds: [], helpYourself: false },
        { id: 'mt-dinner', at: dinnerAt, attendeeIds: ids(1), cookIds: [], helpYourself: false }
      ]
    );

    expect(line?.freshness).toEqual({ text: 'May go off tomorrow', stale: false });
  });

  it('gives a short, stale line both', () => {
    const item = keeping(0);

    const line = lineOf(item, [addOn(item, 40, '2026-12-24T09:00')]);

    expect(line?.short).toBe(60);
    expect(line?.freshness).toEqual({ text: 'May have gone off 2 days ago', stale: true });
  });
});

describe('cookingView use soon', () => {
  const coleslaw = ingredient('Coleslaw', 'tub', { keepsDays: 3 });
  const apples = ingredient('Apples', 'kg', { keepsDays: 2 });
  const milk = ingredient('Milk', 'l', { keepsDays: 0 });
  const bread = ingredient('Bread', 'loaf', { keepsDays: 9 });
  const butter = ingredient('Butter', 'g', { keepsDays: 0 });
  const rice = ingredient('Rice', 'g');
  const stalePasta = ingredient('Pasta', 'g', { keepsDays: 0 });
  const staleBolognese = recipeOf('Bolognese', {
    servings: 4,
    lines: [
      { ingredientId: stalePasta.id, quantity: 400 },
      { ingredientId: sauce.id, quantity: 2 }
    ]
  });

  const useSoon = () =>
    cook('mt-dinner', {
      ingredients: [stalePasta, sauce, cheese, coleslaw, apples, milk, bread, butter, rice],
      recipe: staleBolognese,
      meal: dinner({ recipeId: staleBolognese.id }),
      stock: [
        // The recipe's own: left out, stale or not.
        addOn(stalePasta, 5000, '2026-12-24T09:00'),
        // Off from the 28th (tomorrow); the 27th's 2 are off from the 31st.
        addOn(coleslaw, 1, '2026-12-24T09:00', 1),
        addOn(coleslaw, 2, '2026-12-27T09:00', 2),
        // Off from the 28th.
        addOn(apples, 1.5, '2026-12-25T09:00'),
        // Off from the 27th (today).
        addOn(milk, 2, '2026-12-26T09:00'),
        // Over 3 days left.
        addOn(bread, 1, '2026-12-26T09:00'),
        // Added after dinner: nothing in stock then.
        addOn(butter, 250, '2026-12-27T19:00'),
        // No keep time.
        addOn(rice, 1000, '2026-12-20T09:00')
      ]
    });

  it('lists other ingredients in stock at the mealtime that may go off soon, soonest first', () => {
    const view = useSoon();

    expect(view?.useSoon.map((item) => [item.ingredient.name, item.quantity, item.text])).toEqual([
      ['Milk', 2, 'May have gone off today'],
      ['Apples', 1.5, 'May go off tomorrow'],
      ['Coleslaw', 1, 'May go off tomorrow']
    ]);
  });

  it("leaves out the recipe's own ingredients", () => {
    const view = useSoon();

    expect(view?.lines.find((line) => line.ingredient.id === stalePasta.id)?.freshness).toEqual({
      text: 'May have gone off 2 days ago',
      stale: true
    });
    expect(view?.useSoon.map((item) => item.ingredient.id)).not.toContain(stalePasta.id);
  });

  it('leaves out stock used up before the mealtime', () => {
    const view = cook('mt-dinner', {
      ingredients: [pasta, sauce, cheese, milk],
      stock: [
        addOn(milk, 2, '2026-12-26T09:00', 1),
        {
          id: 'remove-milk',
          kind: 'remove',
          ingredientId: milk.id,
          quantity: 2,
          at: '2026-12-27T10:00',
          version: 1,
          ...meta
        }
      ]
    });

    expect(view?.useSoon).toEqual([]);
  });

  it('is empty with no stock', () => {
    expect(cook('mt-dinner')?.useSoon).toEqual([]);
  });
});
