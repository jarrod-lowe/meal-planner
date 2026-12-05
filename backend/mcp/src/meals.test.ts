import { describe, expect, it, vi } from 'vitest';
import { ApiError, type ApiClient } from '#lib/api/core.js';
import type { components } from '#lib/api/types.js';
import { factsBuilder } from '#lib/engine/test/facts-builder.js';
import type { Replay } from './api.js';
import { updateMeal, updateMealtime } from './meals.js';
import type { ToolResult } from './results.js';

type Schemas = components['schemas'];

const caller = { sub: 'user-1', token: 'the-token' };
const stamp = { updatedAt: '2026-11-01T00:00:00Z', updatedBy: 'user-1' };

/**
 * Cat, Ann and Bob, in that order. A three-day dinner series using the hidden
 * Old stew, eaten by Bob and Cat (stored in that order); a one-day breakfast
 * with no recipe. Pancakes is in the catalogue, Retired is hidden.
 */
function sampleHoliday() {
  const b = factsBuilder({ startDate: '2027-01-01', endDate: '2027-01-07' });
  const [cat, ann, bob] = b.attendees('Cat', 'Ann', 'Bob');
  const flour = b.ingredient('Flour', 'g');
  const pancakes = b.recipe('Pancakes', 4, [[flour, 200]]);
  const stew = b.recipe('Old stew', 4, [[flour, 100]], { deleted: true });
  const retired = b.recipe('Retired', 4, [[flour, 100]], { deleted: true });
  const dinner = b.meal({
    slot: 'dinner',
    name: 'Family dinner',
    ats: ['2027-01-02T18:30', '2027-01-03T18:30', '2027-01-04T18:30'],
    recipe: stew,
    eaters: [bob, cat]
  });
  const breakfast = b.meal({
    slot: 'breakfast',
    name: '',
    at: '2027-01-02T08:00',
    recipe: null,
    eaters: [cat, ann, bob]
  });
  const built = b.build();
  return {
    ...built,
    holidayId: built.facts.holiday.id,
    ids: { cat, ann, bob, pancakes, stew, retired },
    dinner,
    breakfast,
    unknown: b.id()
  };
}

type Sample = ReturnType<typeof sampleHoliday>;

const saved = (params: { id: string }, body: unknown) => {
  const sent = body as Schemas['MealInput'];
  return Promise.resolve({
    id: params.id,
    ...sent,
    mealtimes: [...sent.mealtimes].sort((a, b) => a.at.localeCompare(b.at)),
    version: sent.version + 1,
    ...stamp
  });
};

/** A replay serving the sample's holiday and catalogue, whose PUTs answer with `put`. */
function replaying(
  sample: Sample,
  put: (path: string, params: { id: string }, body: unknown) => Promise<unknown> = (
    _path,
    params,
    body
  ) => saved(params, body)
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

describe('update_meal', () => {
  it('is a write taking the meal and the fields to change', () => {
    const tool = updateMeal(replaying(sampleHoliday()));
    expect(tool.name).toBe('update_meal');
    expect(tool.annotations).toMatchObject({ readOnlyHint: false, destructiveHint: true });
    expect(tool.inputSchema.required).toEqual(['holidayId', 'mealId']);
    expect(Object.keys(tool.inputSchema.properties)).toEqual([
      'holidayId',
      'mealId',
      'name',
      'slot',
      'recipeId',
      'time'
    ]);
    expect(tool.inputSchema.properties.slot).toMatchObject({
      enum: ['breakfast', 'lunch', 'dinner', 'snacks', 'other']
    });
  });

  /** The dinner as stored, as a save sends it: attendees in the holiday's order. */
  const dinnerFields = (sample: Sample) => ({
    name: 'Family dinner',
    slot: 'dinner',
    recipeId: sample.ids.stew,
    mealtimes: sample.dinner.mealtimes.map(({ id, at }) => ({
      id,
      at,
      attendeeIds: [sample.ids.cat, sample.ids.bob]
    })),
    version: 1
  });

  it.each([
    ['name', { name: '  Roast night ' }, { name: 'Roast night' }],
    ['a null name', { name: null }, { name: '' }],
    ['an empty name', { name: '' }, { name: '' }],
    ['slot', { slot: 'lunch' }, { slot: 'lunch' }],
    ['a null recipeId', { recipeId: null }, { recipeId: null }]
  ])(
    'patches %s alone, sending the stored rest under the version it read',
    async (_, change, fields) => {
      const sample = sampleHoliday();
      const replay = replaying(sample);
      const result = await updateMeal(replay).run(
        { holidayId: sample.holidayId, mealId: sample.dinner.id, ...change },
        caller
      );
      body(result);
      expect(replay.puts).toHaveBeenCalledTimes(1);
      expect(replay.puts).toHaveBeenCalledWith(
        '/holidays/{holidayId}/meals/{id}',
        { holidayId: sample.holidayId, id: sample.dinner.id },
        { ...dinnerFields(sample), ...fields }
      );
    }
  );

  it('puts a recipe from the catalogue on a meal', async () => {
    const sample = sampleHoliday();
    const replay = replaying(sample);
    const result = await updateMeal(replay).run(
      { holidayId: sample.holidayId, mealId: sample.dinner.id, recipeId: sample.ids.pancakes },
      caller
    );
    body(result);
    expect(replay.puts.mock.calls[0]?.[2]).toEqual({
      ...dinnerFields(sample),
      recipeId: sample.ids.pancakes
    });
  });

  it('keeps the meal’s own hidden recipe', async () => {
    const sample = sampleHoliday();
    const replay = replaying(sample);
    const result = await updateMeal(replay).run(
      { holidayId: sample.holidayId, mealId: sample.dinner.id, recipeId: sample.ids.stew },
      caller
    );
    body(result);
    expect(replay.puts.mock.calls[0]?.[2]).toEqual(dinnerFields(sample));
  });

  it('moves every mealtime to the new time, keeping their dates', async () => {
    const sample = sampleHoliday();
    const replay = replaying(sample);
    const result = await updateMeal(replay).run(
      { holidayId: sample.holidayId, mealId: sample.dinner.id, time: '19:15' },
      caller
    );
    body(result);
    const fields = dinnerFields(sample);
    expect(replay.puts.mock.calls[0]?.[2]).toEqual({
      ...fields,
      mealtimes: fields.mealtimes.map((mealtime) => ({
        ...mealtime,
        at: `${mealtime.at.slice(0, 10)}T19:15`
      }))
    });
  });

  it('answers with the meal as get_meals shows it', async () => {
    const sample = sampleHoliday();
    const replay = replaying(sample);
    const result = await updateMeal(replay).run(
      {
        holidayId: sample.holidayId,
        mealId: sample.breakfast.id,
        recipeId: sample.ids.pancakes,
        time: '08:30'
      },
      caller
    );
    const [mealtime] = sample.breakfast.mealtimes;
    expect(body(result)).toEqual({
      meal: {
        id: sample.breakfast.id,
        label: 'Pancakes',
        slot: 'breakfast',
        recipe: 'Pancakes',
        mealtimes: [
          {
            id: mealtime?.id,
            at: '2027-01-02T08:30',
            label: 'Pancakes · Breakfast, Sat 2 Jan',
            eating: 3,
            attendees: [
              { id: sample.ids.cat, name: 'Cat' },
              { id: sample.ids.ann, name: 'Ann' },
              { id: sample.ids.bob, name: 'Bob' }
            ]
          }
        ]
      }
    });
  });

  it.each([
    ['a whitespace-only name', { name: '   ' }, /name must be/],
    ['a name over 100 characters', { name: 'x'.repeat(101) }, /name must be/],
    ['a name that isn’t text', { name: 3 }, /name must be/],
    ['an unknown slot', { slot: 'brunch' }, /slot must be one of breakfast, lunch/],
    ['a bad time', { time: '7pm' }, /time must be HH:mm/],
    ['an out-of-range time', { time: '24:00' }, /time must be HH:mm/],
    ['a recipeId that isn’t a UUID', { recipeId: 'pancakes' }, /recipeId must be a UUID/],
    ['an empty patch', {}, /Nothing to change/]
  ])('refuses %s before reading anything', async (_, change, message) => {
    const sample = sampleHoliday();
    const replay = replaying(sample);
    const result = await updateMeal(replay).run(
      { holidayId: sample.holidayId, mealId: sample.dinner.id, ...change },
      caller
    );
    expect(errorText(result)).toMatch(message);
    expect(replay.gets).not.toHaveBeenCalled();
    expect(replay.puts).not.toHaveBeenCalled();
  });

  it.each([
    ['an unknown recipe', 'unknown', /No recipe has the ID .*search_catalogue/],
    ['a hidden recipe', 'retired', /Retired is hidden.*search_catalogue/]
  ] as const)('refuses %s before writing', async (_, which, message) => {
    const sample = sampleHoliday();
    const replay = replaying(sample);
    const recipeId = which === 'unknown' ? sample.unknown : sample.ids.retired;
    const result = await updateMeal(replay).run(
      { holidayId: sample.holidayId, mealId: sample.breakfast.id, recipeId },
      caller
    );
    expect(errorText(result)).toMatch(message);
    expect(replay.puts).not.toHaveBeenCalled();
  });

  it('refuses an unknown meal, naming get_meals', async () => {
    const sample = sampleHoliday();
    const replay = replaying(sample);
    const result = await updateMeal(replay).run(
      { holidayId: sample.holidayId, mealId: sample.unknown, name: 'Lunch' },
      caller
    );
    expect(errorText(result)).toMatch(/No such meal on this holiday.*get_meals/);
    expect(replay.puts).not.toHaveBeenCalled();
  });

  it('says an unknown holiday is no such holiday', async () => {
    const sample = sampleHoliday();
    const replay = replaying(sample);
    const result = await updateMeal(replay).run(
      { holidayId: sample.unknown, mealId: sample.dinner.id, name: 'Lunch' },
      caller
    );
    expect(errorText(result)).toMatch(/No such holiday/);
    expect(replay.puts).not.toHaveBeenCalled();
  });

  it('on a version conflict says nothing was saved and to call it again, without retrying', async () => {
    const sample = sampleHoliday();
    const replay = replaying(sample, () =>
      Promise.reject(new ApiError(409, 'version-conflict', 'stale'))
    );
    const result = await updateMeal(replay).run(
      { holidayId: sample.holidayId, mealId: sample.dinner.id, name: 'Roast' },
      caller
    );
    const text = errorText(result);
    expect(text).toMatch(/someone else changed this meal/i);
    expect(text).toMatch(/nothing was saved/);
    expect(text).toMatch(/update_meal again/);
    expect(replay.puts).toHaveBeenCalledTimes(1);
  });

  it('passes the API’s 400 reason on', async () => {
    const sample = sampleHoliday();
    const replay = replaying(sample, () =>
      Promise.reject(new ApiError(400, 'validation', 'mealtimes must be at most 100'))
    );
    const result = await updateMeal(replay).run(
      { holidayId: sample.holidayId, mealId: sample.dinner.id, name: 'Roast' },
      caller
    );
    expect(errorText(result)).toMatch(/mealtimes must be at most 100/);
  });
});

describe('update_mealtime', () => {
  it('is a write taking the mealtime and who’s eating or its time', () => {
    const tool = updateMealtime(replaying(sampleHoliday()));
    expect(tool.name).toBe('update_mealtime');
    expect(tool.annotations).toMatchObject({ readOnlyHint: false, destructiveHint: true });
    expect(tool.inputSchema.required).toEqual(['holidayId', 'mealId', 'mealtimeId']);
    expect(Object.keys(tool.inputSchema.properties)).toEqual([
      'holidayId',
      'mealId',
      'mealtimeId',
      'attendeeIds',
      'addAttendeeIds',
      'removeAttendeeIds',
      'at'
    ]);
    expect(tool.description).toMatch(/update_meal/);
  });

  /**
   * Runs update_mealtime on the dinner's second mealtime with `change`, whose
   * lists name the sample's attendees (cat, ann, bob).
   */
  async function onSecondDinner(change: Readonly<Record<string, unknown>>) {
    const sample = sampleHoliday();
    const replay = replaying(sample);
    const [first, second, third] = sample.dinner.mealtimes;
    const ids = (value: unknown) =>
      Array.isArray(value) ? value.map((name) => sample.ids[name as keyof Sample['ids']]) : value;
    const result = await updateMealtime(replay).run(
      {
        holidayId: sample.holidayId,
        mealId: sample.dinner.id,
        mealtimeId: second?.id,
        ...Object.fromEntries(Object.entries(change).map(([key, value]) => [key, ids(value)]))
      },
      caller
    );
    return { sample, replay, result, first, second, third };
  }

  it.each([
    ['sets', { attendeeIds: ['bob', 'ann', 'bob'] }, ['ann', 'bob']],
    ['adds to', { addAttendeeIds: ['ann'] }, ['cat', 'ann', 'bob']],
    ['removes from', { removeAttendeeIds: ['bob'] }, ['cat']],
    [
      'adds and removes from',
      { addAttendeeIds: ['ann'], removeAttendeeIds: ['cat'] },
      ['ann', 'bob']
    ],
    ['sets no one at', { attendeeIds: [] }, []]
  ] as const)(
    '%s who’s eating, in the holiday’s order, sending the other mealtimes as they are',
    async (_, change, eating) => {
      const { sample, replay, result, first, second, third } = await onSecondDinner(change);
      body(result);
      const stored = [sample.ids.cat, sample.ids.bob];
      expect(replay.puts).toHaveBeenCalledTimes(1);
      expect(replay.puts.mock.calls[0]?.[2]).toEqual({
        name: 'Family dinner',
        slot: 'dinner',
        recipeId: sample.ids.stew,
        mealtimes: [
          { id: first?.id, at: first?.at, attendeeIds: stored },
          { id: second?.id, at: second?.at, attendeeIds: eating.map((name) => sample.ids[name]) },
          { id: third?.id, at: third?.at, attendeeIds: stored }
        ],
        version: 1
      });
    }
  );

  it('moves the mealtime of a one-mealtime meal, and answers with the meal as get_meals shows it', async () => {
    const sample = sampleHoliday();
    const replay = replaying(sample);
    const [mealtime] = sample.breakfast.mealtimes;
    const result = await updateMealtime(replay).run(
      {
        holidayId: sample.holidayId,
        mealId: sample.breakfast.id,
        mealtimeId: mealtime?.id,
        at: '2027-01-03T09:00',
        removeAttendeeIds: [sample.ids.ann]
      },
      caller
    );
    expect(replay.puts.mock.calls[0]?.[2]).toMatchObject({
      mealtimes: [
        { id: mealtime?.id, at: '2027-01-03T09:00', attendeeIds: [sample.ids.cat, sample.ids.bob] }
      ]
    });
    expect(body(result)).toEqual({
      meal: {
        id: sample.breakfast.id,
        label: 'Breakfast',
        slot: 'breakfast',
        recipe: null,
        mealtimes: [
          {
            id: mealtime?.id,
            at: '2027-01-03T09:00',
            label: 'Breakfast, Sun 3 Jan',
            eating: 2,
            attendees: [
              { id: sample.ids.cat, name: 'Cat' },
              { id: sample.ids.bob, name: 'Bob' }
            ]
          }
        ]
      }
    });
  });

  it('refuses at on a meal with several mealtimes, pointing at update_meal’s time', async () => {
    const { replay, result } = await onSecondDinner({ at: '2027-01-03T19:00' });
    const text = errorText(result);
    expect(text).toMatch(/update_meal/);
    expect(text).toMatch(/time/);
    expect(replay.puts).not.toHaveBeenCalled();
  });

  it.each([
    ['attendeeIds with addAttendeeIds', { attendeeIds: [], addAttendeeIds: [] }, /not both/],
    ['attendeeIds with removeAttendeeIds', { attendeeIds: [], removeAttendeeIds: [] }, /not both/],
    ['attendeeIds that aren’t a list', { attendeeIds: 'everyone' }, /attendeeIds must be a list/],
    [
      'an attendee ID that isn’t a UUID',
      { addAttendeeIds: ['ann'] },
      /addAttendeeIds must be a list/
    ],
    ['a bad at', { at: 'tomorrow' }, /at must be a holiday-local time/],
    ['an empty patch', {}, /Nothing to change/]
  ])('refuses %s before reading anything', async (_, change, message) => {
    const sample = sampleHoliday();
    const replay = replaying(sample);
    const result = await updateMealtime(replay).run(
      {
        holidayId: sample.holidayId,
        mealId: sample.dinner.id,
        mealtimeId: sample.dinner.mealtimes[0]?.id,
        ...change
      },
      caller
    );
    expect(errorText(result)).toMatch(message);
    expect(replay.gets).not.toHaveBeenCalled();
    expect(replay.puts).not.toHaveBeenCalled();
  });

  it.each([
    ['attendee', 'attendee', /No such attendee on this holiday: .*list_attendees/],
    ['mealtime', 'mealtime', /No such mealtime on this meal: .*get_meals/],
    ['meal', 'meal', /No such meal on this holiday: .*get_meals/]
  ] as const)(
    'refuses an unknown %s, naming the read that lists them',
    async (_, which, message) => {
      const sample = sampleHoliday();
      const replay = replaying(sample);
      const result = await updateMealtime(replay).run(
        {
          holidayId: sample.holidayId,
          mealId: which === 'meal' ? sample.unknown : sample.dinner.id,
          mealtimeId: which === 'mealtime' ? sample.unknown : sample.dinner.mealtimes[0]?.id,
          addAttendeeIds: which === 'attendee' ? [sample.unknown] : [sample.ids.ann]
        },
        caller
      );
      expect(errorText(result)).toMatch(message);
      expect(replay.puts).not.toHaveBeenCalled();
    }
  );

  it('on a version conflict says nothing was saved and to call it again, without retrying', async () => {
    const sample = sampleHoliday();
    const replay = replaying(sample, () =>
      Promise.reject(new ApiError(409, 'version-conflict', 'stale'))
    );
    const result = await updateMealtime(replay).run(
      {
        holidayId: sample.holidayId,
        mealId: sample.dinner.id,
        mealtimeId: sample.dinner.mealtimes[0]?.id,
        addAttendeeIds: [sample.ids.ann]
      },
      caller
    );
    const text = errorText(result);
    expect(text).toMatch(/someone else changed this meal/i);
    expect(text).toMatch(/update_mealtime again/);
    expect(replay.puts).toHaveBeenCalledTimes(1);
  });
});
