import { describe, expect, it, vi } from 'vitest';
import { ApiError, type ApiClient } from '#lib/api/core.js';
import type { components } from '#lib/api/types.js';
import type { Replay } from './api.js';
import type { ToolResult } from './results.js';
import { whereUsed } from './usage.js';

type Schemas = components['schemas'];

const caller = { sub: 'user-1', token: 'the-token' };
const stamp = { version: 1, updatedAt: '2026-11-01T00:00:00Z', updatedBy: 'user-1' };

const flour = '0193a000-0000-7000-8000-000000000f01';
const eggs = '0193a000-0000-7000-8000-000000000e01';
const pancakesId = '0193a000-0000-7000-8000-0000000000a1';
const crepesId = '0193a000-0000-7000-8000-0000000000a2';
const breadId = '0193a000-0000-7000-8000-0000000000a3';
const beach = '0193a000-0000-7000-8000-000000000b01';
const ski = '0193a000-0000-7000-8000-000000000b02';
const gone = '0193a000-0000-7000-8000-000000000b03';

const ingredient = (id: string, name: string, unit: string): Schemas['Ingredient'] => ({
  id,
  name,
  unit,
  shopSection: 'pantry',
  deleted: false,
  ...stamp
});

const recipe = (
  id: string,
  name: string,
  lines: Schemas['RecipeLine'][],
  deleted = false
): Schemas['Recipe'] => ({
  id,
  name,
  servings: 4,
  lines,
  notes: '',
  suitability: {},
  tags: [],
  deleted,
  ...stamp
});

const catalogue: Schemas['Catalogue'] = {
  ingredients: [ingredient(flour, 'Flour', 'g'), ingredient(eggs, 'Eggs', 'each')],
  recipes: [
    recipe(pancakesId, 'Pancakes', [
      { ingredientId: flour, quantity: 200 },
      { ingredientId: eggs, quantity: 2 }
    ]),
    recipe(crepesId, 'Crêpes', [{ ingredientId: flour, quantity: 125.5 }], true),
    recipe(breadId, 'Bread', [{ ingredientId: eggs, quantity: 1 }])
  ]
};

const holiday = (id: string, name: string, startDate: string): Schemas['Holiday'] => ({
  id,
  name,
  timeZone: 'Pacific/Auckland',
  startDate,
  endDate: startDate,
  ...stamp
});

let mealCount = 0;
const meal = (
  recipeId: string | null,
  name: string,
  slot: Schemas['Meal']['slot'],
  ats: string[]
): Schemas['Meal'] => {
  mealCount += 1;
  const id = `0193a000-0000-7000-8000-${String(mealCount).padStart(12, '0')}`;
  return {
    id,
    slot,
    name,
    recipeId,
    mealtimes: ats.map((at, index) => ({
      id: `${id.slice(0, -2)}${index}9`,
      at,
      attendeeIds: [],
      cookIds: [],
      helpYourself: false
    })),
    ...stamp
  };
};

const facts = (h: Schemas['Holiday'], meals: Schemas['Meal'][]) => ({
  holiday: h,
  attendees: [],
  meals,
  trips: [],
  stockChanges: [],
  members: [{ sub: 'user-1' }]
});

const beachMeals = [
  meal(pancakesId, '', 'breakfast', ['2027-01-03T08:00', '2027-01-04T08:00']),
  meal(pancakesId, 'Birthday pancakes', 'dinner', ['2027-01-02T18:00']),
  meal(breadId, '', 'lunch', ['2027-01-02T12:00'])
];
const skiMeals = [meal(pancakesId, '', 'snacks', ['2027-07-10T15:00'])];

/** A replay serving the catalogue, three holidays, and two of them; `gone` is refused. */
function replaying(refusal = new ApiError(403, 'not-a-member', 'raw')) {
  const get = vi.fn((path: string, params?: { holidayId?: string }) => {
    if (path === '/catalogue') return Promise.resolve(catalogue);
    if (path === '/holidays') {
      return Promise.resolve({
        holidays: [
          holiday(ski, 'Ski trip', '2027-07-10'),
          holiday(gone, 'Gone', '2027-03-01'),
          holiday(beach, 'Beach house', '2027-01-02')
        ]
      });
    }
    if (params?.holidayId === beach) {
      return Promise.resolve(facts(holiday(beach, 'Beach house', '2027-01-02'), beachMeals));
    }
    if (params?.holidayId === ski) {
      return Promise.resolve(facts(holiday(ski, 'Ski trip', '2027-07-10'), skiMeals));
    }
    return Promise.reject(refusal);
  });
  const unused = () => Promise.reject(new Error('not replayed'));
  const replay: Replay = () => ({ get, put: unused, del: unused }) as unknown as ApiClient;
  return Object.assign(replay, { get });
}

const body = (result: ToolResult): unknown => {
  expect(result.isError).toBeUndefined();
  return JSON.parse(result.content[0]?.text ?? '');
};

describe('where_used', () => {
  it('is read-only and takes an ingredientId or a recipeId', () => {
    const tool = whereUsed(replaying());
    expect(tool.name).toBe('where_used');
    expect(tool.annotations).toMatchObject({ readOnlyHint: true });
    expect(Object.keys(tool.inputSchema.properties)).toEqual(['ingredientId', 'recipeId']);
    expect(tool.inputSchema.required ?? []).toEqual([]);
  });

  it('lists the recipes using an ingredient, by name, with quantities, hidden ones flagged', async () => {
    const replay = replaying();
    const result = await whereUsed(replay).run({ ingredientId: flour }, caller);
    expect(body(result)).toEqual({
      ingredient: { id: flour, name: 'Flour', unit: 'g', hidden: false },
      recipes: [
        {
          id: crepesId,
          name: 'Crêpes',
          servings: 4,
          quantity: 125.5,
          unit: 'g',
          hidden: true
        },
        { id: pancakesId, name: 'Pancakes', servings: 4, quantity: 200, unit: 'g', hidden: false }
      ]
    });
    expect(replay.get).toHaveBeenCalledTimes(1);
  });

  it('lists the meals using a recipe in each of the caller’s holidays, by label and dates', async () => {
    const result = await whereUsed(replaying()).run({ recipeId: pancakesId }, caller);
    expect(body(result)).toEqual({
      recipe: { id: pancakesId, name: 'Pancakes', hidden: false },
      holidays: [
        {
          id: beach,
          name: 'Beach house',
          meals: [
            {
              id: beachMeals[1]?.id,
              label: 'Birthday pancakes',
              slot: 'dinner',
              dates: ['2027-01-02']
            },
            {
              id: beachMeals[0]?.id,
              label: 'Pancakes',
              slot: 'breakfast',
              dates: ['2027-01-03', '2027-01-04']
            }
          ]
        },
        {
          id: ski,
          name: 'Ski trip',
          meals: [{ id: skiMeals[0]?.id, label: 'Pancakes', slot: 'snacks', dates: ['2027-07-10'] }]
        }
      ]
    });
  });

  it('leaves out holidays where the recipe isn’t used', async () => {
    const result = await whereUsed(replaying()).run({ recipeId: crepesId }, caller);
    expect(body(result)).toEqual({
      recipe: { id: crepesId, name: 'Crêpes', hidden: true },
      holidays: []
    });
  });

  it.each([[new ApiError(403, 'not-a-member', 'raw')], [new ApiError(404, 'not-found', 'raw')]])(
    'skips a holiday the API refuses (%s)',
    async (refusal) => {
      const result = await whereUsed(replaying(refusal)).run({ recipeId: pancakesId }, caller);
      const { holidays } = body(result) as { holidays: { id: string }[] };
      expect(holidays.map((each) => each.id)).toEqual([beach, ski]);
    }
  );

  it('fails on another error from a holiday', async () => {
    const result = await whereUsed(replaying(new ApiError(500, 'internal', 'raw'))).run(
      { recipeId: pancakesId },
      caller
    );
    expect(result.isError).toBe(true);
    expect(result.content[0]?.text).toMatch(/had a problem/);
  });

  it.each([
    [{}, /^Give an ingredientId or a recipeId\.$/],
    [{ ingredientId: flour, recipeId: pancakesId }, /^Give ingredientId or recipeId, not both\.$/],
    [{ ingredientId: 'nope' }, /ingredientId must be a UUID/],
    [{ recipeId: 'nope' }, /recipeId must be a UUID/],
    [{ ingredientId: '0193a000-0000-7000-8000-000000000999' }, /No ingredient has the ID/],
    [{ recipeId: '0193a000-0000-7000-8000-000000000999' }, /No recipe has the ID/]
  ])('refuses %j', async (args, text) => {
    const result = await whereUsed(replaying()).run(args, caller);
    expect(result.isError).toBe(true);
    expect(result.content[0]?.text).toMatch(text);
  });
});
