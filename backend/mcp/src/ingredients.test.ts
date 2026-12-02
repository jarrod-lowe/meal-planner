import { describe, expect, it, vi } from 'vitest';
import { ApiError, type ApiClient } from '#lib/api/core.js';
import type { components } from '#lib/api/types.js';
import type { Replay } from './api.js';
import { updateIngredient } from './ingredients.js';
import type { ToolResult } from './results.js';

type Schemas = components['schemas'];

const caller = { sub: 'user-1', token: 'the-token' };
const flour = '0193a000-0000-7000-8000-000000000f01';
const eggs = '0193a000-0000-7000-8000-000000000e01';
const oldMilk = '0193a000-0000-7000-8000-000000000d01';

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
  version: 2,
  ...stamp,
  ...overrides
});

const stored = [
  ingredient(flour, 'Flour', 'g'),
  ingredient(eggs, 'Eggs', 'each', { shopSection: 'dairy' }),
  ingredient(oldMilk, 'Milk', 'l', { deleted: true, shopSection: 'dairy' })
];

/** A replay serving the catalogue for GET /catalogue, whose PUTs answer with `put`. */
function replaying(
  ingredients: Schemas['Ingredient'][] = stored,
  put: (path: string, params: { id: string }, body: unknown) => Promise<unknown> = (
    _path,
    params,
    body
  ) =>
    Promise.resolve({
      id: params.id,
      ...(body as object),
      version: (body as { version: number }).version + 1,
      ...stamp
    })
) {
  const puts = vi.fn(put);
  const gets = vi.fn(() => Promise.resolve({ recipes: [], ingredients }));
  const replay: Replay = () =>
    ({ get: gets, put: puts, del: () => Promise.reject(new Error('no')) }) as never as ApiClient;
  return Object.assign(replay, { puts, gets });
}

const body = (result: ToolResult) =>
  JSON.parse(result.content[0]?.text ?? '') as Record<string, unknown>;

describe('update_ingredient', () => {
  it('is a write taking the ingredient’s ID and the fields to change, warning that quantities aren’t converted', () => {
    const tool = updateIngredient(replaying());
    expect(tool.name).toBe('update_ingredient');
    expect(tool.annotations).toMatchObject({ readOnlyHint: false });
    expect(tool.inputSchema.required).toEqual(['ingredientId']);
    expect(Object.keys(tool.inputSchema.properties)).toEqual([
      'ingredientId',
      'name',
      'unit',
      'shopSection'
    ]);
    expect(tool.inputSchema.properties.shopSection).toMatchObject({
      enum: expect.arrayContaining(['produce', 'pantry', 'other']) as unknown
    });
    expect(tool.description).toMatch(/not converted/i);
  });

  it.each([
    [{ name: ' Plain flour ' }, { name: 'Plain flour', unit: 'g', shopSection: 'pantry' }],
    [{ unit: 'kg' }, { name: 'Flour', unit: 'kg', shopSection: 'pantry' }],
    [{ shopSection: 'bakery' }, { name: 'Flour', unit: 'g', shopSection: 'bakery' }]
  ])('patches %j, keeping the other fields, under the version it read', async (change, fields) => {
    const replay = replaying();
    const result = await updateIngredient(replay).run({ ingredientId: flour, ...change }, caller);
    expect(result.isError).toBeUndefined();
    expect(replay.gets).toHaveBeenCalledWith('/catalogue');
    expect(replay.puts).toHaveBeenCalledWith(
      '/catalogue/ingredients/{id}',
      { id: flour },
      { ...fields, deleted: false, version: 2 }
    );
    expect(body(result)).toEqual({
      ingredient: {
        id: flour,
        name: fields.name,
        unit: fields.unit,
        section: fields.shopSection === 'bakery' ? 'Bakery' : 'Pantry'
      }
    });
  });

  it('edits a hidden ingredient and leaves it hidden', async () => {
    const replay = replaying();
    const result = await updateIngredient(replay).run(
      { ingredientId: oldMilk, shopSection: 'chilled' },
      caller
    );
    expect(result.isError).toBeUndefined();
    expect(replay.puts.mock.calls[0]?.[2]).toEqual({
      name: 'Milk',
      unit: 'l',
      shopSection: 'chilled',
      deleted: true,
      version: 2
    });
  });

  it('on a version conflict says someone else changed it, nothing was saved, and to call again', async () => {
    const replay = replaying(stored, () =>
      Promise.reject(new ApiError(409, 'version-conflict', 'stale'))
    );
    const result = await updateIngredient(replay).run({ ingredientId: flour, unit: 'kg' }, caller);
    expect(result.isError).toBe(true);
    const text = result.content[0]?.text ?? '';
    expect(text).toMatch(/someone else changed this ingredient/i);
    expect(text).toMatch(/nothing was saved/);
    expect(text).toMatch(/update_ingredient again/);
    expect(replay.puts).toHaveBeenCalledTimes(1);
  });

  it('passes the API’s 400 reason on', async () => {
    const replay = replaying(stored, () =>
      Promise.reject(new ApiError(400, 'validation', 'unit must be at most 20 characters'))
    );
    const result = await updateIngredient(replay).run({ ingredientId: flour, unit: 'kg' }, caller);
    expect(result.isError).toBe(true);
    expect(result.content[0]?.text).toMatch(/unit must be at most 20 characters/);
  });

  it.each([
    [
      'a rename',
      { name: ' eggs ', unit: 'each' },
      eggs,
      /already an ingredient called Eggs, measured in each/
    ],
    [
      'a new unit',
      { name: 'Eggs', unit: 'EACH' },
      eggs,
      /already an ingredient called Eggs, measured in each/
    ],
    ['onto a hidden one', { name: 'milk', unit: 'L' }, oldMilk, /hidden/]
  ])(
    'refuses %s onto a name and unit another ingredient has, naming its ID',
    async (_, change, existing, text) => {
      const replay = replaying();
      const result = await updateIngredient(replay).run({ ingredientId: flour, ...change }, caller);
      expect(result.isError).toBe(true);
      expect(result.content[0]?.text).toContain(existing);
      expect(result.content[0]?.text).toMatch(text);
      expect(replay.puts).not.toHaveBeenCalled();
    }
  );

  it('doesn’t count the ingredient itself as a duplicate', async () => {
    const result = await updateIngredient(replaying()).run(
      { ingredientId: flour, name: 'FLOUR' },
      caller
    );
    expect(result.isError).toBeUndefined();
  });

  it('allows a section change to one of an existing duplicate pair', async () => {
    const twins = [ingredient(flour, 'Flour', 'g'), ingredient(eggs, 'flour', 'G')];
    const result = await updateIngredient(replaying(twins)).run(
      { ingredientId: flour, shopSection: 'bakery' },
      caller
    );
    expect(result.isError).toBeUndefined();
  });

  it.each([
    [
      { ingredientId: '0193a000-0000-7000-8000-000000000999', name: 'X' },
      /No ingredient has the ID/
    ],
    [{ ingredientId: flour, shopSection: 'aisle-9' }, /shopSection must be one of produce, /],
    [{ ingredientId: flour }, /Nothing to change/],
    [{ ingredientId: flour, name: ' ' }, /name must be a name of 1 to 100/],
    [{ ingredientId: flour, unit: 'x'.repeat(21) }, /unit must be a name of 1 to 20/],
    [{ ingredientId: 'nope', name: 'X' }, /ingredientId must be a UUID/]
  ])('rejects %j before any write', async (args, text) => {
    const replay = replaying();
    const result = await updateIngredient(replay).run(args, caller);
    expect(result.isError).toBe(true);
    expect(result.content[0]?.text).toMatch(text);
    expect(replay.puts).not.toHaveBeenCalled();
  });
});
