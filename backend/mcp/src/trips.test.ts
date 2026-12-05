import { describe, expect, it, vi } from 'vitest';
import { ApiError, type ApiClient } from '#lib/api/core.js';
import type { components } from '#lib/api/types.js';
import { factsBuilder } from '#lib/engine/test/facts-builder.js';
import type { Replay } from './api.js';
import type { ToolResult } from './results.js';
import { updateTrip } from './trips.js';

type Schemas = components['schemas'];

const caller = { sub: 'user-1', token: 'the-token' };
const stamp = { updatedAt: '2026-11-01T00:00:00Z', updatedBy: 'user-1' };
const clock = () => new Date('2026-12-01T00:00:00Z');

/**
 * Pancakes (flour from the pantry, milk from dairy) for breakfast on the
 * 3rd; the Big shop on the 2nd covers every section, so both are on its
 * list. The Corner dairy trip is done.
 */
function sampleHoliday() {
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
    })
) {
  const puts = vi.fn(put);
  const gets = vi.fn((path: string, params?: { holidayId?: string }) => {
    if (path === '/catalogue') return Promise.resolve(sample.catalogue);
    if (path === '/holidays/{holidayId}' && params?.holidayId === sample.holidayId) {
      return Promise.resolve(sample.facts);
    }
    return Promise.reject(new ApiError(404, 'not-found', 'raw'));
  });
  const replay: Replay = () =>
    ({ get: gets, put: puts, del: () => Promise.reject(new Error('no')) }) as never as ApiClient;
  return Object.assign(replay, { puts, gets });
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
