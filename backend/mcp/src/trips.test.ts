import { describe, expect, it, vi } from 'vitest';
import { ApiError, NetworkError, type ApiClient } from '#lib/api/core.js';
import type { components } from '#lib/api/types.js';
import { factsBuilder } from '#lib/engine/test/facts-builder.js';
import type { Replay } from './api.js';
import type { ToolResult } from './results.js';
import { createTrip, deleteTrip, updateTrip } from './trips.js';

type Schemas = components['schemas'];

const caller = { sub: 'user-1', token: 'the-token' };
const stamp = { updatedAt: '2026-11-01T00:00:00Z', updatedBy: 'user-1' };
const clock = () => new Date('2026-12-01T00:00:00Z');

/**
 * Pancakes (flour from the pantry, milk from dairy) for breakfast on the
 * 3rd; the Big shop on the 2nd covers every section, so both are on its
 * list. The Corner dairy trip is done. With `purchased`, a litre of milk is
 * recorded on the Big shop.
 */
function sampleHoliday({ purchased = false } = {}) {
  const b = factsBuilder({ startDate: '2027-01-01', endDate: '2027-01-07' });
  const [ann, bob] = b.attendees('Ann', 'Bob');
  const flour = b.ingredient('Flour', 'g', 'pantry');
  const milk = b.ingredient('Milk', 'ml', 'dairy');
  const pancakes = b.recipe('Pancakes', 2, [
    [flour, 200],
    [milk, 300]
  ]);
  b.meal({ slot: 'breakfast', at: '2027-01-03T08:00', recipe: pancakes, eaters: [ann, bob] });
  const bigShop = b.trip('Big shop', '2027-01-02T10:00');
  const corner = b.trip('Corner dairy', '2027-01-01T09:00', ['dairy'], { status: 'done' });
  if (purchased) b.purchase(bigShop.id, milk, 1000);
  const built = b.build();
  return { ...built, holidayId: built.facts.holiday.id, bigShop, corner, unknown: b.id() };
}

type Sample = ReturnType<typeof sampleHoliday>;

/** A replay serving the sample's holiday and catalogue, whose PUTs answer with `put`. */
function replaying(
  sample: Sample,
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
    }),
  del: (path: string, params: { id: string }) => Promise<void> = () => Promise.resolve()
) {
  const puts = vi.fn(put);
  const dels = vi.fn(del);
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

const body = (result: ToolResult) => {
  expect(result.isError, result.content[0]?.text).toBeUndefined();
  return JSON.parse(result.content[0]?.text ?? '') as Record<string, unknown>;
};

const errorText = (result: ToolResult) => {
  expect(result.isError).toBe(true);
  return result.content[0]?.text ?? '';
};

const allSections: Schemas['ShopSection'][] = [
  'produce',
  'bakery',
  'meat-fish',
  'dairy',
  'chilled',
  'frozen',
  'pantry',
  'drinks',
  'household',
  'corner-shop',
  'other'
];

describe('update_trip', () => {
  it('is a write taking the trip and the fields to change', () => {
    const tool = updateTrip(replaying(sampleHoliday()), clock);
    expect(tool.name).toBe('update_trip');
    expect(tool.annotations).toMatchObject({ readOnlyHint: false, destructiveHint: true });
    expect(tool.inputSchema.required).toEqual(['holidayId', 'tripId']);
    expect(Object.keys(tool.inputSchema.properties)).toEqual([
      'holidayId',
      'tripId',
      'name',
      'at',
      'sections'
    ]);
  });

  const stored = { name: 'Big shop', at: '2027-01-02T10:00', sections: allSections };

  it.each([
    ['name', { name: ' Supermarket ' }, { name: 'Supermarket' }],
    ['at', { at: '2027-01-01T16:00' }, { at: '2027-01-01T16:00' }],
    [
      'sections, in the shop’s order',
      { sections: ['pantry', 'dairy', 'produce', 'dairy'] },
      { sections: ['produce', 'dairy', 'pantry'] }
    ]
  ])(
    'patches %s alone, sending the stored rest, still planned, under the version it read',
    async (_, change, fields) => {
      const sample = sampleHoliday();
      const replay = replaying(sample);
      const result = await updateTrip(replay, clock).run(
        { holidayId: sample.holidayId, tripId: sample.bigShop.id, ...change },
        caller
      );
      body(result);
      expect(replay.puts).toHaveBeenCalledTimes(1);
      expect(replay.puts).toHaveBeenCalledWith(
        '/holidays/{holidayId}/trips/{id}',
        { holidayId: sample.holidayId, id: sample.bigShop.id },
        { ...stored, ...fields, status: 'planned', version: 1 }
      );
    }
  );

  it.each<[string, { name?: string; at?: string; sections?: string[] }, number]>([
    ['unchanged', { name: 'Big shop' }, 2],
    ['moved after the meal', { at: '2027-01-04T10:00' }, 0],
    ['down to the dairy', { sections: ['dairy'] }, 1]
  ])('answers with the trip as get_trips shows it, with its list %s', async (_, change, items) => {
    const sample = sampleHoliday();
    const replay = replaying(sample);
    const result = await updateTrip(replay, clock).run(
      { holidayId: sample.holidayId, tripId: sample.bigShop.id, ...change },
      caller
    );
    expect(body(result)).toEqual({
      trip: {
        id: sample.bigShop.id,
        name: 'Big shop',
        at: change.at ?? '2027-01-02T10:00',
        sections: change.sections ? 'Dairy' : 'All sections',
        status: 'planned',
        notFinished: false,
        items
      }
    });
  });

  it.each([
    ['a blank name', { name: '  ' }, /name must be/],
    ['a bad at', { at: '2027-01-02 10:00' }, /at must be a holiday-local time/],
    ['an empty section list', { sections: [] }, /sections must be/],
    ['an unknown section', { sections: ['dairy', 'deli'] }, /sections must be/],
    ['sections that aren’t a list', { sections: 'dairy' }, /sections must be/],
    ['an empty patch', {}, /Nothing to change/]
  ])('refuses %s before reading anything', async (_, change, message) => {
    const sample = sampleHoliday();
    const replay = replaying(sample);
    const result = await updateTrip(replay, clock).run(
      { holidayId: sample.holidayId, tripId: sample.bigShop.id, ...change },
      caller
    );
    expect(errorText(result)).toMatch(message);
    expect(replay.gets).not.toHaveBeenCalled();
    expect(replay.puts).not.toHaveBeenCalled();
  });

  it('refuses an unknown trip, naming get_trips', async () => {
    const sample = sampleHoliday();
    const replay = replaying(sample);
    const result = await updateTrip(replay, clock).run(
      { holidayId: sample.holidayId, tripId: sample.unknown, name: 'Shop' },
      caller
    );
    expect(errorText(result)).toMatch(/No such trip on this holiday.*get_trips/);
    expect(replay.puts).not.toHaveBeenCalled();
  });

  it('refuses a done trip, pointing at the app', async () => {
    const sample = sampleHoliday();
    const replay = replaying(sample);
    const result = await updateTrip(replay, clock).run(
      { holidayId: sample.holidayId, tripId: sample.corner.id, at: '2027-01-01T10:00' },
      caller
    );
    const text = errorText(result);
    expect(text).toMatch(/Corner dairy is done/);
    expect(text).toMatch(/app/);
    expect(replay.puts).not.toHaveBeenCalled();
  });

  it('says an unknown holiday is no such holiday', async () => {
    const sample = sampleHoliday();
    const replay = replaying(sample);
    const result = await updateTrip(replay, clock).run(
      { holidayId: sample.unknown, tripId: sample.bigShop.id, name: 'Shop' },
      caller
    );
    expect(errorText(result)).toMatch(/No such holiday/);
  });

  it('on a version conflict says nothing was saved and to call it again, without retrying', async () => {
    const sample = sampleHoliday();
    const replay = replaying(sample, () =>
      Promise.reject(new ApiError(409, 'version-conflict', 'stale'))
    );
    const result = await updateTrip(replay, clock).run(
      { holidayId: sample.holidayId, tripId: sample.bigShop.id, name: 'Shop' },
      caller
    );
    const text = errorText(result);
    expect(text).toMatch(/someone else changed this trip/i);
    expect(text).toMatch(/nothing was saved/);
    expect(text).toMatch(/update_trip again/);
    expect(replay.puts).toHaveBeenCalledTimes(1);
  });

  it('passes the API’s 400 reason on', async () => {
    const sample = sampleHoliday();
    const replay = replaying(sample, () =>
      Promise.reject(new ApiError(400, 'validation', 'at must be within the holiday'))
    );
    const result = await updateTrip(replay, clock).run(
      { holidayId: sample.holidayId, tripId: sample.bigShop.id, at: '2027-02-01T10:00' },
      caller
    );
    expect(errorText(result)).toMatch(/at must be within the holiday/);
  });
});

describe('create_trip', () => {
  const tripId = '0193b000-0000-7000-8000-000000000001';

  it('is a create taking a name, a time, and optionally sections and an id', () => {
    const tool = createTrip(replaying(sampleHoliday()), clock);
    expect(tool.name).toBe('create_trip');
    expect(tool.annotations).toMatchObject({ readOnlyHint: false, destructiveHint: false });
    expect(tool.inputSchema.required).toEqual(['holidayId', 'name', 'at']);
    expect(Object.keys(tool.inputSchema.properties)).toEqual([
      'holidayId',
      'name',
      'at',
      'sections',
      'id'
    ]);
  });

  it('sends a planned trip covering every section by default, with version 0', async () => {
    const sample = sampleHoliday();
    const replay = replaying(sample);
    const result = await createTrip(replay, clock).run(
      { holidayId: sample.holidayId, name: ' Early shop ', at: '2027-01-02T12:00', id: tripId },
      caller
    );
    expect(replay.puts).toHaveBeenCalledTimes(1);
    expect(replay.puts).toHaveBeenCalledWith(
      '/holidays/{holidayId}/trips/{id}',
      { holidayId: sample.holidayId, id: tripId },
      {
        name: 'Early shop',
        at: '2027-01-02T12:00',
        sections: allSections,
        status: 'planned',
        version: 0
      }
    );
    // After the Big shop and before the meal, so the new trip takes its list.
    expect(body(result)).toEqual({
      id: tripId,
      created: true,
      trip: {
        id: tripId,
        name: 'Early shop',
        at: '2027-01-02T12:00',
        sections: 'All sections',
        status: 'planned',
        notFinished: false,
        items: 2
      }
    });
  });

  it('sends the given sections in the shop’s order, and makes an id when none is given', async () => {
    const sample = sampleHoliday();
    const replay = replaying(sample);
    const result = await createTrip(replay, clock).run(
      {
        holidayId: sample.holidayId,
        name: 'Dairy run',
        at: '2027-01-02T12:00',
        sections: ['pantry', 'dairy']
      },
      caller
    );
    const [, params, sent] = replay.puts.mock.calls[0] ?? [];
    expect(sent).toMatchObject({ sections: ['dairy', 'pantry'] });
    const answer = body(result);
    expect(answer.id).toBe(params?.id);
    expect(answer.trip).toMatchObject({ sections: 'Dairy, Pantry', items: 2 });
  });

  it.each([
    ['a blank name', { name: ' ' }, /name must be/],
    ['a bad at', { at: '2027-01-02' }, /at must be a holiday-local time/],
    ['an unknown section', { sections: ['deli'] }, /sections must be/],
    ['an empty section list', { sections: [] }, /sections must be/],
    ['a bad id', { id: 'nope' }, /id must be a UUID/]
  ])('refuses %s before reading anything', async (_, change, message) => {
    const sample = sampleHoliday();
    const replay = replaying(sample);
    const result = await createTrip(replay, clock).run(
      { holidayId: sample.holidayId, name: 'Shop', at: '2027-01-02T09:00', ...change },
      caller
    );
    expect(errorText(result)).toMatch(message);
    expect(replay.gets).not.toHaveBeenCalled();
    expect(replay.puts).not.toHaveBeenCalled();
  });

  it('says an unknown holiday is no such holiday', async () => {
    const sample = sampleHoliday();
    const replay = replaying(sample);
    const result = await createTrip(replay, clock).run(
      { holidayId: sample.unknown, name: 'Shop', at: '2027-01-02T09:00' },
      caller
    );
    expect(errorText(result)).toMatch(/No such holiday/);
    expect(replay.puts).not.toHaveBeenCalled();
  });

  /** Stores the trip a first create_trip call sends, then retries it with `retry`'s arguments. */
  async function retried(retry: Readonly<Record<string, unknown>>) {
    const sample = sampleHoliday();
    const args = {
      holidayId: sample.holidayId,
      name: 'Early shop',
      at: '2027-01-02T09:00',
      sections: ['dairy', 'pantry'],
      id: tripId
    };
    const first = replaying(sample);
    await createTrip(first, clock).run(args, caller);
    const sent = first.puts.mock.calls[0]?.[2] as Schemas['TripInput'];
    // Stored with its sections in another order.
    sample.facts.trips.push({
      id: tripId,
      ...sent,
      sections: [...sent.sections].reverse(),
      version: 1,
      ...stamp
    });
    const replay = replaying(sample, () =>
      Promise.reject(new ApiError(409, 'already-exists', 'taken'))
    );
    const result = await createTrip(replay, clock).run({ ...args, ...retry }, caller);
    return { replay, result };
  }

  it('reports success when a retry with the same id finds the trip it sent', async () => {
    const { result } = await retried({});
    const answer = body(result);
    expect(answer).toMatchObject({
      id: tripId,
      created: false,
      trip: { id: tripId, name: 'Early shop', sections: 'Dairy, Pantry' }
    });
    expect(answer.note).toMatch(/already saved/);
  });

  it.each([
    ['name', { name: 'Late shop' }],
    ['time', { at: '2027-01-02T10:00' }],
    ['sections', { sections: ['dairy'] }]
  ])('refuses a trip with a different %s under the same id', async (_, retry) => {
    const { result } = await retried(retry);
    expect(errorText(result)).toMatch(/already holds a different record.*Leave id out/);
  });

  it('names the id to retry with when the write goes unanswered', async () => {
    const sample = sampleHoliday();
    const replay = replaying(sample, () => Promise.reject(new NetworkError('timeout')));
    const result = await createTrip(replay, clock).run(
      { holidayId: sample.holidayId, name: 'Shop', at: '2027-01-02T09:00', id: tripId },
      caller
    );
    expect(errorText(result)).toMatch(new RegExp(`Retry with id ${tripId}`));
  });

  it('passes the API’s 400 reason on', async () => {
    const sample = sampleHoliday();
    const replay = replaying(sample, () =>
      Promise.reject(new ApiError(400, 'validation', 'at must be within the holiday'))
    );
    const result = await createTrip(replay, clock).run(
      { holidayId: sample.holidayId, name: 'Shop', at: '2027-02-01T10:00' },
      caller
    );
    expect(errorText(result)).toMatch(/at must be within the holiday/);
  });
});

describe('delete_trip', () => {
  it('is destructive, taking the trip', () => {
    const tool = deleteTrip(replaying(sampleHoliday()));
    expect(tool.name).toBe('delete_trip');
    expect(tool.annotations).toMatchObject({ readOnlyHint: false, destructiveHint: true });
    expect(tool.inputSchema.required).toEqual(['holidayId', 'tripId']);
    expect(Object.keys(tool.inputSchema.properties)).toEqual(['holidayId', 'tripId']);
  });

  it('deletes a trip with no purchases, answering with what create_trip needs to make it again', async () => {
    const sample = sampleHoliday();
    const replay = replaying(sample);
    const result = await deleteTrip(replay).run(
      { holidayId: sample.holidayId, tripId: sample.bigShop.id },
      caller
    );
    expect(replay.dels).toHaveBeenCalledTimes(1);
    expect(replay.dels).toHaveBeenCalledWith('/holidays/{holidayId}/trips/{id}', {
      holidayId: sample.holidayId,
      id: sample.bigShop.id
    });
    expect(body(result)).toEqual({
      deleted: {
        id: sample.bigShop.id,
        name: 'Big shop',
        at: '2027-01-02T10:00',
        sections: allSections
      }
    });
  });

  it('refuses a done trip with nothing sent, pointing at the app', async () => {
    const sample = sampleHoliday();
    const replay = replaying(sample);
    const result = await deleteTrip(replay).run(
      { holidayId: sample.holidayId, tripId: sample.corner.id },
      caller
    );
    const text = errorText(result);
    expect(text).toMatch(/Corner dairy is done/);
    expect(text).toMatch(/app/);
    expect(replay.dels).not.toHaveBeenCalled();
  });

  it('refuses a trip with recorded purchases with nothing sent, saying how many', async () => {
    const sample = sampleHoliday({ purchased: true });
    const replay = replaying(sample);
    const result = await deleteTrip(replay).run(
      { holidayId: sample.holidayId, tripId: sample.bigShop.id },
      caller
    );
    const text = errorText(result);
    expect(text).toMatch(/Big shop has 1 purchase recorded/);
    expect(text).toMatch(/app/);
    expect(replay.dels).not.toHaveBeenCalled();
  });

  it('refuses an unknown trip with nothing sent, naming get_trips', async () => {
    const sample = sampleHoliday();
    const replay = replaying(sample);
    const result = await deleteTrip(replay).run(
      { holidayId: sample.holidayId, tripId: sample.unknown },
      caller
    );
    expect(errorText(result)).toMatch(/No such trip on this holiday.*get_trips/);
    expect(replay.dels).not.toHaveBeenCalled();
  });

  it('says an unknown holiday is no such holiday', async () => {
    const sample = sampleHoliday();
    const replay = replaying(sample);
    const result = await deleteTrip(replay).run(
      { holidayId: sample.unknown, tripId: sample.bigShop.id },
      caller
    );
    expect(errorText(result)).toMatch(/No such holiday/);
    expect(replay.dels).not.toHaveBeenCalled();
  });
});
