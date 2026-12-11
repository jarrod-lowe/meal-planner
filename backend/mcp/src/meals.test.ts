import { describe, expect, it, vi } from 'vitest';
import { ApiError, NetworkError, type ApiClient } from '#lib/api/core.js';
import type { components } from '#lib/api/types.js';
import { factsBuilder } from '#lib/engine/test/facts-builder.js';
import type { Replay } from './api.js';
import {
  createMeal,
  createMealtime,
  deleteMeal,
  deleteMealtime,
  updateMeal,
  updateMealtime
} from './meals.js';
import { derivedId } from './writes.js';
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
  // Bob is away on the 1st, the day before the dinner; Ann on the 5th, the day after.
  for (const attendee of built.facts.attendees) {
    if (attendee.id === bob) attendee.awayDates = [{ from: '2027-01-01', to: '2027-01-01' }];
    if (attendee.id === ann) attendee.awayDates = [{ from: '2027-01-05', to: '2027-01-05' }];
  }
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
  ) => saved(params, body),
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

/**
 * The sample with cooks and help yourself on the dinner: Ann and Bob cook the
 * first day (stored Bob first), the second is help yourself with no cooks, and
 * Cat cooks the third. Gives each day's cookIds and helpYourself as saved.
 */
function withCooks(sample: Sample) {
  const { cat, ann, bob } = sample.ids;
  const stored = [
    { cookIds: [bob, ann], helpYourself: false },
    { cookIds: [], helpYourself: true },
    { cookIds: [cat], helpYourself: false }
  ];
  sample.dinner.mealtimes.forEach((mealtime, index) => Object.assign(mealtime, stored[index]));
  return [
    { cookIds: [ann, bob], helpYourself: false },
    { cookIds: [], helpYourself: true },
    { cookIds: [cat], helpYourself: false }
  ];
}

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
      attendeeIds: [sample.ids.cat, sample.ids.bob],
      cookIds: [],
      helpYourself: false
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

  it('keeps each mealtime’s cooks and help yourself when moving the time', async () => {
    const sample = sampleHoliday();
    const cooks = withCooks(sample);
    const replay = replaying(sample);
    body(
      await updateMeal(replay).run(
        { holidayId: sample.holidayId, mealId: sample.dinner.id, time: '19:15' },
        caller
      )
    );
    const sent = replay.puts.mock.calls[0]?.[2] as Schemas['MealInput'];
    expect(sent.mealtimes.map(({ cookIds, helpYourself }) => ({ cookIds, helpYourself }))).toEqual(
      cooks
    );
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
      'cookIds',
      'helpYourself',
      'at'
    ]);
    expect(tool.description).toMatch(/update_meal/);
    expect(tool.description).toMatch(/cookIds/);
    expect(tool.description).toMatch(/helpYourself/);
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
          { id: first?.id, at: first?.at, attendeeIds: stored, cookIds: [], helpYourself: false },
          {
            id: second?.id,
            at: second?.at,
            attendeeIds: eating.map((name) => sample.ids[name]),
            cookIds: [],
            helpYourself: false
          },
          { id: third?.id, at: third?.at, attendeeIds: stored, cookIds: [], helpYourself: false }
        ],
        version: 1
      });
    }
  );

  /** Runs update_mealtime on the cooking sample's first dinner day with `change`. */
  async function onCookedDinner(change: (ids: Sample['ids']) => Readonly<Record<string, unknown>>) {
    const sample = sampleHoliday();
    const cooks = withCooks(sample);
    const replay = replaying(sample);
    const result = await updateMealtime(replay).run(
      {
        holidayId: sample.holidayId,
        mealId: sample.dinner.id,
        mealtimeId: sample.dinner.mealtimes[0]?.id,
        ...change(sample.ids)
      },
      caller
    );
    const sent = replay.puts.mock.calls[0]?.[2] as Schemas['MealInput'] | undefined;
    return { sample, cooks, replay, result, sent };
  }

  const stored = (sample: Sample) => [sample.ids.cat, sample.ids.bob];

  it.each([
    ['sets', ({ cat, bob }: Sample['ids']) => [bob, cat], ['cat', 'bob']],
    ['clears with []', () => [], []]
  ] as const)(
    '%s the cooks with cookIds alone, keeping the eaters, help yourself and the other days',
    async (_, pick, expected) => {
      const { sample, cooks, result, sent } = await onCookedDinner((ids) => ({
        cookIds: pick(ids)
      }));
      body(result);
      expect(sent?.mealtimes).toEqual(
        sample.dinner.mealtimes.map(({ id, at }, index) => ({
          id,
          at,
          attendeeIds: stored(sample),
          ...cooks[index],
          ...(index === 0 ? { cookIds: expected.map((name) => sample.ids[name]) } : {})
        }))
      );
    }
  );

  it('takes a cook who isn’t eating without adding them to the eaters', async () => {
    const { sample, result, sent } = await onCookedDinner(({ ann }) => ({ cookIds: [ann] }));
    const answer = body(result) as {
      meal: { mealtimes: { eating: number; cooks?: unknown[] }[] };
    };
    expect(sent?.mealtimes[0]).toMatchObject({
      attendeeIds: stored(sample),
      cookIds: [sample.ids.ann]
    });
    expect(answer.meal.mealtimes[0]).toMatchObject({
      eating: 2,
      cooks: [{ id: sample.ids.ann, name: 'Ann' }]
    });
  });

  it.each([true, false])(
    'sets helpYourself to %s alone, keeping the cooks and eaters',
    async (helpYourself) => {
      const { sample, cooks, result, sent } = await onCookedDinner(() => ({ helpYourself }));
      body(result);
      expect(sent?.mealtimes[0]).toEqual({
        id: sample.dinner.mealtimes[0]?.id,
        at: sample.dinner.mealtimes[0]?.at,
        attendeeIds: stored(sample),
        cookIds: cooks[0]?.cookIds,
        helpYourself
      });
    }
  );

  it('changes who’s eating, keeping the cooks and help yourself', async () => {
    const { sample, cooks, result, sent } = await onCookedDinner(({ ann }) => ({
      addAttendeeIds: [ann]
    }));
    body(result);
    expect(sent?.mealtimes[0]).toMatchObject({
      attendeeIds: [sample.ids.cat, sample.ids.ann, sample.ids.bob],
      ...cooks[0]
    });
  });

  it('refuses an unknown cook, writing nothing', async () => {
    const sample = sampleHoliday();
    const replay = replaying(sample);
    const result = await updateMealtime(replay).run(
      {
        holidayId: sample.holidayId,
        mealId: sample.dinner.id,
        mealtimeId: sample.dinner.mealtimes[0]?.id,
        cookIds: [sample.ids.ann, sample.unknown]
      },
      caller
    );
    expect(errorText(result)).toMatch(/No such attendee on this holiday: .*list_attendees/);
    expect(replay.puts).not.toHaveBeenCalled();
  });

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
    ['cookIds that aren’t a list', { cookIds: 'ann' }, /cookIds must be a list/],
    [
      'a repeated cook',
      {
        cookIds: ['0193b000-0000-7000-8000-0000000000aa', '0193b000-0000-7000-8000-0000000000aa']
      },
      /cookIds.*more than once/
    ],
    [
      'a helpYourself that isn’t true or false',
      { helpYourself: 'yes' },
      /helpYourself must be true or false/
    ],
    ['an empty patch', {}, /Nothing to change.*cookIds.*helpYourself/]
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

describe('create_meal', () => {
  const mealId = '0193b000-0000-7000-8000-000000000001';

  it('is a create taking the editor’s fields', () => {
    const tool = createMeal(replaying(sampleHoliday()));
    expect(tool.name).toBe('create_meal');
    expect(tool.annotations).toMatchObject({ readOnlyHint: false, destructiveHint: false });
    expect(tool.inputSchema.required).toEqual(['holidayId', 'slot', 'date']);
    expect(Object.keys(tool.inputSchema.properties)).toEqual([
      'holidayId',
      'slot',
      'name',
      'recipeId',
      'date',
      'to',
      'time',
      'attendeeIds',
      'id'
    ]);
  });

  it('creates a one-day meal at the slot’s time with everyone, as a new meal', async () => {
    const sample = sampleHoliday();
    const replay = replaying(sample);
    const { cat, ann, bob } = sample.ids;
    const result = await createMeal(replay).run(
      { holidayId: sample.holidayId, slot: 'lunch', date: '2027-01-03', id: mealId },
      caller
    );
    expect(replay.puts).toHaveBeenCalledTimes(1);
    expect(replay.puts).toHaveBeenCalledWith(
      '/holidays/{holidayId}/meals/{id}',
      { holidayId: sample.holidayId, id: mealId },
      {
        name: '',
        slot: 'lunch',
        recipeId: null,
        mealtimes: [
          {
            id: derivedId(mealId, '2027-01-03'),
            at: '2027-01-03T12:30',
            attendeeIds: [cat, ann, bob],
            cookIds: [],
            helpYourself: false
          }
        ],
        version: 0
      }
    );
    expect(body(result)).toEqual({
      id: mealId,
      created: true,
      meal: {
        id: mealId,
        label: 'Lunch',
        slot: 'lunch',
        recipe: null,
        mealtimes: [
          {
            id: derivedId(mealId, '2027-01-03'),
            at: '2027-01-03T12:30',
            label: 'Lunch, Sun 3 Jan',
            eating: 3,
            attendees: [
              { id: cat, name: 'Cat' },
              { id: ann, name: 'Ann' },
              { id: bob, name: 'Bob' }
            ]
          }
        ]
      }
    });
  });

  it('creates a series, one mealtime a day at the time given, leaving out who’s away each day', async () => {
    const sample = sampleHoliday();
    const replay = replaying(sample);
    const { ann, bob, pancakes } = sample.ids;
    const result = await createMeal(replay).run(
      {
        holidayId: sample.holidayId,
        slot: 'dinner',
        name: '  Roast ',
        recipeId: pancakes,
        date: '2027-01-04',
        to: '2027-01-06',
        time: '19:00',
        attendeeIds: [bob, ann],
        id: mealId
      },
      caller
    );
    body(result);
    expect(replay.puts.mock.calls[0]?.[2]).toEqual({
      name: 'Roast',
      slot: 'dinner',
      recipeId: pancakes,
      mealtimes: [
        {
          id: derivedId(mealId, '2027-01-04'),
          at: '2027-01-04T19:00',
          attendeeIds: [ann, bob],
          cookIds: [],
          helpYourself: false
        },
        {
          id: derivedId(mealId, '2027-01-05'),
          at: '2027-01-05T19:00',
          attendeeIds: [bob],
          cookIds: [],
          helpYourself: false
        },
        {
          id: derivedId(mealId, '2027-01-06'),
          at: '2027-01-06T19:00',
          attendeeIds: [ann, bob],
          cookIds: [],
          helpYourself: false
        }
      ],
      version: 0
    });
  });

  it('makes a new ID when none is given', async () => {
    const sample = sampleHoliday();
    const replay = replaying(sample);
    const result = await createMeal(replay).run(
      { holidayId: sample.holidayId, slot: 'snacks', date: '2027-01-02' },
      caller
    );
    const { id } = body(result);
    expect(id).toMatch(/^[0-9a-f-]{36}$/);
    expect(replay.puts.mock.calls[0]?.[1]).toEqual({ holidayId: sample.holidayId, id });
    expect(replay.puts.mock.calls[0]?.[2]).toMatchObject({
      mealtimes: [{ at: '2027-01-02T15:00' }]
    });
  });

  it.each([
    ['an unknown slot', { slot: 'brunch' }, /slot must be one of/],
    ['a missing date', { date: undefined }, /date must be a date/],
    ['a bad date', { date: '2027-02-30' }, /date must be a date/],
    ['a bad to', { to: 'Friday' }, /to must be a date/],
    ['to before date', { to: '2027-01-02' }, /to can’t be before date/],
    ['over 100 days', { to: '2027-04-13' }, /at most 100 days/],
    ['a bad time', { time: '6pm' }, /time must be HH:mm/],
    ['a whitespace name', { name: '  ' }, /name must be/],
    ['attendeeIds that aren’t a list', { attendeeIds: 'all' }, /attendeeIds must be a list/],
    ['a bad id', { id: 'meal-1' }, /id must be a UUID/]
  ])('refuses %s before reading anything', async (_, change, message) => {
    const sample = sampleHoliday();
    const replay = replaying(sample);
    const result = await createMeal(replay).run(
      { holidayId: sample.holidayId, slot: 'dinner', date: '2027-01-03', ...change },
      caller
    );
    expect(errorText(result)).toMatch(message);
    expect(replay.gets).not.toHaveBeenCalled();
    expect(replay.puts).not.toHaveBeenCalled();
  });

  it('takes a series of exactly 100 days', async () => {
    const sample = sampleHoliday();
    const replay = replaying(sample);
    const result = await createMeal(replay).run(
      { holidayId: sample.holidayId, slot: 'dinner', date: '2027-01-03', to: '2027-04-12' },
      caller
    );
    body(result);
    expect((replay.puts.mock.calls[0]?.[2] as Schemas['MealInput']).mealtimes).toHaveLength(100);
  });

  it.each([
    ['an unknown recipe', { recipe: 'unknown' }, /No recipe has the ID .*search_catalogue/],
    ['a hidden recipe', { recipe: 'retired' }, /Retired is hidden/],
    [
      'an unknown attendee',
      { attendee: true },
      /No such attendee on this holiday: .*list_attendees/
    ]
  ] as const)('refuses %s before writing', async (_, which, message) => {
    const sample = sampleHoliday();
    const replay = replaying(sample);
    const recipeId =
      'recipe' in which
        ? which.recipe === 'unknown'
          ? sample.unknown
          : sample.ids.retired
        : undefined;
    const result = await createMeal(replay).run(
      {
        holidayId: sample.holidayId,
        slot: 'dinner',
        date: '2027-01-03',
        ...(recipeId ? { recipeId } : {}),
        ...('attendee' in which ? { attendeeIds: [sample.ids.cat, sample.unknown] } : {})
      },
      caller
    );
    expect(errorText(result)).toMatch(message);
    expect(replay.puts).not.toHaveBeenCalled();
  });

  it('says an unknown holiday is no such holiday', async () => {
    const sample = sampleHoliday();
    const replay = replaying(sample);
    const result = await createMeal(replay).run(
      { holidayId: sample.unknown, slot: 'dinner', date: '2027-01-03' },
      caller
    );
    expect(errorText(result)).toMatch(/No such holiday/);
    expect(replay.puts).not.toHaveBeenCalled();
  });

  /** Stores the meal a first create_meal call sends, then retries it with `retry`'s arguments. */
  async function retried(retry: Readonly<Record<string, unknown>>) {
    const sample = sampleHoliday();
    const args = {
      holidayId: sample.holidayId,
      slot: 'dinner',
      date: '2027-01-04',
      to: '2027-01-05',
      id: mealId
    };
    const first = replaying(sample);
    await createMeal(first).run(args, caller);
    const sent = first.puts.mock.calls[0]?.[2] as Schemas['MealInput'];
    const stored = await saved({ id: mealId }, sent);
    sample.facts.meals.push(stored);
    const replay = replaying(sample, () =>
      Promise.reject(new ApiError(409, 'already-exists', 'taken'))
    );
    const result = await createMeal(replay).run({ ...args, ...retry }, caller);
    return { sample, replay, result };
  }

  it('reports success when a retry with the same id finds the meal it sent', async () => {
    const { result } = await retried({});
    const answer = body(result);
    expect(answer).toMatchObject({ id: mealId, created: false, meal: { id: mealId } });
    expect(answer.note).toMatch(/already saved/);
  });

  it('refuses a different meal under the same id', async () => {
    const { result } = await retried({ slot: 'lunch' });
    expect(errorText(result)).toMatch(/already holds a different record.*Leave id out/);
  });

  it('names the id to retry with when the write goes unanswered', async () => {
    const sample = sampleHoliday();
    const replay = replaying(sample, () => Promise.reject(new NetworkError('timeout')));
    const result = await createMeal(replay).run(
      { holidayId: sample.holidayId, slot: 'dinner', date: '2027-01-03', id: mealId },
      caller
    );
    expect(errorText(result)).toMatch(new RegExp(`Retry with id ${mealId}`));
  });
});

describe('delete_meal', () => {
  it('is destructive, taking the meal', () => {
    const tool = deleteMeal(replaying(sampleHoliday()));
    expect(tool.name).toBe('delete_meal');
    expect(tool.annotations).toMatchObject({ readOnlyHint: false, destructiveHint: true });
    expect(tool.inputSchema.required).toEqual(['holidayId', 'mealId']);
    expect(Object.keys(tool.inputSchema.properties)).toEqual(['holidayId', 'mealId']);
  });

  it('deletes the meal once found, answering with what create_meal needs to make it again', async () => {
    const sample = sampleHoliday();
    const replay = replaying(sample);
    const result = await deleteMeal(replay).run(
      { holidayId: sample.holidayId, mealId: sample.dinner.id },
      caller
    );
    expect(replay.dels).toHaveBeenCalledTimes(1);
    expect(replay.dels).toHaveBeenCalledWith('/holidays/{holidayId}/meals/{id}', {
      holidayId: sample.holidayId,
      id: sample.dinner.id
    });
    const { cat, bob, stew } = sample.ids;
    expect(body(result)).toEqual({
      deleted: {
        id: sample.dinner.id,
        label: 'Family dinner',
        name: 'Family dinner',
        slot: 'dinner',
        recipeId: stew,
        recipe: 'Old stew',
        mealtimes: sample.dinner.mealtimes.map(({ id, at }) => ({
          id,
          at,
          attendeeIds: [cat, bob],
          cookIds: [],
          helpYourself: false
        }))
      }
    });
  });

  it('refuses an unknown meal with nothing sent', async () => {
    const sample = sampleHoliday();
    const replay = replaying(sample);
    const result = await deleteMeal(replay).run(
      { holidayId: sample.holidayId, mealId: sample.unknown },
      caller
    );
    expect(errorText(result)).toMatch(/No such meal on this holiday.*get_meals/);
    expect(replay.dels).not.toHaveBeenCalled();
  });

  it('says an unknown holiday is no such holiday', async () => {
    const sample = sampleHoliday();
    const replay = replaying(sample);
    const result = await deleteMeal(replay).run(
      { holidayId: sample.unknown, mealId: sample.dinner.id },
      caller
    );
    expect(errorText(result)).toMatch(/No such holiday/);
    expect(replay.dels).not.toHaveBeenCalled();
  });
});

describe('create_mealtime', () => {
  const mealtimeId = '0193b000-0000-7000-8000-000000000002';

  it('is a create taking the meal and the date', () => {
    const tool = createMealtime(replaying(sampleHoliday()));
    expect(tool.name).toBe('create_mealtime');
    expect(tool.annotations).toMatchObject({ readOnlyHint: false, destructiveHint: false });
    expect(tool.inputSchema.required).toEqual(['holidayId', 'mealId', 'date']);
    expect(Object.keys(tool.inputSchema.properties)).toEqual([
      'holidayId',
      'mealId',
      'date',
      'attendeeIds',
      'cookIds',
      'helpYourself',
      'id'
    ]);
    expect(tool.description).toMatch(/cookIds/);
    expect(tool.description).toMatch(/helpYourself/);
  });

  it.each([
    ['cooks', { cookIds: ['bob', 'ann'] }, { cookIds: ['ann', 'bob'], helpYourself: false }],
    ['help yourself', { helpYourself: true }, { cookIds: [], helpYourself: true }],
    [
      'cooks and help yourself',
      { cookIds: ['cat'], helpYourself: true },
      { cookIds: ['cat'], helpYourself: true }
    ]
  ] as const)('takes %s, keeping the other days’', async (_, given, expected) => {
    const sample = sampleHoliday();
    const cooks = withCooks(sample);
    const replay = replaying(sample);
    const names = (list: readonly string[]) =>
      list.map((name) => sample.ids[name as keyof Sample['ids']]);
    const result = await createMealtime(replay).run(
      {
        holidayId: sample.holidayId,
        mealId: sample.dinner.id,
        date: '2027-01-05',
        id: mealtimeId,
        ...given,
        ...('cookIds' in given ? { cookIds: names(given.cookIds) } : {})
      },
      caller
    );
    body(result);
    const sent = replay.puts.mock.calls[0]?.[2] as Schemas['MealInput'];
    expect(sent.mealtimes.map(({ cookIds, helpYourself }) => ({ cookIds, helpYourself }))).toEqual([
      ...cooks,
      { cookIds: names(expected.cookIds), helpYourself: expected.helpYourself }
    ]);
  });

  it('refuses an unknown cook, writing nothing', async () => {
    const sample = sampleHoliday();
    const replay = replaying(sample);
    const result = await createMealtime(replay).run(
      {
        holidayId: sample.holidayId,
        mealId: sample.dinner.id,
        date: '2027-01-05',
        cookIds: [sample.unknown]
      },
      caller
    );
    expect(errorText(result)).toMatch(/No such attendee on this holiday: .*list_attendees/);
    expect(replay.puts).not.toHaveBeenCalled();
  });

  it.each([
    ['before the first', '2027-01-01', ['cat']],
    ['after the last', '2027-01-05', ['cat', 'bob']]
  ] as const)(
    'adds the day %s, at the meal’s time, with the nearest day’s eaters less who’s away',
    async (_, date, eating) => {
      const sample = sampleHoliday();
      const replay = replaying(sample);
      const result = await createMealtime(replay).run(
        { holidayId: sample.holidayId, mealId: sample.dinner.id, date, id: mealtimeId },
        caller
      );
      const stored = [sample.ids.cat, sample.ids.bob];
      const added = {
        id: mealtimeId,
        at: `${date}T18:30`,
        attendeeIds: eating.map((name) => sample.ids[name]),
        cookIds: [],
        helpYourself: false
      };
      const kept = sample.dinner.mealtimes.map(({ id, at }) => ({
        id,
        at,
        attendeeIds: stored,
        cookIds: [],
        helpYourself: false
      }));
      expect(replay.puts).toHaveBeenCalledTimes(1);
      expect(replay.puts).toHaveBeenCalledWith(
        '/holidays/{holidayId}/meals/{id}',
        { holidayId: sample.holidayId, id: sample.dinner.id },
        {
          name: 'Family dinner',
          slot: 'dinner',
          recipeId: sample.ids.stew,
          mealtimes: date < '2027-01-02' ? [added, ...kept] : [...kept, added],
          version: 1
        }
      );
      const answer = body(result);
      expect(answer).toMatchObject({ id: mealtimeId, created: true });
      expect((answer.meal as { mealtimes: unknown[] }).mealtimes).toHaveLength(4);
    }
  );

  it('takes who’s eating as given, in the holiday’s order', async () => {
    const sample = sampleHoliday();
    const replay = replaying(sample);
    const result = await createMealtime(replay).run(
      {
        holidayId: sample.holidayId,
        mealId: sample.breakfast.id,
        date: '2027-01-03',
        attendeeIds: [sample.ids.bob, sample.ids.ann]
      },
      caller
    );
    const { id } = body(result);
    expect(replay.puts.mock.calls[0]?.[2]).toMatchObject({
      mealtimes: [
        sample.breakfast.mealtimes[0],
        { id, at: '2027-01-03T08:00', attendeeIds: [sample.ids.ann, sample.ids.bob] }
      ]
    });
  });

  it.each([
    ['a date the meal already has', '2027-01-03', /already has a mealtime on 2027-01-03/],
    [
      'a date not next to the meal',
      '2027-01-07',
      /2027-01-02 to 2027-01-04.*2027-01-01.*2027-01-05.*create_meal/
    ]
  ])('refuses %s before writing', async (_, date, message) => {
    const sample = sampleHoliday();
    const replay = replaying(sample);
    const result = await createMealtime(replay).run(
      { holidayId: sample.holidayId, mealId: sample.dinner.id, date },
      caller
    );
    expect(errorText(result)).toMatch(message);
    expect(replay.puts).not.toHaveBeenCalled();
  });

  it.each([
    ['a bad date', { date: 'tomorrow' }, /date must be a date/],
    ['attendeeIds that aren’t a list', { attendeeIds: 'all' }, /attendeeIds must be a list/],
    ['cookIds that aren’t a list', { cookIds: 'all' }, /cookIds must be a list/],
    [
      'a repeated cook',
      {
        cookIds: ['0193b000-0000-7000-8000-0000000000aa', '0193b000-0000-7000-8000-0000000000aa']
      },
      /cookIds.*more than once/
    ],
    [
      'a helpYourself that isn’t true or false',
      { helpYourself: 1 },
      /helpYourself must be true or false/
    ],
    ['a bad id', { id: 'day-1' }, /id must be a UUID/]
  ])('refuses %s before reading anything', async (_, change, message) => {
    const sample = sampleHoliday();
    const replay = replaying(sample);
    const result = await createMealtime(replay).run(
      { holidayId: sample.holidayId, mealId: sample.dinner.id, date: '2027-01-05', ...change },
      caller
    );
    expect(errorText(result)).toMatch(message);
    expect(replay.gets).not.toHaveBeenCalled();
  });

  it.each([
    ['attendee', /No such attendee on this holiday: .*list_attendees/],
    ['meal', /No such meal on this holiday: .*get_meals/]
  ] as const)('refuses an unknown %s', async (which, message) => {
    const sample = sampleHoliday();
    const replay = replaying(sample);
    const result = await createMealtime(replay).run(
      {
        holidayId: sample.holidayId,
        mealId: which === 'meal' ? sample.unknown : sample.dinner.id,
        date: '2027-01-05',
        ...(which === 'attendee' ? { attendeeIds: [sample.unknown] } : {})
      },
      caller
    );
    expect(errorText(result)).toMatch(message);
    expect(replay.puts).not.toHaveBeenCalled();
  });

  /** The sample with the dinner's day after already added as `mealtimeId`, as a first call would. */
  function alreadyAdded() {
    const sample = sampleHoliday();
    sample.dinner.mealtimes.push({
      id: mealtimeId,
      at: '2027-01-05T18:30',
      attendeeIds: [sample.ids.bob, sample.ids.cat],
      cookIds: [],
      helpYourself: false
    });
    return sample;
  }

  it.each([
    ['the same eaters by default', {}],
    ['the same eaters given', { attendeeIds: ['cat', 'bob'] }],
    ['the same eaters given with a repeat', { attendeeIds: ['bob', 'cat', 'bob'] }]
  ] as const)(
    'reports success, writing nothing, when a retry with the same id finds the same day and %s',
    async (_, change) => {
      const sample = alreadyAdded();
      const replay = replaying(sample);
      const result = await createMealtime(replay).run(
        {
          holidayId: sample.holidayId,
          mealId: sample.dinner.id,
          date: '2027-01-05',
          id: mealtimeId,
          ...('attendeeIds' in change
            ? { attendeeIds: change.attendeeIds.map((name) => sample.ids[name]) }
            : {})
        },
        caller
      );
      const answer = body(result);
      expect(answer).toMatchObject({ id: mealtimeId, created: false });
      expect(answer.note).toMatch(/already saved/);
      expect(replay.puts).not.toHaveBeenCalled();
    }
  );

  it.each([
    ['another day', { date: '2027-01-01' }],
    ['other eaters', { attendeeIds: ['ann'] }],
    ['fewer eaters, repeated', { attendeeIds: ['bob', 'bob'] }]
  ] as const)('refuses a retry with the same id but %s', async (_, change) => {
    const sample = alreadyAdded();
    const replay = replaying(sample);
    const result = await createMealtime(replay).run(
      {
        holidayId: sample.holidayId,
        mealId: sample.dinner.id,
        date: '2027-01-05',
        id: mealtimeId,
        ...change,
        ...('attendeeIds' in change
          ? { attendeeIds: change.attendeeIds.map((name) => sample.ids[name]) }
          : {})
      },
      caller
    );
    expect(errorText(result)).toMatch(/already holds a different mealtime.*Leave id out/);
    expect(replay.puts).not.toHaveBeenCalled();
  });

  /** The sample with the day after already added as `mealtimeId`, cooked by Bob then Ann, help yourself. */
  function alreadyAddedCooked() {
    const sample = alreadyAdded();
    Object.assign(sample.dinner.mealtimes.at(-1) ?? {}, {
      cookIds: [sample.ids.bob, sample.ids.ann],
      helpYourself: true
    });
    return sample;
  }

  it.each([
    ['the same cooks and help yourself', { cookIds: ['ann', 'bob'], helpYourself: true }, true],
    ['the same cooks in another order', { cookIds: ['bob', 'ann'], helpYourself: true }, true],
    ['other cooks', { cookIds: ['ann'], helpYourself: true }, false],
    ['no cooks', { helpYourself: true }, false],
    ['another help yourself', { cookIds: ['ann', 'bob'], helpYourself: false }, false],
    ['help yourself left to its default', { cookIds: ['ann', 'bob'] }, false]
  ] as const)('a retry with the same id and %s matches: %s', async (_, given, matches) => {
    const sample = alreadyAddedCooked();
    const replay = replaying(sample);
    const result = await createMealtime(replay).run(
      {
        holidayId: sample.holidayId,
        mealId: sample.dinner.id,
        date: '2027-01-05',
        id: mealtimeId,
        ...given,
        ...('cookIds' in given ? { cookIds: given.cookIds.map((name) => sample.ids[name]) } : {})
      },
      caller
    );
    if (matches) {
      expect(body(result)).toMatchObject({ id: mealtimeId, created: false });
    } else {
      expect(errorText(result)).toMatch(/already holds a different mealtime.*Leave id out/);
    }
    expect(replay.puts).not.toHaveBeenCalled();
  });

  it('on a version conflict says nothing was saved and to call it again', async () => {
    const sample = sampleHoliday();
    const replay = replaying(sample, () =>
      Promise.reject(new ApiError(409, 'version-conflict', 'stale'))
    );
    const result = await createMealtime(replay).run(
      { holidayId: sample.holidayId, mealId: sample.dinner.id, date: '2027-01-05' },
      caller
    );
    const text = errorText(result);
    expect(text).toMatch(/someone else changed this meal/i);
    expect(text).toMatch(/create_mealtime again/);
    expect(replay.puts).toHaveBeenCalledTimes(1);
  });

  it('names the id to retry with when the write goes unanswered', async () => {
    const sample = sampleHoliday();
    const replay = replaying(sample, () => Promise.reject(new NetworkError('timeout')));
    const result = await createMealtime(replay).run(
      { holidayId: sample.holidayId, mealId: sample.dinner.id, date: '2027-01-05', id: mealtimeId },
      caller
    );
    expect(errorText(result)).toMatch(new RegExp(`Retry with id ${mealtimeId}`));
  });
});

describe('delete_mealtime', () => {
  it('is destructive, taking the mealtime', () => {
    const tool = deleteMealtime(replaying(sampleHoliday()));
    expect(tool.name).toBe('delete_mealtime');
    expect(tool.annotations).toMatchObject({ readOnlyHint: false, destructiveHint: true });
    expect(tool.inputSchema.required).toEqual(['holidayId', 'mealId', 'mealtimeId']);
    expect(Object.keys(tool.inputSchema.properties)).toEqual(['holidayId', 'mealId', 'mealtimeId']);
  });

  it.each([
    ['first', 0],
    ['last', 2]
  ] as const)('removes the %s day, answering with it and the meal', async (_, index) => {
    const sample = sampleHoliday();
    const replay = replaying(sample);
    const removed = sample.dinner.mealtimes[index];
    const result = await deleteMealtime(replay).run(
      { holidayId: sample.holidayId, mealId: sample.dinner.id, mealtimeId: removed?.id },
      caller
    );
    const stored = [sample.ids.cat, sample.ids.bob];
    expect(replay.puts.mock.calls[0]?.[2]).toEqual({
      name: 'Family dinner',
      slot: 'dinner',
      recipeId: sample.ids.stew,
      mealtimes: sample.dinner.mealtimes
        .filter((mealtime) => mealtime !== removed)
        .map(({ id, at }) => ({ id, at, attendeeIds: stored, cookIds: [], helpYourself: false })),
      version: 1
    });
    const answer = body(result);
    expect(answer.deleted).toEqual({
      id: removed?.id,
      at: removed?.at,
      attendeeIds: stored,
      cookIds: [],
      helpYourself: false
    });
    expect((answer.meal as { mealtimes: unknown[] }).mealtimes).toHaveLength(2);
  });

  it('keeps the other days’ cooks and help yourself, answering with the removed day’s', async () => {
    const sample = sampleHoliday();
    const cooks = withCooks(sample);
    const replay = replaying(sample);
    const result = await deleteMealtime(replay).run(
      {
        holidayId: sample.holidayId,
        mealId: sample.dinner.id,
        mealtimeId: sample.dinner.mealtimes[0]?.id
      },
      caller
    );
    const answer = body(result);
    const sent = replay.puts.mock.calls[0]?.[2] as Schemas['MealInput'];
    expect(sent.mealtimes.map(({ cookIds, helpYourself }) => ({ cookIds, helpYourself }))).toEqual(
      cooks.slice(1)
    );
    expect(answer.deleted).toMatchObject(cooks[0] ?? {});
  });

  it('refuses a middle day, saying it would split the meal, with nothing sent', async () => {
    const sample = sampleHoliday();
    const replay = replaying(sample);
    const result = await deleteMealtime(replay).run(
      {
        holidayId: sample.holidayId,
        mealId: sample.dinner.id,
        mealtimeId: sample.dinner.mealtimes[1]?.id
      },
      caller
    );
    const text = errorText(result);
    expect(text).toMatch(/two meals/);
    expect(text).toMatch(/create_meal/);
    expect(replay.puts).not.toHaveBeenCalled();
  });

  it('refuses a meal’s only mealtime, pointing at delete_meal', async () => {
    const sample = sampleHoliday();
    const replay = replaying(sample);
    const result = await deleteMealtime(replay).run(
      {
        holidayId: sample.holidayId,
        mealId: sample.breakfast.id,
        mealtimeId: sample.breakfast.mealtimes[0]?.id
      },
      caller
    );
    expect(errorText(result)).toMatch(/delete_meal/);
    expect(replay.puts).not.toHaveBeenCalled();
  });

  it('refuses an unknown mealtime, naming get_meals', async () => {
    const sample = sampleHoliday();
    const replay = replaying(sample);
    const result = await deleteMealtime(replay).run(
      { holidayId: sample.holidayId, mealId: sample.dinner.id, mealtimeId: sample.unknown },
      caller
    );
    expect(errorText(result)).toMatch(/No such mealtime on this meal: .*get_meals/);
    expect(replay.puts).not.toHaveBeenCalled();
  });

  it('on a version conflict says nothing was saved and to call it again', async () => {
    const sample = sampleHoliday();
    const replay = replaying(sample, () =>
      Promise.reject(new ApiError(409, 'version-conflict', 'stale'))
    );
    const result = await deleteMealtime(replay).run(
      {
        holidayId: sample.holidayId,
        mealId: sample.dinner.id,
        mealtimeId: sample.dinner.mealtimes[0]?.id
      },
      caller
    );
    expect(errorText(result)).toMatch(/delete_mealtime again/);
  });
});
