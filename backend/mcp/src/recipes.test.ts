import { version } from 'uuid';
import { describe, expect, it, vi } from 'vitest';
import { ApiError, NetworkError, type ApiClient } from '#lib/api/core.js';
import type { components } from '#lib/api/types.js';
import type { Replay } from './api.js';
import { createRecipe, getRecipe, updateRecipe } from './recipes.js';
import type { ToolResult } from './results.js';

type Schemas = components['schemas'];

const caller = { sub: 'user-1', token: 'the-token' };
const recipeId = '0193a000-0000-7000-8000-0000000000a1';
const flour = '0193a000-0000-7000-8000-000000000f01';
const eggs = '0193a000-0000-7000-8000-000000000e01';
const oldEggs = '0193a000-0000-7000-8000-000000000e02';

const stamp = { updatedAt: '2026-11-01T00:00:00Z', updatedBy: 'user-1' };

const ingredient = (
  id: string,
  name: string,
  unit: string,
  overrides: Partial<Schemas['Ingredient']> = {}
): Schemas['Ingredient'] => ({
  id,
  name,
  unit,
  shopSection: 'pantry',
  deleted: false,
  version: 1,
  ...stamp,
  ...overrides
});

const pancakes: Schemas['Recipe'] = {
  id: recipeId,
  name: 'Pancakes',
  servings: 4,
  lines: [{ ingredientId: flour, quantity: 200 }],
  notes: 'Rest the batter.',
  suitability: { vegetarian: 'adaptable' },
  tags: ['Breakfast'],
  deleted: false,
  version: 3,
  ...stamp
};

const catalogue = (
  ingredients: Schemas['Ingredient'][] = [ingredient(flour, 'Flour', 'g')],
  recipes: Schemas['Recipe'][] = []
): Schemas['Catalogue'] => ({ recipes, ingredients });

/** A replay serving `cat` for GET /catalogue, whose PUTs answer with `put`. */
function replaying(
  cat: Schemas['Catalogue'] | (() => Schemas['Catalogue']),
  put: (path: string, params: { id: string }, body: unknown) => Promise<unknown> = (
    path,
    params,
    body
  ) => Promise.resolve({ id: params.id, ...(body as object), version: 1, ...stamp })
) {
  const puts = vi.fn(put);
  const gets = vi.fn(() => Promise.resolve(typeof cat === 'function' ? cat() : cat));
  const replay: Replay = () =>
    ({ get: gets, put: puts, del: () => Promise.reject(new Error('no')) }) as never as ApiClient;
  return Object.assign(replay, { puts, gets });
}

/**
 * A replay over one stored catalogue that its PUTs create into (`409
 * already-exists` for a taken ID, `409 version-conflict` for a stale recipe
 * update), and whose first two catalogue reads both wait until both are made,
 * so two overlapping calls read before either writes.
 */
function sharedCatalogue(start: Schemas['Catalogue']) {
  const state = { recipes: [...start.recipes], ingredients: [...start.ingredients] };
  let waiting = 2;
  let release = () => {};
  const bothRead = new Promise<void>((resolve) => (release = resolve));
  const get = async () => {
    const snapshot = { recipes: [...state.recipes], ingredients: [...state.ingredients] };
    if (waiting > 0) {
      waiting -= 1;
      if (waiting === 0) release();
      await bothRead;
    }
    return snapshot;
  };
  const put = (path: string, { id }: { id: string }, sent: unknown) => {
    const record = { id, ...(sent as object), ...stamp } as never;
    const list: { id: string; version: number }[] =
      path === '/catalogue/recipes/{id}' ? state.recipes : state.ingredients;
    const index = list.findIndex((each) => each.id === id);
    const { version: at } = sent as { version: number };
    if (at === 0 && index >= 0) {
      return Promise.reject(new ApiError(409, 'already-exists', 'exists'));
    }
    if (at !== 0 && list[index]?.version !== at) {
      return Promise.reject(new ApiError(409, 'version-conflict', 'stale'));
    }
    const saved = { ...(record as object), version: at + 1 } as never;
    if (index >= 0) list[index] = saved;
    else list.push(saved);
    return Promise.resolve(saved);
  };
  const replay: Replay = () =>
    ({ get, put, del: () => Promise.reject(new Error('no')) }) as never as ApiClient;
  return { replay, state };
}

const body = (result: ToolResult) =>
  JSON.parse(result.content[0]?.text ?? '') as Record<string, unknown>;

const putsTo = (replay: ReturnType<typeof replaying>, path: string) =>
  replay.puts.mock.calls.filter(([p]) => p === path);

describe('create_recipe', () => {
  it('is a write taking a name, servings, ingredients, and optional notes and id', () => {
    const tool = createRecipe(replaying(catalogue()));
    expect(tool.name).toBe('create_recipe');
    expect(tool.annotations).toMatchObject({ readOnlyHint: false });
    expect(tool.inputSchema.required).toEqual(['name', 'servings', 'ingredients']);
    expect(Object.keys(tool.inputSchema.properties)).toEqual([
      'name',
      'servings',
      'ingredients',
      'notes',
      'suitability',
      'id'
    ]);
  });

  it('creates a recipe from existing ingredient IDs, with a new UUIDv7 and version 0', async () => {
    const replay = replaying(catalogue());
    const result = await createRecipe(replay).run(
      { name: ' Pancakes ', servings: 4, ingredients: [{ ingredientId: flour, quantity: 200 }] },
      caller
    );
    expect(result.isError).toBeUndefined();
    expect(replay.puts).toHaveBeenCalledTimes(1);
    const [path, params, sent] = replay.puts.mock.calls[0] ?? [];
    expect(path).toBe('/catalogue/recipes/{id}');
    expect(version(params?.id ?? '')).toBe(7);
    expect(sent).toEqual({
      name: 'Pancakes',
      servings: 4,
      lines: [{ ingredientId: flour, quantity: 200 }],
      notes: '',
      suitability: {},
      tags: [],
      deleted: false,
      version: 0
    });
    expect(body(result)).toEqual({ id: params?.id, created: true, newIngredients: [] });
  });

  it('finds an existing ingredient by name, ignoring case and spacing', async () => {
    const replay = replaying(catalogue());
    await createRecipe(replay).run(
      { name: 'Pancakes', servings: 4, ingredients: [{ name: ' flour ', quantity: 200 }] },
      caller
    );
    expect(putsTo(replay, '/catalogue/ingredients/{id}')).toEqual([]);
    expect(putsTo(replay, '/catalogue/recipes/{id}')[0]?.[2]).toMatchObject({
      lines: [{ ingredientId: flour, quantity: 200 }]
    });
  });

  it('creates a new ingredient first, then the recipe that uses it', async () => {
    const replay = replaying(catalogue());
    const result = await createRecipe(replay).run(
      {
        name: 'Pancakes',
        servings: 4,
        notes: 'Rest the batter.',
        ingredients: [
          { ingredientId: flour, quantity: 200 },
          { name: 'Eggs', unit: 'each', shopSection: 'dairy', quantity: 2 }
        ]
      },
      caller
    );
    expect(replay.puts.mock.calls.map(([path]) => path)).toEqual([
      '/catalogue/ingredients/{id}',
      '/catalogue/recipes/{id}'
    ]);
    const [, made, sent] = replay.puts.mock.calls[0] ?? [];
    expect(version(made?.id ?? '')).toBe(7);
    expect(sent).toEqual({
      name: 'Eggs',
      unit: 'each',
      shopSection: 'dairy',
      deleted: false,
      version: 0
    });
    expect(replay.puts.mock.calls[1]?.[2]).toMatchObject({
      notes: 'Rest the batter.',
      lines: [
        { ingredientId: flour, quantity: 200 },
        { ingredientId: made?.id, quantity: 2 }
      ]
    });
    expect(body(result).newIngredients).toEqual([
      { id: made?.id, name: 'Eggs', unit: 'each', section: 'Dairy' }
    ]);
  });

  it('puts a new ingredient in Other when no shop section is given', async () => {
    const replay = replaying(catalogue());
    await createRecipe(replay).run(
      { name: 'Toast', servings: 1, ingredients: [{ name: 'Bread', unit: 'slice', quantity: 2 }] },
      caller
    );
    expect(replay.puts.mock.calls[0]?.[2]).toMatchObject({ shopSection: 'other' });
  });

  const retryArgs = {
    id: recipeId,
    name: 'Pancakes',
    servings: 4,
    notes: 'Rest the batter.',
    suitability: { vegetarian: 'adaptable' },
    ingredients: [
      { ingredientId: flour, quantity: 200 },
      { name: 'Eggs', unit: 'each', shopSection: 'dairy', quantity: 2 }
    ]
  };
  const stored = { ...pancakes, lines: [...pancakes.lines, { ingredientId: eggs, quantity: 2 }] };
  const recipeExists = (path: string, params: { id: string }, sent: unknown) =>
    path === '/catalogue/recipes/{id}'
      ? Promise.reject(new ApiError(409, 'already-exists', 'exists'))
      : Promise.resolve({ id: params.id, ...(sent as object) });
  const withEggs = (recipes: Schemas['Recipe'][]) =>
    catalogue([ingredient(flour, 'Flour', 'g'), ingredient(eggs, 'Eggs', 'each')], recipes);

  it('retried with the returned id: finds the new ingredient by name, and already-exists with a matching recipe is success', async () => {
    const replay = replaying(withEggs([stored]), recipeExists);
    const result = await createRecipe(replay).run(retryArgs, caller);
    expect(putsTo(replay, '/catalogue/ingredients/{id}')).toEqual([]);
    const recipePuts = putsTo(replay, '/catalogue/recipes/{id}');
    expect(recipePuts).toHaveLength(1);
    expect(recipePuts[0]?.[1]).toEqual({ id: recipeId });
    expect(recipePuts[0]?.[2]).toMatchObject({
      lines: [
        { ingredientId: flour, quantity: 200 },
        { ingredientId: eggs, quantity: 2 }
      ]
    });
    expect(replay.gets).toHaveBeenCalledTimes(2);
    expect(result.isError).toBeUndefined();
    expect(body(result)).toMatchObject({ id: recipeId, created: false, newIngredients: [] });
  });

  it('counts a stored recipe as matching whatever its lines’ order, with quantities within EPSILON', async () => {
    const reordered = {
      ...stored,
      lines: [
        { ingredientId: eggs, quantity: 2 + 1e-12 },
        { ingredientId: flour, quantity: 200 }
      ]
    };
    const result = await createRecipe(replaying(withEggs([reordered]), recipeExists)).run(
      retryArgs,
      caller
    );
    expect(result.isError).toBeUndefined();
  });

  it.each([
    ['another name', { name: 'Waffles' }],
    ['other servings', { servings: 2 }],
    ['other notes', { notes: '' }],
    ['other suitability', { suitability: {} }],
    [
      'another quantity',
      {
        lines: [
          { ingredientId: flour, quantity: 200 },
          { ingredientId: eggs, quantity: 3 }
        ]
      }
    ],
    ['fewer lines', { lines: [{ ingredientId: flour, quantity: 200 }] }]
  ])(
    'on already-exists with %s stored, says the ID holds a different record',
    async (_, change) => {
      const replay = replaying(withEggs([{ ...stored, ...change }]), recipeExists);
      const result = await createRecipe(replay).run(retryArgs, caller);
      expect(result.isError).toBe(true);
      expect(result.content[0]?.text).toContain(recipeId);
      expect(result.content[0]?.text).toMatch(/already holds a different record/);
    }
  );

  it('on already-exists with no recipe under the ID, says the ID holds a different record', async () => {
    const result = await createRecipe(replaying(withEggs([]), recipeExists)).run(retryArgs, caller);
    expect(result.isError).toBe(true);
    expect(result.content[0]?.text).toMatch(/already holds a different record/);
  });

  it('compares a new ingredient on already-exists too: a match carries on, a different one fails', async () => {
    let madeId = '';
    const ingredientExists = (path: string, params: { id: string }, sent: unknown) => {
      if (path === '/catalogue/ingredients/{id}') {
        madeId = params.id;
        return Promise.reject(new ApiError(409, 'already-exists', 'exists'));
      }
      return Promise.resolve({ id: params.id, ...(sent as object) });
    };
    const args = {
      name: 'Omelette',
      servings: 1,
      ingredients: [{ name: 'Eggs', unit: 'each', shopSection: 'dairy', quantity: 3 }]
    };
    const storedAs = (unit: string) => () =>
      catalogue(madeId ? [ingredient(madeId, 'Eggs', unit, { shopSection: 'dairy' })] : []);

    const same = replaying(storedAs('each'), ingredientExists);
    const ok = await createRecipe(same).run(args, caller);
    expect(ok.isError).toBeUndefined();
    expect(putsTo(same, '/catalogue/recipes/{id}')).toHaveLength(1);

    madeId = '';
    const other = replaying(storedAs('dozen'), ingredientExists);
    const bad = await createRecipe(other).run(args, caller);
    expect(bad.isError).toBe(true);
    expect(bad.content[0]?.text).toContain(madeId);
    expect(bad.content[0]?.text).toMatch(/already holds a different record/);
    expect(putsTo(other, '/catalogue/recipes/{id}')).toEqual([]);
  });

  it('leaves hidden ingredients out of the name match, as the pickers do', async () => {
    const replay = replaying(catalogue([ingredient(oldEggs, 'Eggs', 'each', { deleted: true })]));
    await createRecipe(replay).run(
      { name: 'Omelette', servings: 1, ingredients: [{ name: 'Eggs', unit: 'each', quantity: 3 }] },
      caller
    );
    expect(putsTo(replay, '/catalogue/ingredients/{id}')).toHaveLength(1);
  });

  it('tells same-named ingredients apart by unit, and asks when it can’t', async () => {
    const both = catalogue([
      ingredient(eggs, 'Eggs', 'each'),
      ingredient(oldEggs, 'Eggs', 'dozen')
    ]);
    const replay = replaying(both);
    await createRecipe(replay).run(
      {
        name: 'Omelette',
        servings: 1,
        ingredients: [{ name: 'Eggs', unit: 'dozen', quantity: 1 }]
      },
      caller
    );
    expect(putsTo(replay, '/catalogue/recipes/{id}')[0]?.[2]).toMatchObject({
      lines: [{ ingredientId: oldEggs, quantity: 1 }]
    });

    const unsure = replaying(both);
    const result = await createRecipe(unsure).run(
      { name: 'Omelette', servings: 1, ingredients: [{ name: 'Eggs', quantity: 1 }] },
      caller
    );
    expect(result.isError).toBe(true);
    expect(result.content[0]?.text).toMatch(/Several ingredients are called Eggs/);
    expect(result.content[0]?.text).toContain(eggs);
    expect(unsure.puts).not.toHaveBeenCalled();
  });

  it.each([
    [{ name: '', servings: 4, ingredients: [] }, /name/],
    [{ name: '  ', servings: 4, ingredients: [] }, /name/],
    [{ name: 'Pancakes', ingredients: [] }, /servings/],
    [{ name: 'Pancakes', servings: 0, ingredients: [] }, /servings/],
    [{ name: 'Pancakes', servings: 4 }, /ingredients/],
    [
      { name: 'Pancakes', servings: 4, ingredients: [{ ingredientId: flour }] },
      /ingredients\[0\]: quantity/
    ],
    [
      { name: 'Pancakes', servings: 4, ingredients: [{ quantity: 1 }] },
      /ingredients\[0\]: give either ingredientId or name/
    ],
    [
      { name: 'Pancakes', servings: 4, ingredients: [{ name: 'Milk', quantity: 1 }] },
      /No ingredient is called Milk/
    ],
    [
      {
        name: 'Pancakes',
        servings: 4,
        ingredients: [{ name: 'Milk', unit: 'ml', shopSection: 'nope', quantity: 1 }]
      },
      /shopSection/
    ],
    [
      {
        name: 'Pancakes',
        servings: 4,
        ingredients: [{ ingredientId: '0193a000-0000-7000-8000-000000000999', quantity: 1 }]
      },
      /No ingredient has the ID/
    ],
    [
      {
        name: 'Pancakes',
        servings: 4,
        ingredients: [
          { ingredientId: flour, quantity: 1 },
          { name: 'Flour', quantity: 2 }
        ]
      },
      /Flour appears more than once/
    ],
    [{ name: 'Pancakes', servings: 4, ingredients: [], id: 'nope' }, /id must be a UUID/]
  ])('rejects %j before any write', async (args, text) => {
    const replay = replaying(catalogue());
    const result = await createRecipe(replay).run(args, caller);
    expect(result.isError).toBe(true);
    expect(result.content[0]?.text).toMatch(text);
    expect(replay.puts).not.toHaveBeenCalled();
  });

  it('derives a new ingredient’s ID from the recipe’s ID and its normalised name and unit', async () => {
    const first = replaying(catalogue());
    const second = replaying(catalogue());
    await createRecipe(first).run(
      {
        id: recipeId,
        name: 'Omelette',
        servings: 1,
        ingredients: [{ name: 'Eggs', unit: 'each', quantity: 3 }]
      },
      caller
    );
    await createRecipe(second).run(
      {
        id: recipeId,
        name: 'Omelette',
        servings: 1,
        ingredients: [{ name: ' eggs ', unit: 'EACH', quantity: 3 }]
      },
      caller
    );
    const made = putsTo(first, '/catalogue/ingredients/{id}')[0]?.[1].id ?? '';
    expect(version(made)).toBe(7);
    expect(putsTo(second, '/catalogue/ingredients/{id}')[0]?.[1].id).toBe(made);
  });

  it('gives a create without an id fresh ingredient IDs each time', async () => {
    const args = {
      name: 'Omelette',
      servings: 1,
      ingredients: [{ name: 'Eggs', unit: 'each', quantity: 3 }]
    };
    const first = replaying(catalogue());
    const second = replaying(catalogue());
    await createRecipe(first).run(args, caller);
    await createRecipe(second).run(args, caller);
    expect(putsTo(second, '/catalogue/ingredients/{id}')[0]?.[1].id).not.toBe(
      putsTo(first, '/catalogue/ingredients/{id}')[0]?.[1].id
    );
  });

  it('two overlapping calls with the same id both succeed, with one set of ingredients', async () => {
    const shared = sharedCatalogue(catalogue());
    const results = await Promise.all([
      createRecipe(shared.replay).run(retryArgs, caller),
      createRecipe(shared.replay).run(retryArgs, caller)
    ]);
    expect(results.map((result) => result.isError)).toEqual([undefined, undefined]);
    expect(results.map((result) => body(result).id)).toEqual([recipeId, recipeId]);
    expect(shared.state.ingredients.filter((each) => each.name === 'Eggs')).toHaveLength(1);
    expect(shared.state.recipes).toHaveLength(1);
  });

  it('when creating a new ingredient fails unanswered, names the recipe’s ID to retry with', async () => {
    const replay = replaying(catalogue(), () =>
      Promise.reject(new NetworkError(new Error('down')))
    );
    const result = await createRecipe(replay).run(
      {
        id: recipeId,
        name: 'Pancakes',
        servings: 4,
        ingredients: [{ name: 'Eggs', unit: 'each', quantity: 2 }]
      },
      caller
    );
    expect(result.isError).toBe(true);
    expect(result.content[0]?.text).toContain(`id ${recipeId}`);
    expect(putsTo(replay, '/catalogue/recipes/{id}')).toEqual([]);
  });

  it('saves the suitability given for each dietary need', async () => {
    const replay = replaying(catalogue());
    const result = await createRecipe(replay).run(
      {
        name: 'Pancakes',
        servings: 4,
        ingredients: [{ ingredientId: flour, quantity: 200 }],
        suitability: { vegetarian: 'suits', 'lactose-intolerant': 'adaptable' }
      },
      caller
    );
    expect(result.isError).toBeUndefined();
    expect(replay.puts.mock.calls[0]?.[2]).toMatchObject({
      suitability: { vegetarian: 'suits', 'lactose-intolerant': 'adaptable' }
    });
  });

  it.each([
    [
      { vegan: 'suits' },
      /suitability: vegan isn’t a dietary need; use vegetarian, lactose-intolerant/
    ],
    [{ vegetarian: 'maybe' }, /suitability\.vegetarian must be suits, adaptable or unsuitable/],
    [{ vegetarian: null }, /suitability\.vegetarian must be suits, adaptable or unsuitable/],
    ['suits', /suitability must be an object/],
    [['vegetarian'], /suitability must be an object/]
  ])('refuses the suitability %j before any write', async (suitability, text) => {
    const replay = replaying(catalogue());
    const result = await createRecipe(replay).run(
      { name: 'Pancakes', servings: 4, ingredients: [], suitability },
      caller
    );
    expect(result.isError).toBe(true);
    expect(result.content[0]?.text).toMatch(text);
    expect(replay.puts).not.toHaveBeenCalled();
  });

  it('passes a validation failure’s reason on', async () => {
    const replay = replaying(catalogue(), () =>
      Promise.reject(new ApiError(400, 'validation', 'notes are too long'))
    );
    const result = await createRecipe(replay).run(
      { name: 'Pancakes', servings: 4, ingredients: [] },
      caller
    );
    expect(result.isError).toBe(true);
    expect(result.content[0]?.text).toContain('notes are too long');
  });
});

describe('update_recipe', () => {
  it('is a write taking the recipe’s ID and what to change', () => {
    const tool = updateRecipe(replaying(catalogue()));
    expect(tool.name).toBe('update_recipe');
    expect(tool.description).toMatch(/read the recipe first with get_recipe/i);
    expect(tool.annotations).toMatchObject({ readOnlyHint: false });
    expect(tool.inputSchema.required).toEqual(['recipeId']);
    expect(Object.keys(tool.inputSchema.properties)).toEqual([
      'recipeId',
      'name',
      'servings',
      'notes',
      'ingredients',
      'removeIngredientIds',
      'suitability',
      'hidden'
    ]);
  });

  it('reads the recipe, applies the changes, and writes under its version', async () => {
    const replay = replaying(
      catalogue([ingredient(flour, 'Flour', 'g'), ingredient(eggs, 'Eggs', 'each')], [pancakes])
    );
    const result = await updateRecipe(replay).run(
      {
        recipeId,
        servings: 6,
        ingredients: [
          { ingredientId: flour, quantity: 300 },
          { name: 'eggs', quantity: 3 }
        ]
      },
      caller
    );
    expect(result.isError).toBeUndefined();
    expect(replay.gets).toHaveBeenCalledWith('/catalogue');
    expect(replay.puts).toHaveBeenCalledWith(
      '/catalogue/recipes/{id}',
      { id: recipeId },
      {
        name: 'Pancakes',
        servings: 6,
        lines: [
          { ingredientId: flour, quantity: 300 },
          { ingredientId: eggs, quantity: 3 }
        ],
        notes: 'Rest the batter.',
        suitability: { vegetarian: 'adaptable' },
        tags: ['Breakfast'],
        deleted: false,
        version: 3
      }
    );
    expect(body(result)).toEqual({
      recipe: {
        id: recipeId,
        name: 'Pancakes',
        servings: 6,
        notes: 'Rest the batter.',
        suitability: { vegetarian: 'adaptable' },
        hidden: false,
        ingredients: [
          {
            ingredientId: flour,
            ingredient: 'Flour',
            quantity: 300,
            unit: 'g',
            shopSection: 'pantry',
            hidden: false
          },
          {
            ingredientId: eggs,
            ingredient: 'Eggs',
            quantity: 3,
            unit: 'each',
            shopSection: 'pantry',
            hidden: false
          }
        ]
      },
      newIngredients: []
    });
  });

  it('removes lines, renames, and creates a new ingredient first', async () => {
    const replay = replaying(catalogue(undefined, [pancakes]));
    await updateRecipe(replay).run(
      {
        recipeId,
        name: 'Crêpes',
        notes: '',
        removeIngredientIds: [flour],
        ingredients: [{ name: 'Buckwheat flour', unit: 'g', quantity: 250 }]
      },
      caller
    );
    expect(replay.puts.mock.calls.map(([path]) => path)).toEqual([
      '/catalogue/ingredients/{id}',
      '/catalogue/recipes/{id}'
    ]);
    const made = replay.puts.mock.calls[0]?.[1].id;
    expect(replay.puts.mock.calls[1]?.[2]).toMatchObject({
      name: 'Crêpes',
      notes: '',
      lines: [{ ingredientId: made, quantity: 250 }],
      version: 3
    });
  });

  it('two overlapping calls creating an ingredient create it once: one saves, the other says retry', async () => {
    const shared = sharedCatalogue(catalogue(undefined, [pancakes]));
    const args = { recipeId, ingredients: [{ name: 'Eggs', unit: 'each', quantity: 2 }] };
    const results = await Promise.all([
      updateRecipe(shared.replay).run(args, caller),
      updateRecipe(shared.replay).run(args, caller)
    ]);
    expect(results.map((result) => result.isError ?? false).sort()).toEqual([false, true]);
    expect(results.find((result) => result.isError)?.content[0]?.text).toMatch(
      /someone else changed this recipe/i
    );
    expect(shared.state.ingredients.filter((each) => each.name === 'Eggs')).toHaveLength(1);
    const again = await updateRecipe(shared.replay).run(args, caller);
    expect(again.isError).toBeUndefined();
    expect(shared.state.ingredients.filter((each) => each.name === 'Eggs')).toHaveLength(1);
  });

  it('derives a new ingredient’s ID from the recipe’s ID and version, so a later update makes a fresh one', async () => {
    const at = (recipe: Schemas['Recipe']) => {
      const replay = replaying(catalogue(undefined, [recipe]));
      return updateRecipe(replay)
        .run({ recipeId, ingredients: [{ name: 'Eggs', unit: 'each', quantity: 2 }] }, caller)
        .then(() => putsTo(replay, '/catalogue/ingredients/{id}')[0]?.[1].id);
    };
    const first = await at(pancakes);
    expect(version(first ?? '')).toBe(7);
    expect(await at(pancakes)).toBe(first);
    expect(await at({ ...pancakes, version: 4 })).not.toBe(first);
  });

  it('sets the needs it’s given, clears those given as null, and keeps the rest', async () => {
    const stored = {
      ...pancakes,
      suitability: { vegetarian: 'adaptable', 'lactose-intolerant': 'unsuitable' }
    } satisfies Schemas['Recipe'];
    const replay = replaying(catalogue(undefined, [stored]));
    const result = await updateRecipe(replay).run(
      { recipeId, suitability: { vegetarian: 'suits' } },
      caller
    );
    expect(result.isError).toBeUndefined();
    expect(replay.puts.mock.calls[0]?.[2]).toMatchObject({
      name: 'Pancakes',
      lines: pancakes.lines,
      suitability: { vegetarian: 'suits', 'lactose-intolerant': 'unsuitable' }
    });
    expect(body(result)).toMatchObject({
      recipe: { suitability: { vegetarian: 'suits', 'lactose-intolerant': 'unsuitable' } }
    });

    const cleared = replaying(catalogue(undefined, [stored]));
    await updateRecipe(cleared).run(
      { recipeId, suitability: { 'lactose-intolerant': null } },
      caller
    );
    expect(cleared.puts.mock.calls[0]?.[2]).toMatchObject({
      suitability: { vegetarian: 'adaptable' }
    });
    expect(
      (cleared.puts.mock.calls[0]?.[2] as { suitability: object }).suitability
    ).not.toHaveProperty('lactose-intolerant');
  });

  it('on a version conflict says someone else changed it, and doesn’t retry', async () => {
    const replay = replaying(catalogue(undefined, [pancakes]), () =>
      Promise.reject(new ApiError(409, 'version-conflict', 'stale', { ...pancakes, version: 4 }))
    );
    const result = await updateRecipe(replay).run({ recipeId, servings: 6 }, caller);
    expect(result.isError).toBe(true);
    expect(result.content[0]?.text).toMatch(/someone else changed this recipe/i);
    expect(result.content[0]?.text).toMatch(/re-read it and retry/);
    expect(replay.puts).toHaveBeenCalledTimes(1);
    expect(replay.gets).toHaveBeenCalledTimes(1);
  });

  it.each([
    [{ recipeId: '0193a000-0000-7000-8000-000000000999', servings: 2 }, /No recipe has the ID/],
    [{ recipeId, name: '' }, /name/],
    [{ recipeId, servings: -1 }, /servings/],
    [{ recipeId }, /Nothing to change/],
    [{ recipeId, suitability: {} }, /Nothing to change/],
    [{ recipeId, suitability: { vegan: 'suits' } }, /vegan isn’t a dietary need/],
    [{ recipeId, suitability: { vegetarian: 'maybe' } }, /suits, adaptable or unsuitable, or null/],
    [{ recipeId, removeIngredientIds: [eggs] }, /isn’t in this recipe/],
    [{ recipeId, removeIngredientIds: ['x'] }, /removeIngredientIds\[0\] must be a UUID/],
    [{ recipeId: 'nope', servings: 2 }, /recipeId must be a UUID/]
  ])('rejects %j before any write', async (args, text) => {
    const replay = replaying(
      catalogue([ingredient(flour, 'Flour', 'g'), ingredient(eggs, 'Eggs', 'each')], [pancakes])
    );
    const result = await updateRecipe(replay).run(args, caller);
    expect(result.isError).toBe(true);
    expect(result.content[0]?.text).toMatch(text);
    expect(replay.puts).not.toHaveBeenCalled();
  });
});

describe('get_recipe', () => {
  it('is read-only and takes the recipe’s ID', () => {
    const tool = getRecipe(replaying(catalogue()));
    expect(tool.name).toBe('get_recipe');
    expect(tool.annotations).toMatchObject({ readOnlyHint: true });
    expect(tool.inputSchema.required).toEqual(['recipeId']);
    expect(Object.keys(tool.inputSchema.properties)).toEqual(['recipeId']);
  });

  it('returns the recipe’s name, servings, notes and lines, hidden ingredients flagged as the app does', async () => {
    const withEggs = {
      ...pancakes,
      lines: [...pancakes.lines, { ingredientId: oldEggs, quantity: 2 }]
    };
    const replay = replaying(
      catalogue(
        [
          ingredient(flour, 'Flour', 'g'),
          ingredient(oldEggs, 'Eggs', 'each', { deleted: true, shopSection: 'dairy' })
        ],
        [withEggs]
      )
    );
    const result = await getRecipe(replay).run({ recipeId }, caller);
    expect(result.isError).toBeUndefined();
    expect(replay.gets).toHaveBeenCalledWith('/catalogue');
    expect(replay.puts).not.toHaveBeenCalled();
    expect(body(result)).toEqual({
      recipe: {
        id: recipeId,
        name: 'Pancakes',
        servings: 4,
        notes: 'Rest the batter.',
        suitability: { vegetarian: 'adaptable' },
        hidden: false,
        ingredients: [
          {
            ingredientId: flour,
            ingredient: 'Flour',
            quantity: 200,
            unit: 'g',
            shopSection: 'pantry',
            hidden: false
          },
          {
            ingredientId: oldEggs,
            ingredient: 'Eggs',
            quantity: 2,
            unit: 'each',
            shopSection: 'dairy',
            hidden: true
          }
        ]
      }
    });
  });

  it('shows a hidden recipe, flagged', async () => {
    const replay = replaying(catalogue(undefined, [{ ...pancakes, deleted: true }]));
    const result = await getRecipe(replay).run({ recipeId }, caller);
    expect(body(result)).toMatchObject({ recipe: { hidden: true } });
  });

  it.each([
    [{ recipeId: '0193a000-0000-7000-8000-000000000999' }, /No recipe has the ID/],
    [{ recipeId: 'nope' }, /recipeId must be a UUID/],
    [{}, /recipeId must be a UUID/]
  ])('answers %j with a tool error', async (args, text) => {
    const result = await getRecipe(replaying(catalogue(undefined, [pancakes]))).run(args, caller);
    expect(result.isError).toBe(true);
    expect(result.content[0]?.text).toMatch(text);
  });
});

describe('update_recipe’s hidden', () => {
  const hiddenPancakes = { ...pancakes, deleted: true };

  it('takes hidden', () => {
    const tool = updateRecipe(replaying(catalogue()));
    expect(tool.inputSchema.properties.hidden).toMatchObject({ type: 'boolean' });
  });

  it.each([
    ['true hides', pancakes, true],
    ['false shows again', hiddenPancakes, false]
  ])('%s, alone, keeping the rest as stored', async (_, stored, hidden) => {
    const replay = replaying(catalogue(undefined, [stored]));
    const result = await updateRecipe(replay).run({ recipeId, hidden }, caller);
    expect(result.isError).toBeUndefined();
    expect(replay.puts).toHaveBeenCalledWith(
      '/catalogue/recipes/{id}',
      { id: recipeId },
      {
        name: 'Pancakes',
        servings: 4,
        lines: [{ ingredientId: flour, quantity: 200 }],
        notes: 'Rest the batter.',
        suitability: { vegetarian: 'adaptable' },
        tags: ['Breakfast'],
        deleted: hidden,
        version: 3
      }
    );
    expect(body(result)).toMatchObject({ recipe: { hidden } });
  });

  it('other changes keep a hidden recipe hidden', async () => {
    const replay = replaying(catalogue(undefined, [hiddenPancakes]));
    await updateRecipe(replay).run({ recipeId, servings: 6 }, caller);
    expect(replay.puts.mock.calls[0]?.[2]).toMatchObject({ servings: 6, deleted: true });
  });

  it('refuses a hidden that isn’t true or false', async () => {
    const replay = replaying(catalogue(undefined, [pancakes]));
    const result = await updateRecipe(replay).run({ recipeId, hidden: 'yes' }, caller);
    expect(result.isError).toBe(true);
    expect(result.content[0]?.text).toMatch(/hidden must be true or false/);
    expect(replay.puts).not.toHaveBeenCalled();
  });
});
