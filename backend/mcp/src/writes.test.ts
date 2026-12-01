import { validate, version } from 'uuid';
import { describe, expect, it } from 'vitest';
import { ApiError, NetworkError } from '#lib/api/core.js';
import { ToolFailure, type ToolResult } from './results.js';
import {
  createOnce,
  createdResult,
  idArg,
  nameArg,
  newId,
  noteArg,
  quantityArg,
  uuidArg,
  writeErrorResult,
  writing
} from './writes.js';

const anId = '0193a000-0000-7000-8000-0000000000aa';

/** The failure `run` throws, or undefined. */
function failureOf(run: () => unknown): string | undefined {
  try {
    run();
  } catch (error) {
    if (error instanceof ToolFailure) return error.message;
    throw error;
  }
  return undefined;
}

describe('newId', () => {
  it('generates UUIDv7s, as the app’s sheets do', () => {
    const id = newId();
    expect(validate(id)).toBe(true);
    expect(version(id)).toBe(7);
    expect(newId()).not.toBe(id);
  });
});

describe('idArg', () => {
  it('uses a passed id as is', () => {
    expect(idArg({ id: anId })).toBe(anId);
  });

  it('generates a UUIDv7 when none is passed', () => {
    const id = idArg({});
    expect(version(id)).toBe(7);
  });

  it.each([['nope'], [''], [42], ['0193A000-0000-7000-8000-0000000000AA']])(
    'rejects %j as an id',
    (id) => {
      expect(failureOf(() => idArg({ id }))).toMatch(/id must be a UUID/);
    }
  );
});

describe('argument validation', () => {
  it.each([
    [1, undefined],
    [0.25, undefined],
    [0, /quantity must be a number over 0/],
    [-1, /quantity must be a number over 0/],
    [Number.NaN, /quantity must be a number over 0/],
    [Number.POSITIVE_INFINITY, /quantity must be a number over 0/],
    ['2', /quantity must be a number over 0/],
    [undefined, /quantity must be a number over 0/]
  ])('quantity %j: %s', (quantity, failure) => {
    const message = failureOf(() => quantityArg({ quantity }, 'quantity'));
    if (failure) expect(message).toMatch(failure);
    else expect(message).toBeUndefined();
  });

  it.each([
    ['Pancakes', undefined],
    ['  Pancakes  ', undefined],
    ['', /name must be a name of 1 to 100 characters/],
    ['   ', /name must be a name of 1 to 100 characters/],
    ['x'.repeat(101), /name must be a name of 1 to 100 characters/],
    [7, /name must be a name of 1 to 100 characters/],
    [undefined, /name must be a name of 1 to 100 characters/]
  ])('name %j: %s', (name, failure) => {
    const message = failureOf(() => nameArg({ name }, 'name'));
    if (failure) expect(message).toMatch(failure);
    else expect(message).toBeUndefined();
  });

  it('trims a name', () => {
    expect(nameArg({ name: '  Pancakes ' }, 'name')).toBe('Pancakes');
  });

  it.each([
    [anId, undefined],
    ['nope', /tripId must be a UUID/],
    [undefined, /tripId must be a UUID/]
  ])('a UUID argument %j: %s', (tripId, failure) => {
    const message = failureOf(() => uuidArg({ tripId }, 'tripId', 'a trip’s ID'));
    if (failure) expect(message).toMatch(failure);
    else expect(message).toBeUndefined();
  });

  it('takes an optional note, and rejects one that isn’t text or is too long', () => {
    expect(noteArg({})).toBeUndefined();
    expect(noteArg({ note: 'From home' })).toBe('From home');
    expect(failureOf(() => noteArg({ note: 3 }))).toMatch(/note/);
    expect(failureOf(() => noteArg({ note: 'x'.repeat(10001) }))).toMatch(/note/);
  });
});

describe('createOnce', () => {
  it('reports a write as created, with its ID', async () => {
    await expect(createOnce(anId, () => Promise.resolve({}))).resolves.toEqual({
      id: anId,
      created: true
    });
  });

  it('reports already-exists for that ID as success: a retry never writes twice', async () => {
    const write = () => Promise.reject(new ApiError(409, 'already-exists', 'exists'));
    await expect(createOnce(anId, write)).resolves.toEqual({ id: anId, created: false });
  });

  it.each([
    new ApiError(409, 'version-conflict', 'changed', { id: anId }),
    new ApiError(409, 'last-member', 'last'),
    new ApiError(400, 'validation', 'bad')
  ])('lets %s through as a failure', async (error) => {
    await expect(createOnce(anId, () => Promise.reject(error))).rejects.toBe(error);
  });

  it.each([new NetworkError(new Error('down')), new ApiError(503, 'internal', 'raw')])(
    'when %s leaves it unknown whether it saved, names the ID to retry with',
    async (error) => {
      const failure = await createOnce(anId, () => Promise.reject(error)).catch(
        (caught: unknown) => caught
      );
      expect(failure).toBeInstanceOf(ToolFailure);
      expect((failure as ToolFailure).message).toMatch(/may not have been saved/);
      expect((failure as ToolFailure).message).toContain(`id ${anId}`);
      expect((failure as ToolFailure).message).not.toContain('raw');
    }
  );
});

describe('createdResult', () => {
  it('returns the ID either way, and says when it was already saved', () => {
    const parse = (result: ToolResult) =>
      JSON.parse(result.content[0]?.text ?? '') as Record<string, unknown>;
    const fresh = parse(createdResult({ id: anId, created: true }));
    expect(fresh).toEqual({ id: anId, created: true });
    const again = parse(createdResult({ id: anId, created: false }));
    expect(again).toMatchObject({ id: anId, created: false });
    expect(again.note).toMatch(/already saved/);
  });
});

describe('writeErrorResult', () => {
  it('keeps a version conflict’s detail, and says to re-read and retry', () => {
    const result = writeErrorResult(new ApiError(409, 'version-conflict', 'version is stale'));
    expect(result.isError).toBe(true);
    expect(result.content[0]?.text).toMatch(/someone else changed/i);
    expect(result.content[0]?.text).toMatch(/re-read/i);
  });

  it('gives other conflicts their own wording, with the API’s message', () => {
    const result = writeErrorResult(new ApiError(409, 'last-member', 'can’t remove the last'));
    expect(result.isError).toBe(true);
    expect(result.content[0]?.text).toMatch(/conflicts/);
    expect(result.content[0]?.text).toContain('can’t remove the last');
  });

  it('passes a validation failure’s message on, so the model can fix its arguments', () => {
    const result = writeErrorResult(
      new ApiError(400, 'validation', 'a purchase takes its trip’s time')
    );
    expect(result.isError).toBe(true);
    expect(result.content[0]?.text).toContain('a purchase takes its trip’s time');
  });

  it('renders anything else as the reads do', () => {
    expect(writeErrorResult(new ApiError(500, 'internal', 'raw')).content[0]?.text).toMatch(
      /problem/
    );
    expect(writeErrorResult(new NetworkError(new Error('raw'))).content[0]?.text).toMatch(/reach/);
  });
});

describe('writing', () => {
  it('turns argument failures and API failures into tool errors', async () => {
    const bad = await writing(() => Promise.reject(new ToolFailure('quantity is wrong')));
    expect(bad).toMatchObject({ isError: true, content: [{ text: 'quantity is wrong' }] });
    const conflict = await writing(() =>
      Promise.reject(new ApiError(409, 'version-conflict', 'stale'))
    );
    expect(conflict.isError).toBe(true);
    expect(conflict.content[0]?.text).toMatch(/someone else changed/i);
  });

  it('lets anything else propagate', async () => {
    await expect(writing(() => Promise.reject(new TypeError('a bug')))).rejects.toThrow('a bug');
  });
});
