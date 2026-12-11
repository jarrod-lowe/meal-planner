import { describe, expect, it } from 'vitest';
import type { Schemas } from '#lib/api/client.js';
import type { Shortfall } from '#lib/engine/index.js';
import { meta } from '#lib/test/holiday.js';
import { next48Hours, type Next48Item } from './next-48-hours.js';

const ann = {
  id: '0190a0b0-0000-7000-8000-0000000000a1',
  name: 'Ann',
  awayDates: [],
  version: 1,
  ...meta
};
const bob = {
  id: '0190a0b0-0000-7000-8000-0000000000a2',
  name: 'Bob',
  awayDates: [],
  version: 1,
  ...meta
};

function meal(
  id: string,
  name: string,
  ats: string[],
  slot: Schemas['MealSlot'] = 'dinner'
): Schemas['Meal'] {
  return {
    id: `0190a0b0-0000-7000-8000-0000000c00${id}`,
    name,
    slot,
    recipeId: null,
    mealtimes: ats.map((at, n) => ({
      id: `0190a0b0-0000-7000-8000-0000000d${id}0${n}`,
      at,
      attendeeIds: [ann.id, bob.id],
      cookIds: [],
      helpYourself: false
    })),
    version: 1,
    ...meta
  };
}

const trip = (id: string, name: string, at: string): Schemas['ShoppingTrip'] => ({
  id: `0190a0b0-0000-7000-8000-0000000000${id}`,
  name,
  at,
  sections: ['pantry'],
  status: 'planned',
  version: 1,
  ...meta
});

const shortfall = (m: Schemas['Meal'], ingredientId: string): Shortfall => {
  const mealtime = m.mealtimes[0];
  if (!mealtime) throw new Error('no mealtime');
  return {
    mealtimeId: mealtime.id,
    mealId: m.id,
    ingredientId,
    at: mealtime.at,
    needed: 2,
    available: 1,
    missing: 1,
    past: false
  };
};

/** Each item as "at name". */
const listed = (items: readonly Next48Item[]) =>
  items.map((item) => `${item.at} ${item.kind === 'trip' ? item.trip.name : item.meal.name}`);

describe('next48Hours', () => {
  it('lists mealtimes and trips from now to the same time two days on', () => {
    const items = next48Hours(
      {
        meals: [
          meal('01', 'Old dinner', ['2026-12-29T18:00']),
          meal('02', 'Lunch now', ['2026-12-30T12:00'], 'lunch'),
          meal('03', 'Dinner', ['2026-12-30T18:00', '2027-01-01T11:59', '2027-01-01T12:00'])
        ],
        trips: [
          trip('b1', 'Missed shop', '2026-12-30T11:59'),
          trip('b2', 'Top-up', '2026-12-31T09:00'),
          trip('b3', 'Too late', '2027-01-01T12:00')
        ],
        attendees: [ann, bob],
        shortfalls: []
      },
      '2026-12-30T12:00'
    );

    expect(listed(items)).toEqual([
      '2026-12-30T12:00 Lunch now',
      '2026-12-30T18:00 Dinner',
      '2026-12-31T09:00 Top-up',
      '2027-01-01T11:59 Dinner'
    ]);
  });

  it('runs across a month end', () => {
    const items = next48Hours(
      {
        meals: [meal('01', 'Dinner', ['2027-01-31T18:00', '2027-02-02T07:59', '2027-02-02T08:00'])],
        trips: [trip('b1', 'Big shop', '2027-02-01T10:00')],
        attendees: [ann],
        shortfalls: []
      },
      '2027-01-31T08:00'
    );

    expect(listed(items)).toEqual([
      '2027-01-31T18:00 Dinner',
      '2027-02-01T10:00 Big shop',
      '2027-02-02T07:59 Dinner'
    ]);
  });

  it('puts a trip before a mealtime at the same time', () => {
    const items = next48Hours(
      {
        meals: [meal('01', 'Dinner', ['2026-12-30T18:00'])],
        trips: [trip('b1', 'Corner dairy', '2026-12-30T18:00')],
        attendees: [],
        shortfalls: []
      },
      '2026-12-30T12:00'
    );

    expect(listed(items)).toEqual(['2026-12-30T18:00 Corner dairy', '2026-12-30T18:00 Dinner']);
  });

  it('orders parallel meals as the planner does, by meal ID', () => {
    // Dinner B was made first, so the planner shows it first.
    const dinnerA = meal('02', 'Dinner A', ['2026-12-30T18:00']);
    const dinnerB = meal('01', 'Dinner B', ['2026-12-30T18:00']);

    const items = next48Hours(
      { meals: [dinnerA, dinnerB], trips: [], attendees: [], shortfalls: [] },
      '2026-12-30T12:00'
    );

    expect(listed(items)).toEqual(['2026-12-30T18:00 Dinner B', '2026-12-30T18:00 Dinner A']);
  });

  it('orders trips at the same time by name', () => {
    const items = next48Hours(
      {
        meals: [],
        trips: [
          trip('b1', 'Top-up', '2026-12-30T18:00'),
          trip('b2', 'Big shop', '2026-12-30T18:00')
        ],
        attendees: [],
        shortfalls: []
      },
      '2026-12-30T12:00'
    );

    expect(listed(items)).toEqual(['2026-12-30T18:00 Big shop', '2026-12-30T18:00 Top-up']);
  });

  it('gives a mealtime its servings and how many ingredients it is short of', () => {
    const dinner = meal('01', 'Dinner', ['2026-12-30T18:00']);
    const lunch = meal('02', 'Lunch', ['2026-12-31T12:00'], 'lunch');
    const beans = '0190a0b0-0000-7000-8000-000000000101';
    const rice = '0190a0b0-0000-7000-8000-000000000102';

    const items = next48Hours(
      {
        meals: [dinner, lunch],
        trips: [],
        attendees: [ann],
        shortfalls: [shortfall(dinner, beans), shortfall(dinner, rice), shortfall(dinner, beans)]
      },
      '2026-12-30T12:00'
    );

    expect(
      items.map((item) => (item.kind === 'mealtime' ? [item.servings, item.shortCount] : []))
    ).toEqual([
      [1, 2],
      [1, 0]
    ]);
  });

  it('lists a mealtime’s eaters once each, in attendee order, with their indexes', () => {
    const dinner = meal('01', 'Dinner', ['2026-12-30T18:00']);
    const mealtime = dinner.mealtimes[0];
    if (!mealtime) throw new Error('no mealtime');
    const outOfOrder = {
      ...dinner,
      mealtimes: [{ ...mealtime, attendeeIds: [bob.id, 'not-an-attendee', ann.id, bob.id] }]
    };

    const items = next48Hours(
      { meals: [outOfOrder], trips: [], attendees: [ann, bob], shortfalls: [] },
      '2026-12-30T12:00'
    );

    expect(items.map((item) => (item.kind === 'mealtime' ? item.eaters : []))).toEqual([
      [
        { attendee: ann, index: 0 },
        { attendee: bob, index: 1 }
      ]
    ]);
  });

  it('is empty with nothing in the next 48 hours', () => {
    const items = next48Hours(
      {
        meals: [meal('01', 'Dinner', ['2027-01-05T18:00'])],
        trips: [trip('b1', 'Big shop', '2026-12-01T10:00')],
        attendees: [],
        shortfalls: []
      },
      '2026-12-30T12:00'
    );

    expect(items).toEqual([]);
  });
});

describe('next48Hours diet notes', () => {
  const lasagne = {
    id: '0190a0b0-0000-7000-8000-0000000000e1',
    suitability: { vegetarian: 'adaptable' as const }
  };
  const vegAnn = { ...ann, dietaryNeeds: ['vegetarian' as const] };

  it('gives each mealtime its diet notes for the meal’s recipe', () => {
    const dinner = { ...meal('01', 'Dinner', ['2026-12-30T18:00']), recipeId: lasagne.id };
    const lunch = meal('02', 'Lunch', ['2026-12-30T12:30'], 'lunch');
    const items = next48Hours(
      {
        meals: [dinner, lunch],
        trips: [],
        attendees: [vegAnn, bob],
        shortfalls: [],
        recipes: new Map([[lasagne.id, lasagne]])
      },
      '2026-12-30T12:00'
    );

    expect(items.map((item) => (item.kind === 'mealtime' ? item.diet : null))).toEqual([
      [],
      [{ attendee: vegAnn, need: 'vegetarian', suitability: 'adaptable' }]
    ]);
  });
});

describe('next48Hours cooks', () => {
  const cat = { ...ann, id: '0190a0b0-0000-7000-8000-0000000000a3', name: 'Cat' };

  const itemWith = (fields: Partial<Schemas['Mealtime']>) => {
    const dinner = meal('01', 'Dinner', ['2026-12-30T18:00']);
    const mealtime = dinner.mealtimes[0];
    if (!mealtime) throw new Error('no mealtime');
    const [item] = next48Hours(
      {
        meals: [{ ...dinner, mealtimes: [{ ...mealtime, ...fields }] }],
        trips: [],
        attendees: [ann, bob, cat],
        shortfalls: []
      },
      '2026-12-30T12:00'
    );
    if (item?.kind !== 'mealtime') throw new Error('no mealtime item');
    return item;
  };

  it('lists a mealtime’s cooks once each, in attendee order, skipping unknown IDs', () => {
    const item = itemWith({ cookIds: [bob.id, 'not-an-attendee', ann.id, bob.id] });

    expect(item.cooks).toEqual([
      { attendee: ann, index: 0 },
      { attendee: bob, index: 1 }
    ]);
    expect(item.helpYourself).toBe(false);
  });

  it('shows a cook who isn’t eating, without adding them to the eaters or servings', () => {
    const item = itemWith({ attendeeIds: [ann.id], cookIds: [cat.id] });

    expect(item.cooks).toEqual([{ attendee: cat, index: 2 }]);
    expect(item.eaters).toEqual([{ attendee: ann, index: 0 }]);
    expect(item.servings).toBe(1);
  });

  it('gives no cooks when there are none, or only deleted ones', () => {
    expect(itemWith({ cookIds: [] }).cooks).toEqual([]);
    expect(itemWith({ cookIds: ['not-an-attendee'] }).cooks).toEqual([]);
  });

  it('gives the mealtime’s help yourself', () => {
    expect(itemWith({ helpYourself: true }).helpYourself).toBe(true);
  });
});
