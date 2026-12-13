import { describe, expect, it, vi } from 'vitest';
import { ApiError, type ApiClient } from '#lib/api/core.js';
import type { components } from '#lib/api/types.js';
import type { Replay } from './api.js';
import { createIngredient, updateIngredient } from './ingredients.js';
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
      'shopSection',
      'keepsDays',
      'hidden'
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
        section: fields.shopSection === 'bakery' ? 'Bakery' : 'Pantry',
        hidden: false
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

  it('keeps a stored keep time, and sends none when there isn’t one', async () => {
    const replay = replaying([
      ingredient(flour, 'Flour', 'g', { keepsDays: 3 }),
      ingredient(eggs, 'Eggs', 'each', { keepsDays: 0 })
    ]);
    await updateIngredient(replay).run({ ingredientId: flour, unit: 'kg' }, caller);
    await updateIngredient(replay).run({ ingredientId: eggs, name: 'Duck eggs' }, caller);
    expect(replay.puts.mock.calls[0]?.[2]).toMatchObject({ unit: 'kg', keepsDays: 3 });
    expect(replay.puts.mock.calls[1]?.[2]).toMatchObject({ name: 'Duck eggs', keepsDays: 0 });

    const plain = replaying();
    await updateIngredient(plain).run({ ingredientId: flour, unit: 'kg' }, caller);
    expect(plain.puts.mock.calls[0]?.[2]).not.toHaveProperty('keepsDays');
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

describe('create_ingredient', () => {
  const newId = '0193a000-0000-7000-8000-000000000a01';
  const exists = () => Promise.reject(new ApiError(409, 'already-exists', 'exists'));

  it('is a create taking a name, unit, shop section and optional id', () => {
    const tool = createIngredient(replaying());
    expect(tool.name).toBe('create_ingredient');
    expect(tool.annotations).toMatchObject({ readOnlyHint: false, destructiveHint: false });
    expect(tool.inputSchema.required).toEqual(['name', 'unit', 'shopSection']);
    expect(Object.keys(tool.inputSchema.properties)).toEqual([
      'name',
      'unit',
      'shopSection',
      'keepsDays',
      'id'
    ]);
  });

  it('creates the ingredient, visible, with version 0 and a new UUIDv7', async () => {
    const replay = replaying();
    const result = await createIngredient(replay).run(
      { name: ' Plain flour ', unit: 'kg', shopSection: 'bakery' },
      caller
    );
    expect(result.isError).toBeUndefined();
    const [path, params, sent] = replay.puts.mock.calls[0] ?? [];
    expect(path).toBe('/catalogue/ingredients/{id}');
    expect(params?.id).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/
    );
    expect(sent).toEqual({
      name: 'Plain flour',
      unit: 'kg',
      shopSection: 'bakery',
      deleted: false,
      version: 0
    });
    expect(body(result)).toEqual({
      id: params?.id,
      created: true,
      ingredient: {
        id: params?.id,
        name: 'Plain flour',
        unit: 'kg',
        section: 'Bakery',
        hidden: false
      }
    });
  });

  it('uses the id given', async () => {
    const replay = replaying();
    await createIngredient(replay).run(
      { name: 'Rice', unit: 'g', shopSection: 'pantry', id: newId },
      caller
    );
    expect(replay.puts.mock.calls[0]?.[1]).toEqual({ id: newId });
  });

  it.each([
    [
      'a visible one',
      { name: ' eggs ', unit: 'EACH' },
      eggs,
      /already an ingredient called Eggs, measured in each/
    ],
    ['a hidden one', { name: 'milk', unit: 'L' }, oldMilk, /hidden/]
  ])('refuses a name and unit %s already has, naming its ID', async (_, fields, existing, text) => {
    const replay = replaying();
    const result = await createIngredient(replay).run({ ...fields, shopSection: 'dairy' }, caller);
    expect(result.isError).toBe(true);
    expect(result.content[0]?.text).toContain(existing);
    expect(result.content[0]?.text).toMatch(text);
    expect(replay.puts).not.toHaveBeenCalled();
  });

  it('retried with its id: an ID holding the same ingredient is success, not a duplicate', async () => {
    const saved = ingredient(newId, 'Rice', 'g', { version: 1 });
    const replay = replaying([...stored, saved], exists);
    const result = await createIngredient(replay).run(
      { name: 'Rice', unit: 'g', shopSection: 'pantry', id: newId },
      caller
    );
    expect(result.isError).toBeUndefined();
    expect(body(result)).toMatchObject({ id: newId, created: false });
  });

  it('retried with its id after it was hidden: still a match', async () => {
    const saved = ingredient(newId, 'Rice', 'g', { version: 2, deleted: true });
    const result = await createIngredient(replaying([...stored, saved], exists)).run(
      { name: 'Rice', unit: 'g', shopSection: 'pantry', id: newId },
      caller
    );
    expect(result.isError).toBeUndefined();
    expect(body(result)).toMatchObject({
      created: false,
      ingredient: { id: newId, hidden: true }
    });
  });

  it.each([
    ['another name', { name: 'Basmati' }],
    ['another unit', { unit: 'kg' }],
    ['another section', { shopSection: 'other' as const }]
  ])(
    'on already-exists with %s stored, says the ID holds a different record',
    async (_, change) => {
      const saved = ingredient(newId, 'Rice', 'g', { version: 1, ...change });
      const result = await createIngredient(replaying([...stored, saved], exists)).run(
        { name: 'Rice', unit: 'g', shopSection: 'pantry', id: newId },
        caller
      );
      expect(result.isError).toBe(true);
      expect(result.content[0]?.text).toContain(newId);
      expect(result.content[0]?.text).toMatch(/already holds a different record/);
    }
  );

  it('when the write goes unanswered, names the ID to retry with', async () => {
    const replay = replaying(stored, () => Promise.reject(new ApiError(503, 'internal', 'down')));
    const result = await createIngredient(replay).run(
      { name: 'Rice', unit: 'g', shopSection: 'pantry', id: newId },
      caller
    );
    expect(result.isError).toBe(true);
    expect(result.content[0]?.text).toMatch(new RegExp(`Retry with id ${newId}`));
  });

  it.each([
    [{ unit: 'g', shopSection: 'pantry' }, /name must be a name of 1 to 100/],
    [{ name: 'Rice', shopSection: 'pantry' }, /unit must be a name of 1 to 20/],
    [{ name: 'Rice', unit: 'g' }, /shopSection must be one of produce, /],
    [{ name: 'Rice', unit: 'g', shopSection: 'aisle-9' }, /shopSection must be one of/],
    [{ name: 'Rice', unit: 'g', shopSection: 'pantry', id: 'nope' }, /id must be a UUID/]
  ])('rejects %j before any write', async (args, text) => {
    const replay = replaying();
    const result = await createIngredient(replay).run(args, caller);
    expect(result.isError).toBe(true);
    expect(result.content[0]?.text).toMatch(text);
    expect(replay.puts).not.toHaveBeenCalled();
  });
});

describe('update_ingredient’s hidden', () => {
  it('takes hidden', () => {
    const tool = updateIngredient(replaying());
    expect(tool.inputSchema.properties.hidden).toMatchObject({ type: 'boolean' });
  });

  it.each([
    ['true hides', flour, { name: 'Flour', unit: 'g', shopSection: 'pantry' }, true],
    ['false shows again', oldMilk, { name: 'Milk', unit: 'l', shopSection: 'dairy' }, false]
  ])('%s, alone, keeping the rest as stored', async (_, ingredientId, fields, hidden) => {
    const replay = replaying();
    const result = await updateIngredient(replay).run({ ingredientId, hidden }, caller);
    expect(result.isError).toBeUndefined();
    expect(replay.puts).toHaveBeenCalledWith(
      '/catalogue/ingredients/{id}',
      { id: ingredientId },
      { ...fields, deleted: hidden, version: 2 }
    );
    expect(body(result)).toMatchObject({ ingredient: { id: ingredientId, hidden } });
  });

  it('refuses a hidden that isn’t true or false', async () => {
    const replay = replaying();
    const result = await updateIngredient(replay).run({ ingredientId: flour, hidden: 1 }, caller);
    expect(result.isError).toBe(true);
    expect(result.content[0]?.text).toMatch(/hidden must be true or false/);
    expect(replay.puts).not.toHaveBeenCalled();
  });
});

describe('keep times', () => {
  const newId = '0193a000-0000-7000-8000-000000000a01';

  it('create_ingredient and update_ingredient take an optional keepsDays, explained', () => {
    const create = createIngredient(replaying());
    const update = updateIngredient(replaying());
    expect(create.inputSchema.properties.keepsDays).toMatchObject({
      type: 'integer',
      minimum: 0,
      maximum: 365
    });
    expect(update.inputSchema.properties.keepsDays).toMatchObject({
      type: ['integer', 'null'],
      minimum: 0,
      maximum: 365
    });
    expect(create.inputSchema.required).not.toContain('keepsDays');
    for (const tool of [create, update]) {
      expect(tool.description).toMatch(/keep time/i);
      expect(tool.description).toMatch(/advice only/i);
    }
    expect(update.description).toMatch(/null/);
  });

  it('create_ingredient saves keepsDays and answers with it', async () => {
    const replay = replaying();
    const result = await createIngredient(replay).run(
      { name: 'Lettuce', unit: 'head', shopSection: 'produce', keepsDays: 3, id: newId },
      caller
    );
    expect(result.isError).toBeUndefined();
    expect(replay.puts.mock.calls[0]?.[2]).toEqual({
      name: 'Lettuce',
      unit: 'head',
      shopSection: 'produce',
      keepsDays: 3,
      deleted: false,
      version: 0
    });
    expect(body(result)).toMatchObject({ ingredient: { id: newId, keepsDays: 3 } });
  });

  it('create_ingredient takes a keep time of 0', async () => {
    const replay = replaying();
    await createIngredient(replay).run(
      { name: 'Fish', unit: 'g', shopSection: 'meat-fish', keepsDays: 0 },
      caller
    );
    expect(replay.puts.mock.calls[0]?.[2]).toMatchObject({ keepsDays: 0 });
  });

  it('create_ingredient retried with another keep time stored says the ID holds a different record', async () => {
    const saved = ingredient(newId, 'Rice', 'g', { version: 1, keepsDays: 5 });
    const result = await createIngredient(
      replaying([...stored, saved], () =>
        Promise.reject(new ApiError(409, 'already-exists', 'exists'))
      )
    ).run({ name: 'Rice', unit: 'g', shopSection: 'pantry', id: newId }, caller);
    expect(result.isError).toBe(true);
    expect(result.content[0]?.text).toMatch(/already holds a different record/);
  });

  it('update_ingredient sets a keep time, alone', async () => {
    const replay = replaying();
    const result = await updateIngredient(replay).run(
      { ingredientId: flour, keepsDays: 7 },
      caller
    );
    expect(result.isError).toBeUndefined();
    expect(replay.puts.mock.calls[0]?.[2]).toEqual({
      name: 'Flour',
      unit: 'g',
      shopSection: 'pantry',
      keepsDays: 7,
      deleted: false,
      version: 2
    });
    expect(body(result)).toMatchObject({ ingredient: { id: flour, keepsDays: 7 } });
  });

  it('update_ingredient’s null clears a keep time', async () => {
    const replay = replaying([ingredient(flour, 'Flour', 'g', { keepsDays: 3 })]);
    const result = await updateIngredient(replay).run(
      { ingredientId: flour, keepsDays: null },
      caller
    );
    expect(result.isError).toBeUndefined();
    expect(replay.puts.mock.calls[0]?.[2]).not.toHaveProperty('keepsDays');
    expect(body(result).ingredient).not.toHaveProperty('keepsDays');
  });

  it('update_ingredient without keepsDays keeps the stored one, and answers with it', async () => {
    const replay = replaying([ingredient(flour, 'Flour', 'g', { keepsDays: 3 })]);
    const result = await updateIngredient(replay).run({ ingredientId: flour, unit: 'kg' }, caller);
    expect(replay.puts.mock.calls[0]?.[2]).toMatchObject({ keepsDays: 3 });
    expect(body(result)).toMatchObject({ ingredient: { keepsDays: 3 } });
  });

  it.each([-1, 366, 2.5, '3', true])(
    'create_ingredient refuses a keepsDays of %j',
    async (keepsDays) => {
      const replay = replaying();
      const result = await createIngredient(replay).run(
        { name: 'Rice', unit: 'g', shopSection: 'pantry', keepsDays },
        caller
      );
      expect(result.isError).toBe(true);
      expect(result.content[0]?.text).toMatch(
        /keepsDays must be a whole number of days from 0 to 365/
      );
      expect(replay.puts).not.toHaveBeenCalled();
    }
  );

  it('create_ingredient refuses a null keepsDays: leave it out instead', async () => {
    const replay = replaying();
    const result = await createIngredient(replay).run(
      { name: 'Rice', unit: 'g', shopSection: 'pantry', keepsDays: null },
      caller
    );
    expect(result.isError).toBe(true);
    expect(result.content[0]?.text).toMatch(/keepsDays must be a whole number/);
  });

  it.each([-1, 366, 0.5, '3'])('update_ingredient refuses a keepsDays of %j', async (keepsDays) => {
    const replay = replaying();
    const result = await updateIngredient(replay).run({ ingredientId: flour, keepsDays }, caller);
    expect(result.isError).toBe(true);
    expect(result.content[0]?.text).toMatch(
      /keepsDays must be a whole number of days from 0 to 365, or null/
    );
    expect(replay.puts).not.toHaveBeenCalled();
  });

  it('update_ingredient’s nothing-to-change message names keepsDays', async () => {
    const result = await updateIngredient(replaying()).run({ ingredientId: flour }, caller);
    expect(result.content[0]?.text).toMatch(/keepsDays/);
  });
});
