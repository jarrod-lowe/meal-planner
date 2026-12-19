import { version } from 'uuid';
import { describe, expect, it, vi } from 'vitest';
import { ApiError, type ApiClient } from '#lib/api/core.js';
import type { Replay } from './api.js';
import type { ToolResult } from './results.js';
import { factsBuilder } from '#lib/engine/test/facts-builder.js';
import {
  addStock,
  consumeStock,
  deleteStockChange,
  getStockChanges,
  recordPurchase,
  updateStockChange
} from './stock.js';

const caller = { sub: 'user-1', token: 'the-token' };
const holidayId = '0193a000-0000-7000-8000-000000000001';
const tripId = '0193a000-0000-7000-8000-000000000002';
const ingredientId = '0193a000-0000-7000-8000-000000000003';
const changeId = '0193a000-0000-7000-8000-0000000000cc';

// 2027-01-02T05:30Z is 18:30 in Auckland (NZDT, +13).
const clock = () => new Date('2027-01-02T05:30:00Z');

const exists = () => Promise.reject(new ApiError(409, 'already-exists', 'exists'));

const stamp = { version: 1, updatedAt: '2026-11-01T00:00:00Z', updatedBy: 'user-1' };
const storedPurchase = {
  id: changeId,
  kind: 'purchase',
  tripId,
  ingredientId,
  quantity: 2,
  ...stamp
};
const storedManual = {
  id: changeId,
  kind: 'add',
  ingredientId,
  quantity: 1.5,
  at: '2027-01-03T09:00',
  ...stamp
};

/** A catalogue with the ingredient in it. */
const catalogue = { ingredients: [{ id: ingredientId }], recipes: [] };

/** A GET of the catalogue, or of the holiday whose stock changes hold `stored`. */
const holding = (stored: object | undefined) => (path: unknown) =>
  Promise.resolve(
    path === '/catalogue'
      ? catalogue
      : {
          holiday: { id: holidayId, timeZone: 'Pacific/Auckland' },
          stockChanges: stored ? [stored] : []
        }
  );

/** A replay whose clients answer with `put` and `get`, recording each call. */
function replaying(
  put: (...args: unknown[]) => Promise<unknown> = () => Promise.resolve({}),
  get: (...args: unknown[]) => Promise<unknown> = holding(undefined)
) {
  const puts = vi.fn(put);
  const gets = vi.fn(get);
  const tokens: string[] = [];
  const replay: Replay = (token) => {
    tokens.push(token);
    return {
      get: gets,
      put: puts,
      del: () => Promise.reject(new Error('no'))
    } as never as ApiClient;
  };
  return Object.assign(replay, { puts, gets, tokens });
}

const body = (result: ToolResult) =>
  JSON.parse(result.content[0]?.text ?? '') as Record<string, unknown>;

describe('record_purchase', () => {
  const args = { holidayId, tripId, ingredientId, quantity: 2 };

  /**
   * A GET answering the holiday (with `known`'s trips, and `stored` among its
   * stock changes) and the catalogue (with `known`'s ingredients).
   */
  const reading =
    (stored?: object, known = { trips: [{ id: tripId }], ingredients: [{ id: ingredientId }] }) =>
    (path: unknown) =>
      Promise.resolve(
        path === '/catalogue'
          ? { ingredients: known.ingredients, recipes: [] }
          : {
              holiday: { id: holidayId, timeZone: 'Pacific/Auckland' },
              trips: known.trips,
              stockChanges: stored ? [stored] : []
            }
      );

  it('is a write that takes the trip, ingredient, quantity and an optional id', () => {
    const tool = recordPurchase(replaying());
    expect(tool.name).toBe('record_purchase');
    expect(tool.annotations).toMatchObject({ readOnlyHint: false });
    expect(Object.keys(tool.inputSchema.properties)).toEqual([
      'holidayId',
      'tripId',
      'ingredientId',
      'quantity',
      'id'
    ]);
    expect(tool.inputSchema.required).toEqual(['holidayId', 'tripId', 'ingredientId', 'quantity']);
  });

  it('creates a purchase with a new UUIDv7, version 0, the trip and no at or note', async () => {
    const replay = replaying(undefined, reading());
    const result = await recordPurchase(replay).run(args, caller);
    expect(result.isError).toBeUndefined();
    expect(replay.tokens).toEqual(['the-token']);
    expect(replay.gets).toHaveBeenCalledWith('/holidays/{holidayId}', { holidayId });
    expect(replay.gets).toHaveBeenCalledWith('/catalogue');
    expect(replay.puts).toHaveBeenCalledTimes(1);
    const [path, params, sent] = replay.puts.mock.calls[0] as [string, { id: string }, unknown];
    expect(path).toBe('/holidays/{holidayId}/stock-changes/{id}');
    expect(version(params.id)).toBe(7);
    expect(params).toEqual({ holidayId, id: params.id });
    expect(sent).toEqual({ kind: 'purchase', tripId, ingredientId, quantity: 2, version: 0 });
    expect(body(result)).toEqual({ id: params.id, created: true });
  });

  it('retries with the returned id: the same ID, and already-exists with a matching purchase is success', async () => {
    const replay = replaying(exists, reading({ ...storedPurchase, quantity: 2 + 1e-12 }));
    const result = await recordPurchase(replay).run({ ...args, id: changeId }, caller);
    expect(replay.puts).toHaveBeenCalledTimes(1);
    expect(replay.puts.mock.calls[0]?.[1]).toEqual({ holidayId, id: changeId });
    expect(replay.gets).toHaveBeenCalledWith('/holidays/{holidayId}', { holidayId });
    expect(result.isError).toBeUndefined();
    expect(body(result)).toMatchObject({ id: changeId, created: false });
  });

  it.each([
    ['another quantity', { ...storedPurchase, quantity: 3 }],
    ['another trip', { ...storedPurchase, tripId: ingredientId }],
    ['another ingredient', { ...storedPurchase, ingredientId: tripId }],
    ['a manual change', { ...storedManual, kind: 'add' }],
    ['nothing in this holiday', undefined]
  ])(
    'on already-exists with %s under the ID, says the ID holds a different record',
    async (_, stored) => {
      const replay = replaying(exists, reading(stored));
      const result = await recordPurchase(replay).run({ ...args, id: changeId }, caller);
      expect(result.isError).toBe(true);
      expect(result.content[0]?.text).toContain(changeId);
      expect(result.content[0]?.text).toMatch(/already holds a different record/);
    }
  );

  it('refuses a trip the holiday doesn’t have, as get_shopping_list does, and writes nothing', async () => {
    const otherTrip = '00000000-0000-0000-0000-000000000000';
    const replay = replaying(undefined, reading());
    const result = await recordPurchase(replay).run({ ...args, tripId: otherTrip }, caller);
    expect(result.isError).toBe(true);
    expect(result.content[0]?.text).toBe(
      `No such trip on this holiday: ${otherTrip}. get_trips lists the holiday’s trips.`
    );
    expect(replay.puts).not.toHaveBeenCalled();
  });

  it('refuses an ingredient the catalogue doesn’t have, and writes nothing', async () => {
    const replay = replaying(
      undefined,
      reading(undefined, { trips: [{ id: tripId }], ingredients: [] })
    );
    const result = await recordPurchase(replay).run(args, caller);
    expect(result.isError).toBe(true);
    expect(result.content[0]?.text).toBe(
      `No ingredient has the ID ${ingredientId}; search_catalogue finds ingredients.`
    );
    expect(replay.puts).not.toHaveBeenCalled();
  });

  it.each([[new ApiError(403, 'not-a-member', 'raw')], [new ApiError(404, 'not-found', 'raw')]])(
    'says no such holiday when reading it fails with %s, and writes nothing',
    async (error) => {
      const replay = replaying(undefined, (path) =>
        path === '/catalogue' ? reading()(path) : Promise.reject(error)
      );
      const result = await recordPurchase(replay).run(args, caller);
      expect(result.isError).toBe(true);
      expect(result.content[0]?.text).toMatch(/No such holiday/);
      expect(replay.puts).not.toHaveBeenCalled();
    }
  );

  it.each([
    [{ ...args, quantity: 0 }, /quantity/],
    [{ ...args, quantity: Number.NaN }, /quantity/],
    [{ ...args, tripId: 'nope' }, /tripId/],
    [{ ...args, ingredientId: undefined }, /ingredientId/],
    [{ ...args, holidayId: '' }, /holidayId/],
    [{ ...args, id: 'not-a-uuid' }, /id must be a UUID/]
  ])('rejects bad arguments before any write: %j', async (bad, text) => {
    const replay = replaying();
    const result = await recordPurchase(replay).run(bad, caller);
    expect(result.isError).toBe(true);
    expect(result.content[0]?.text).toMatch(text);
    expect(replay.puts).not.toHaveBeenCalled();
  });

  it.each([
    [new ApiError(403, 'not-a-member', 'raw'), /No such holiday/],
    [new ApiError(404, 'not-found', 'raw'), /No such holiday/],
    [new ApiError(400, 'validation', 'a purchase takes its trip’s time'), /trip’s time/],
    [new ApiError(409, 'version-conflict', 'stale'), /someone else changed/i]
  ])('renders %s from the write as a tool error', async (error, text) => {
    const result = await recordPurchase(replaying(() => Promise.reject(error), reading())).run(
      args,
      caller
    );
    expect(result.isError).toBe(true);
    expect(result.content[0]?.text).toMatch(text);
  });
});

describe.each([
  ['add_stock', addStock, 'add'],
  ['consume_stock', consumeStock, 'remove']
] as const)('%s', (name, make, kind) => {
  const args = { holidayId, ingredientId, quantity: 1.5 };

  it('is a write that takes the ingredient, quantity, and an optional time, note and id', () => {
    const tool = make(replaying(), clock);
    expect(tool.name).toBe(name);
    expect(tool.annotations).toMatchObject({ readOnlyHint: false });
    expect(Object.keys(tool.inputSchema.properties)).toEqual([
      'holidayId',
      'ingredientId',
      'quantity',
      'at',
      'note',
      'id'
    ]);
    expect(tool.inputSchema.required).toEqual(['holidayId', 'ingredientId', 'quantity']);
  });

  it(`sends a manual change of kind ${kind} at now in the holiday’s zone`, async () => {
    const replay = replaying();
    const result = await make(replay, clock).run(args, caller);
    expect(replay.gets).toHaveBeenCalledWith('/holidays/{holidayId}', { holidayId });
    expect(replay.gets).toHaveBeenCalledWith('/catalogue');
    const [path, params, sent] = replay.puts.mock.calls[0] as [string, { id: string }, unknown];
    expect(path).toBe('/holidays/{holidayId}/stock-changes/{id}');
    expect(version(params.id)).toBe(7);
    expect(sent).toEqual({ kind, ingredientId, quantity: 1.5, at: '2027-01-02T18:30', version: 0 });
    expect(body(result)).toEqual({ id: params.id, created: true, at: '2027-01-02T18:30' });
  });

  it('sends a given time and note as they are, reading only the catalogue', async () => {
    const replay = replaying();
    await make(replay, clock).run(
      { ...args, at: '2027-01-03T09:00', note: 'From home', id: changeId },
      caller
    );
    expect(replay.gets.mock.calls).toEqual([['/catalogue']]);
    expect(replay.puts).toHaveBeenCalledWith(
      '/holidays/{holidayId}/stock-changes/{id}',
      { holidayId, id: changeId },
      { kind, ingredientId, quantity: 1.5, at: '2027-01-03T09:00', note: 'From home', version: 0 }
    );
  });

  it('retries with the returned id: the same ID, and already-exists with a matching change is success', async () => {
    const replay = replaying(
      exists,
      holding({ ...storedManual, kind, quantity: 1.5, at: '2027-01-03T09:00' })
    );
    const result = await make(replay, clock).run(
      { ...args, at: '2027-01-03T09:00', id: changeId },
      caller
    );
    expect(replay.puts).toHaveBeenCalledTimes(1);
    expect(body(result)).toMatchObject({ id: changeId, created: false });
  });

  it.each([
    ['another time', { at: '2027-01-03T10:00' }],
    ['another quantity', { quantity: 2 }],
    ['another note', { note: 'Spoiled' }],
    ['the other kind', { kind: kind === 'add' ? 'remove' : 'add' }]
  ])(
    'on already-exists with %s under the ID, says the ID holds a different record',
    async (_, change) => {
      const replay = replaying(
        exists,
        holding({ ...storedManual, kind, quantity: 1.5, at: '2027-01-03T09:00', ...change })
      );
      const result = await make(replay, clock).run(
        { ...args, at: '2027-01-03T09:00', id: changeId },
        caller
      );
      expect(result.isError).toBe(true);
      expect(result.content[0]?.text).toMatch(/already holds a different record/);
    }
  );

  it('retries without at after the clock moves on: the stored time is the original, and that’s success', async () => {
    // The first call resolved now as 18:29; the retry's now is 18:30.
    const replay = replaying(
      exists,
      holding({ ...storedManual, kind, quantity: 1.5, at: '2027-01-02T18:29' })
    );
    const result = await make(replay, clock).run({ ...args, id: changeId }, caller);
    expect(replay.puts).toHaveBeenCalledTimes(1);
    expect(replay.puts.mock.calls[0]?.[2]).toMatchObject({ at: '2027-01-02T18:30' });
    expect(result.isError).toBeUndefined();
    expect(body(result)).toMatchObject({ id: changeId, created: false, at: '2027-01-02T18:29' });
  });

  it('retried without at, still refuses an ID holding a different change', async () => {
    const replay = replaying(
      exists,
      holding({ ...storedManual, kind, quantity: 2, at: '2027-01-02T18:29' })
    );
    const result = await make(replay, clock).run({ ...args, id: changeId }, caller);
    expect(result.isError).toBe(true);
    expect(result.content[0]?.text).toMatch(/already holds a different record/);
  });

  it('retried with at, still refuses a change stored at another time', async () => {
    const replay = replaying(
      exists,
      holding({ ...storedManual, kind, quantity: 1.5, at: '2027-01-02T18:29' })
    );
    const result = await make(replay, clock).run(
      { ...args, at: '2027-01-02T18:30', id: changeId },
      caller
    );
    expect(result.isError).toBe(true);
    expect(result.content[0]?.text).toMatch(/already holds a different record/);
  });

  it('when the outcome is unknown, names the id and the resolved at to retry with', async () => {
    const replay = replaying(() => Promise.reject(new ApiError(503, 'internal', 'raw')));
    const result = await make(replay, clock).run({ ...args, id: changeId }, caller);
    expect(result.isError).toBe(true);
    expect(result.content[0]?.text).toMatch(/may not have been saved/);
    expect(result.content[0]?.text).toContain(`id ${changeId} and at 2027-01-02T18:30`);
  });

  it('counts an empty note and no note as the same, as the API stores them', async () => {
    const replay = replaying(
      exists,
      holding({ ...storedManual, kind, quantity: 1.5, at: '2027-01-03T09:00' })
    );
    const result = await make(replay, clock).run(
      { ...args, at: '2027-01-03T09:00', note: '', id: changeId },
      caller
    );
    expect(result.isError).toBeUndefined();
  });

  it.each([
    [{ ...args, quantity: -1 }, /quantity/],
    [{ ...args, at: 'tomorrow' }, /at must be/],
    [{ ...args, note: 5 }, /note/],
    [{ ...args, id: 'x' }, /id must be a UUID/]
  ])('rejects bad arguments before anything is sent: %j', async (bad, text) => {
    const replay = replaying();
    const result = await make(replay, clock).run(bad, caller);
    expect(result.isError).toBe(true);
    expect(result.content[0]?.text).toMatch(text);
    expect(replay.gets).not.toHaveBeenCalled();
    expect(replay.puts).not.toHaveBeenCalled();
  });

  it('says an unknown holiday is no such holiday', async () => {
    const replay = replaying(undefined, (path) =>
      path === '/catalogue'
        ? Promise.resolve(catalogue)
        : Promise.reject(new ApiError(404, 'not-found', 'raw'))
    );
    const result = await make(replay, clock).run(args, caller);
    expect(result.isError).toBe(true);
    expect(result.content[0]?.text).toMatch(/No such holiday/);
    expect(replay.puts).not.toHaveBeenCalled();
  });

  it.each([
    ['now', {}],
    ['a given time', { at: '2027-01-03T09:00' }]
  ])(
    'at %s, refuses an ingredient the catalogue doesn’t have, and writes nothing',
    async (_, extra) => {
      const replay = replaying(undefined, (path) =>
        path === '/catalogue'
          ? Promise.resolve({ ingredients: [], recipes: [] })
          : holding(undefined)(path)
      );
      const result = await make(replay, clock).run({ ...args, ...extra }, caller);
      expect(result.isError).toBe(true);
      expect(result.content[0]?.text).toBe(
        `No ingredient has the ID ${ingredientId}; search_catalogue finds ingredients.`
      );
      expect(replay.puts).not.toHaveBeenCalled();
    }
  );

  it('renders membership and validation failures as tool errors', async () => {
    const at = '2027-01-03T09:00';
    const member = await make(
      replaying(() => Promise.reject(new ApiError(403, 'not-a-member', 'raw'))),
      clock
    ).run({ ...args, at }, caller);
    expect(member).toMatchObject({ isError: true });
    expect(member.content[0]?.text).toMatch(/No such holiday/);
    const invalid = await make(
      replaying(() => Promise.reject(new ApiError(400, 'validation', 'at is not a real time'))),
      clock
    ).run({ ...args, at }, caller);
    expect(invalid).toMatchObject({ isError: true });
    expect(invalid.content[0]?.text).toContain('at is not a real time');
  });
});

/**
 * Flour and milk; the Big shop on the 2nd and the Corner dairy on the 4th.
 * Milk bought on both trips, flour added on the 3rd with a note and removed on
 * the 1st, and a purchase whose trip was deleted.
 */
function stockHoliday() {
  const b = factsBuilder({ startDate: '2027-01-01', endDate: '2027-01-07' });
  const flour = b.ingredient('Flour', 'g');
  const milk = b.ingredient('Milk', 'ml', 'dairy');
  const bigShop = b.trip('Big shop', '2027-01-02T10:00');
  const corner = b.trip('Corner dairy', '2027-01-04T09:00', ['dairy']);
  const cornerMilk = b.purchase(corner.id, milk, 500);
  const added = b.add(flour, 1000, '2027-01-03T09:00', { note: 'Brought from home' });
  const bigMilk = b.purchase(bigShop.id, milk, 2000);
  const removed = b.remove(flour, 250, '2027-01-01T18:00');
  const orphan = b.purchase(b.id(), flour, 100);
  const built = b.build();
  return {
    ...built,
    holidayId: built.facts.holiday.id,
    flour,
    milk,
    bigShop,
    corner,
    changes: { cornerMilk, added, bigMilk, removed, orphan },
    unknown: b.id()
  };
}

type StockSample = ReturnType<typeof stockHoliday>;

/** Adds a not getting mark to the sample's stock changes; returns it. */
function markNotGetting(
  sample: StockSample,
  tripId: string,
  ingredientId: string,
  id = sample.unknown.replace(/.{12}$/, '0000000000aa')
) {
  const mark = {
    id,
    kind: 'notGetting' as const,
    tripId,
    ingredientId,
    version: 1,
    updatedAt: '2027-01-01T00:00:00Z',
    updatedBy: 'test-user'
  };
  sample.facts.stockChanges.push(mark);
  return mark;
}

/** A replay serving the sample's holiday and catalogue, recording PUTs and DELETEs. */
function serving(
  sample: StockSample,
  put: (path: string, params: { id: string }, body: unknown) => Promise<unknown> = (
    _path,
    params,
    sent
  ) =>
    Promise.resolve({
      id: params.id,
      ...(sent as object),
      version: (sent as { version: number }).version + 1,
      updatedAt: '2027-01-05T00:00:00Z',
      updatedBy: 'user-1'
    })
) {
  const puts = vi.fn(put);
  const dels = vi.fn(() => Promise.resolve());
  const gets = vi.fn((path: string, params?: { holidayId?: string }) => {
    if (path === '/catalogue') return Promise.resolve(sample.catalogue);
    if (path === '/holidays/{holidayId}' && params?.holidayId === sample.holidayId) {
      return Promise.resolve(sample.facts);
    }
    return Promise.reject(new ApiError(404, 'not-found', 'raw'));
  });
  const replay: Replay = () => ({ get: gets, put: puts, del: dels }) as never as ApiClient;
  return Object.assign(replay, { puts, gets, dels });
}

const errorText = (result: ToolResult) => {
  expect(result.isError).toBe(true);
  return result.content[0]?.text ?? '';
};

describe('get_stock_changes', () => {
  const tool = (sample: StockSample) => getStockChanges(serving(sample));

  it('is read-only, taking the holiday and optional ingredient and trip filters', () => {
    const t = tool(stockHoliday());
    expect(t.name).toBe('get_stock_changes');
    expect(t.annotations).toMatchObject({ readOnlyHint: true });
    expect(Object.keys(t.inputSchema.properties)).toEqual(['holidayId', 'ingredientId', 'tripId']);
    expect(t.inputSchema.required).toEqual(['holidayId']);
  });

  it('lists manual changes and purchases by time, a purchase at its trip’s, with both kinds’ fields', async () => {
    const sample = stockHoliday();
    const { added, removed, bigMilk, cornerMilk, orphan } = sample.changes;
    const result = await tool(sample).run({ holidayId: sample.holidayId }, caller);
    expect(body(result)).toEqual({
      stockChanges: [
        {
          id: removed.id,
          kind: 'remove',
          ingredientId: sample.flour,
          ingredient: 'Flour',
          quantity: 250,
          unit: 'g',
          at: '2027-01-01T18:00'
        },
        {
          id: bigMilk.id,
          kind: 'purchase',
          ingredientId: sample.milk,
          ingredient: 'Milk',
          quantity: 2000,
          unit: 'ml',
          tripId: sample.bigShop.id,
          trip: 'Big shop',
          at: '2027-01-02T10:00'
        },
        {
          id: added.id,
          kind: 'add',
          ingredientId: sample.flour,
          ingredient: 'Flour',
          quantity: 1000,
          unit: 'g',
          at: '2027-01-03T09:00',
          note: 'Brought from home'
        },
        {
          id: cornerMilk.id,
          kind: 'purchase',
          ingredientId: sample.milk,
          ingredient: 'Milk',
          quantity: 500,
          unit: 'ml',
          tripId: sample.corner.id,
          trip: 'Corner dairy',
          at: '2027-01-04T09:00'
        },
        {
          id: orphan.id,
          kind: 'purchase',
          ingredientId: sample.flour,
          ingredient: 'Flour',
          quantity: 100,
          unit: 'g',
          tripId: orphan.tripId,
          trip: null,
          at: null
        }
      ]
    });
  });

  it('keeps only one ingredient’s changes', async () => {
    const sample = stockHoliday();
    const result = await tool(sample).run(
      { holidayId: sample.holidayId, ingredientId: sample.milk },
      caller
    );
    expect((body(result).stockChanges as { id: string }[]).map((change) => change.id)).toEqual([
      sample.changes.bigMilk.id,
      sample.changes.cornerMilk.id
    ]);
  });

  it('keeps only one trip’s purchases', async () => {
    const sample = stockHoliday();
    const result = await tool(sample).run(
      { holidayId: sample.holidayId, tripId: sample.corner.id },
      caller
    );
    expect((body(result).stockChanges as { id: string }[]).map((change) => change.id)).toEqual([
      sample.changes.cornerMilk.id
    ]);
  });

  it('lists a not getting mark as its own kind, at its trip’s time, with no quantity', async () => {
    const sample = stockHoliday();
    // The lowest ID, so only the kind puts the mark after a manual change at the same time.
    const mark = markNotGetting(
      sample,
      sample.corner.id,
      sample.flour,
      '00000000-0000-7000-8000-000000000000'
    );
    const sameTime = { ...sample.changes.added, id: sample.unknown, at: '2027-01-04T09:00' };
    sample.facts.stockChanges.push(sameTime);
    const result = await tool(sample).run({ holidayId: sample.holidayId }, caller);
    const listed = body(result).stockChanges as { id: string }[];
    expect(listed.map((change) => change.id)).toEqual([
      sample.changes.removed.id,
      sample.changes.bigMilk.id,
      sample.changes.added.id,
      sameTime.id,
      mark.id,
      sample.changes.cornerMilk.id,
      sample.changes.orphan.id
    ]);
    expect(listed[4]).toEqual({
      id: mark.id,
      kind: 'notGetting',
      ingredientId: sample.flour,
      ingredient: 'Flour',
      unit: 'g',
      tripId: sample.corner.id,
      trip: 'Corner dairy',
      at: '2027-01-04T09:00'
    });
  });

  it('lists a mark whose trip was deleted with trip and at null, last', async () => {
    const sample = stockHoliday();
    const gone = sample.unknown.replace(/.{12}$/, '0000000000bb');
    const mark = markNotGetting(sample, gone, sample.milk);
    const result = await tool(sample).run(
      { holidayId: sample.holidayId, ingredientId: sample.milk },
      caller
    );
    expect(body(result).stockChanges).toEqual([
      expect.objectContaining({ id: sample.changes.bigMilk.id }),
      expect.objectContaining({ id: sample.changes.cornerMilk.id }),
      expect.objectContaining({
        id: mark.id,
        kind: 'notGetting',
        tripId: gone,
        trip: null,
        at: null
      })
    ]);
  });

  it('keeps one trip’s marks alongside its purchases', async () => {
    const sample = stockHoliday();
    const mark = markNotGetting(sample, sample.corner.id, sample.flour);
    markNotGetting(
      sample,
      sample.bigShop.id,
      sample.flour,
      sample.unknown.replace(/.{12}$/, '0000000000ab')
    );
    const result = await tool(sample).run(
      { holidayId: sample.holidayId, tripId: sample.corner.id },
      caller
    );
    expect(
      (body(result).stockChanges as { id: string }[]).map((change) => change.id).sort()
    ).toEqual([sample.changes.cornerMilk.id, mark.id].sort());
  });

  it('names an ingredient that’s gone from the catalogue as unknown', async () => {
    const sample = stockHoliday();
    sample.catalogue.ingredients = sample.catalogue.ingredients.filter(
      (each) => each.id !== sample.milk
    );
    const result = await tool(sample).run(
      { holidayId: sample.holidayId, tripId: sample.corner.id },
      caller
    );
    expect(body(result).stockChanges).toMatchObject([
      { ingredientId: sample.milk, ingredient: 'An ingredient', unit: '' }
    ]);
  });

  it('asks for UUIDs before fetching anything, and says an unknown holiday is no such holiday', async () => {
    const sample = stockHoliday();
    const replay = serving(sample);
    for (const args of [
      {},
      { holidayId: 'nope' },
      { holidayId: sample.holidayId, ingredientId: 'flour' },
      { holidayId: sample.holidayId, tripId: 'shop' }
    ]) {
      expect(errorText(await getStockChanges(replay).run(args, caller))).toMatch(/UUID/);
    }
    expect(replay.gets).not.toHaveBeenCalled();
    const result = await getStockChanges(replay).run({ holidayId: sample.unknown }, caller);
    expect(errorText(result)).toMatch(/No such holiday/);
  });
});

describe('update_stock_change', () => {
  const run = (replay: Replay, args: Record<string, unknown>) =>
    updateStockChange(replay).run(args, caller);

  it('is a write taking the change and the fields to change', () => {
    const t = updateStockChange(serving(stockHoliday()));
    expect(t.name).toBe('update_stock_change');
    expect(t.annotations).toMatchObject({ readOnlyHint: false, destructiveHint: true });
    expect(Object.keys(t.inputSchema.properties)).toEqual([
      'holidayId',
      'stockChangeId',
      'quantity',
      'at',
      'note'
    ]);
    expect(t.inputSchema.required).toEqual(['holidayId', 'stockChangeId']);
  });

  it('changes a purchase’s quantity, keeping its kind, trip and ingredient, under its version', async () => {
    const sample = stockHoliday();
    const { bigMilk } = sample.changes;
    bigMilk.version = 4;
    const replay = serving(sample);
    const result = await run(replay, {
      holidayId: sample.holidayId,
      stockChangeId: bigMilk.id,
      quantity: 1500
    });
    expect(replay.puts).toHaveBeenCalledWith(
      '/holidays/{holidayId}/stock-changes/{id}',
      { holidayId: sample.holidayId, id: bigMilk.id },
      {
        kind: 'purchase',
        tripId: sample.bigShop.id,
        ingredientId: sample.milk,
        quantity: 1500,
        version: 4
      }
    );
    expect(body(result)).toEqual({
      stockChange: {
        id: bigMilk.id,
        kind: 'purchase',
        ingredientId: sample.milk,
        ingredient: 'Milk',
        quantity: 1500,
        unit: 'ml',
        tripId: sample.bigShop.id,
        trip: 'Big shop',
        at: '2027-01-02T10:00'
      }
    });
  });

  it('changes a manual change’s quantity, keeping its time and note', async () => {
    const sample = stockHoliday();
    const { added } = sample.changes;
    const replay = serving(sample);
    await run(replay, { holidayId: sample.holidayId, stockChangeId: added.id, quantity: 750 });
    expect(replay.puts.mock.calls[0]?.[2]).toEqual({
      kind: 'add',
      ingredientId: sample.flour,
      quantity: 750,
      at: '2027-01-03T09:00',
      note: 'Brought from home',
      version: 1
    });
  });

  it('changes a manual change’s time and note, keeping its quantity', async () => {
    const sample = stockHoliday();
    const { removed } = sample.changes;
    const replay = serving(sample);
    const result = await run(replay, {
      holidayId: sample.holidayId,
      stockChangeId: removed.id,
      at: '2027-01-02T07:30',
      note: '  Spilt  '
    });
    expect(replay.puts.mock.calls[0]?.[2]).toEqual({
      kind: 'remove',
      ingredientId: sample.flour,
      quantity: 250,
      at: '2027-01-02T07:30',
      note: 'Spilt',
      version: 1
    });
    expect(body(result).stockChange).toMatchObject({ at: '2027-01-02T07:30', note: 'Spilt' });
  });

  it('clears a note given as ""', async () => {
    const sample = stockHoliday();
    const { added } = sample.changes;
    const replay = serving(sample);
    const result = await run(replay, {
      holidayId: sample.holidayId,
      stockChangeId: added.id,
      note: ''
    });
    expect(replay.puts.mock.calls[0]?.[2]).toMatchObject({ note: '' });
    expect(body(result).stockChange).not.toHaveProperty('note');
  });

  it.each([
    ['at', { at: '2027-01-03T10:00' }],
    ['note', { note: 'Fresh' }]
  ])('refuses %s on a purchase with nothing sent', async (_name, extra) => {
    const sample = stockHoliday();
    const replay = serving(sample);
    const text = errorText(
      await run(replay, {
        holidayId: sample.holidayId,
        stockChangeId: sample.changes.bigMilk.id,
        ...extra
      })
    );
    expect(text).toMatch(/purchase/);
    expect(text).toMatch(/trip’s time/);
    expect(replay.puts).not.toHaveBeenCalled();
  });

  it('refuses a not getting mark with nothing sent, pointing at delete_stock_change', async () => {
    const sample = stockHoliday();
    const mark = markNotGetting(sample, sample.corner.id, sample.flour);
    const replay = serving(sample);
    const text = errorText(
      await run(replay, { holidayId: sample.holidayId, stockChangeId: mark.id, quantity: 1 })
    );
    expect(text).toMatch(/delete_stock_change/);
    expect(replay.puts).not.toHaveBeenCalled();
  });

  it('refuses an unknown stock change with nothing sent, naming get_stock_changes', async () => {
    const sample = stockHoliday();
    const replay = serving(sample);
    const text = errorText(
      await run(replay, { holidayId: sample.holidayId, stockChangeId: sample.unknown, quantity: 1 })
    );
    expect(text).toContain(sample.unknown);
    expect(text).toMatch(/get_stock_changes/);
    expect(replay.puts).not.toHaveBeenCalled();
  });

  it.each([
    ['nothing to change', {}, /Nothing to change/],
    ['a quantity of 0', { quantity: 0 }, /quantity must be a number over 0/],
    ['a bad time', { at: '3 Jan' }, /at must be a holiday-local time/],
    ['a note that isn’t text', { note: 3 }, /note must be text/]
  ])('refuses %s before reading anything', async (_name, extra, message) => {
    const sample = stockHoliday();
    const replay = serving(sample);
    const text = errorText(
      await run(replay, {
        holidayId: sample.holidayId,
        stockChangeId: sample.changes.added.id,
        ...extra
      })
    );
    expect(text).toMatch(message);
    expect(replay.gets).not.toHaveBeenCalled();
  });

  it('says an unknown holiday is no such holiday', async () => {
    const sample = stockHoliday();
    const text = errorText(
      await run(serving(sample), {
        holidayId: sample.unknown,
        stockChangeId: sample.changes.added.id,
        quantity: 1
      })
    );
    expect(text).toMatch(/No such holiday/);
  });

  it('on a version conflict says nothing was saved and to call it again, without retrying', async () => {
    const sample = stockHoliday();
    const replay = serving(sample, () =>
      Promise.reject(new ApiError(409, 'version-conflict', 'stale'))
    );
    const text = errorText(
      await run(replay, {
        holidayId: sample.holidayId,
        stockChangeId: sample.changes.added.id,
        quantity: 2
      })
    );
    expect(text).toMatch(/someone else changed this stock change/i);
    expect(text).toMatch(/nothing was saved/);
    expect(text).toMatch(/update_stock_change again/);
    expect(replay.puts).toHaveBeenCalledTimes(1);
  });
});

describe('delete_stock_change', () => {
  const run = (replay: Replay, args: Record<string, unknown>) =>
    deleteStockChange(replay).run(args, caller);

  it('is destructive, taking the change', () => {
    const t = deleteStockChange(serving(stockHoliday()));
    expect(t.name).toBe('delete_stock_change');
    expect(t.annotations).toMatchObject({ readOnlyHint: false, destructiveHint: true });
    expect(Object.keys(t.inputSchema.properties)).toEqual(['holidayId', 'stockChangeId']);
    expect(t.inputSchema.required).toEqual(['holidayId', 'stockChangeId']);
  });

  it('deletes a purchase, answering with what record_purchase needs to make it again', async () => {
    const sample = stockHoliday();
    const { bigMilk } = sample.changes;
    const replay = serving(sample);
    const result = await run(replay, { holidayId: sample.holidayId, stockChangeId: bigMilk.id });
    expect(replay.dels).toHaveBeenCalledWith('/holidays/{holidayId}/stock-changes/{id}', {
      holidayId: sample.holidayId,
      id: bigMilk.id
    });
    expect(body(result)).toEqual({
      deleted: {
        id: bigMilk.id,
        kind: 'purchase',
        ingredientId: sample.milk,
        ingredient: 'Milk',
        quantity: 2000,
        unit: 'ml',
        tripId: sample.bigShop.id,
        trip: 'Big shop',
        at: '2027-01-02T10:00'
      }
    });
  });

  it('deletes a not getting mark, answering with its trip and no quantity', async () => {
    const sample = stockHoliday();
    const mark = markNotGetting(sample, sample.corner.id, sample.flour);
    const replay = serving(sample);
    const result = await run(replay, { holidayId: sample.holidayId, stockChangeId: mark.id });
    expect(replay.dels).toHaveBeenCalledWith('/holidays/{holidayId}/stock-changes/{id}', {
      holidayId: sample.holidayId,
      id: mark.id
    });
    expect(body(result)).toEqual({
      deleted: {
        id: mark.id,
        kind: 'notGetting',
        ingredientId: sample.flour,
        ingredient: 'Flour',
        unit: 'g',
        tripId: sample.corner.id,
        trip: 'Corner dairy',
        at: '2027-01-04T09:00'
      }
    });
  });

  it('deletes a manual change, answering with its time and note', async () => {
    const sample = stockHoliday();
    const { added } = sample.changes;
    const replay = serving(sample);
    const result = await run(replay, { holidayId: sample.holidayId, stockChangeId: added.id });
    expect(replay.dels).toHaveBeenCalledTimes(1);
    expect(body(result).deleted).toEqual({
      id: added.id,
      kind: 'add',
      ingredientId: sample.flour,
      ingredient: 'Flour',
      quantity: 1000,
      unit: 'g',
      at: '2027-01-03T09:00',
      note: 'Brought from home'
    });
  });

  it('refuses an unknown stock change with nothing sent, naming get_stock_changes', async () => {
    const sample = stockHoliday();
    const replay = serving(sample);
    const text = errorText(
      await run(replay, { holidayId: sample.holidayId, stockChangeId: sample.unknown })
    );
    expect(text).toContain(sample.unknown);
    expect(text).toMatch(/get_stock_changes/);
    expect(replay.dels).not.toHaveBeenCalled();
  });

  it('asks for UUIDs before reading, and says an unknown holiday is no such holiday', async () => {
    const sample = stockHoliday();
    const replay = serving(sample);
    expect(
      errorText(await run(replay, { holidayId: sample.holidayId, stockChangeId: 'x' }))
    ).toMatch(/stockChangeId must be a UUID/);
    expect(replay.gets).not.toHaveBeenCalled();
    expect(
      errorText(
        await run(replay, { holidayId: sample.unknown, stockChangeId: sample.changes.added.id })
      )
    ).toMatch(/No such holiday/);
    expect(replay.dels).not.toHaveBeenCalled();
  });
});
