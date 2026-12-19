import { describe, expect, it, vi } from 'vitest';
import { ApiError, type ApiClient } from '#lib/api/core.js';
import type { Catalogue, HolidayFacts } from '#lib/engine/index.js';
import { factsBuilder } from '#lib/engine/test/facts-builder.js';
import type { Replay } from './api.js';
import {
  getHolidayShopping,
  getMeals,
  getShoppingList,
  getShortfalls,
  getStock,
  getTrips,
  searchCatalogue
} from './reads.js';
import type { Tool, ToolResult } from './tools.js';

const caller = { sub: 'user-1', token: 'the-token' };

/** Fri 1 Jan 2027, 20:00 in Auckland (UTC+13). */
const evening = () => new Date('2027-01-01T07:00:00Z');

/** A replay answering the holiday and catalogue GETs from the builder's output. */
function replaying(built: { facts: HolidayFacts; catalogue: Catalogue }) {
  const get = vi.fn((path: string, params?: { holidayId?: string }) => {
    if (path === '/catalogue') return Promise.resolve(built.catalogue);
    if (path === '/holidays/{holidayId}' && params?.holidayId === built.facts.holiday.id) {
      return Promise.resolve({ ...built.facts, members: [{ sub: 'user-1' }] });
    }
    return Promise.reject(new ApiError(403, 'not-a-member', 'raw'));
  });
  const unused = () => Promise.reject(new Error('not replayed'));
  const replay: Replay = () => ({ get, put: unused, del: unused }) as unknown as ApiClient;
  return Object.assign(replay, { get });
}

const run = (tool: Tool, args: Record<string, unknown>) => tool.run(args, caller);
const body = (result: ToolResult): unknown => {
  expect(result.isError).toBeUndefined();
  return JSON.parse(result.content[0]?.text ?? '');
};

/**
 * Three people; Bolognese for 4 (500 g mince, 2 onions). A named dinner on
 * Friday for all three, a nameless Bolognese dinner on Saturday for two, a
 * nameless lunch with no recipe on Saturday, and a Saturday breakfast named
 * Brekkie. Big shop (every section) is Friday morning, still planned; the
 * Corner dairy (dairy only) is Saturday morning.
 */
function sampleHoliday() {
  const b = factsBuilder();
  const [ann, bob, cat] = b.attendees('Ann', 'Bob', 'Cat');
  const mince = b.ingredient('Mince', 'g', 'meat-fish');
  const onion = b.ingredient('Onion', 'each', 'produce');
  const milkL = b.ingredient('Milk', 'l', 'dairy');
  const bolognese = b.recipe('Bolognese', 4, [
    [mince, 500],
    [onion, 2]
  ]);
  const welcome = b.meal({
    slot: 'dinner',
    name: 'Welcome dinner',
    at: '2027-01-01T18:30',
    recipe: bolognese,
    eaters: [ann, bob, cat]
  });
  const saturdayDinner = b.meal({
    slot: 'dinner',
    name: '',
    at: '2027-01-02T18:30',
    recipe: bolognese,
    eaters: [ann, bob]
  });
  const lunch = b.meal({ slot: 'lunch', name: '', at: '2027-01-02T12:00', eaters: [ann] });
  const brekkie = b.meal({ slot: 'breakfast', name: 'Brekkie', at: '2027-01-02T08:00' });
  const bigShop = b.trip('Big shop', '2027-01-01T10:00');
  const dairy = b.trip('Corner dairy', '2027-01-02T09:00', ['dairy']);
  return {
    b,
    ids: { ann, bob, cat, mince, onion, milkL, bolognese },
    meals: { welcome, saturdayDinner, lunch, brekkie },
    trips: { bigShop, dairy }
  };
}

describe('read tools', () => {
  const holidayId = factsBuilder().build().facts.holiday.id;

  it.each([
    ['get_meals', getMeals],
    ['get_trips', getTrips],
    ['get_shortfalls', getShortfalls],
    ['get_stock', getStock],
    ['get_holiday_shopping', getHolidayShopping]
  ] as const)('%s is read-only and requires a holidayId', (name, make) => {
    const tool = make(replaying(factsBuilder().build()), evening);
    expect(tool.name).toBe(name);
    expect(tool.annotations).toMatchObject({ readOnlyHint: true });
    expect(tool.inputSchema.required).toContain('holidayId');
    expect(tool.inputSchema.additionalProperties).toBe(false);
  });

  it.each([
    ['get_meals', getMeals],
    ['get_trips', getTrips],
    ['get_shortfalls', getShortfalls],
    ['get_stock', getStock],
    ['get_shopping_list', getShoppingList],
    ['get_holiday_shopping', getHolidayShopping]
  ] as const)('%s says “no such holiday” for one the caller can’t see', async (_, make) => {
    const replay = replaying(factsBuilder().build());
    const result = await run(make(replay, evening), {
      holidayId: 'nope',
      tripId: 'nope'
    });
    expect(result.isError).toBe(true);
    expect(result.content[0]?.text).toMatch(/no such holiday/i);
    expect(result.content[0]?.text).toContain('nope');
    expect(result.content[0]?.text).not.toContain('raw');
  });

  it('asks for a holidayId when it’s missing', async () => {
    const result = await run(getMeals(replaying(factsBuilder().build()), evening), {});
    expect(result.isError).toBe(true);
    expect(result.content[0]?.text).toMatch(/holidayId/);
  });

  it('fetches the holiday and the catalogue once each, with the caller’s token', async () => {
    const built = factsBuilder().build();
    const replay = replaying(built);
    await run(getMeals(replay, evening), { holidayId });
    expect(replay.get).toHaveBeenCalledTimes(2);
    expect(replay.get).toHaveBeenCalledWith('/holidays/{holidayId}', { holidayId });
    expect(replay.get).toHaveBeenCalledWith('/catalogue');
  });
});

describe('get_meals', () => {
  it('marks an attendee eating on a day they’re away', async () => {
    const { b, ids, meals } = sampleHoliday();
    const built = b.build();
    built.facts.attendees = built.facts.attendees.map((attendee) =>
      attendee.id === ids.bob
        ? { ...attendee, awayDates: [{ from: '2027-01-01', to: '2027-01-01' }] }
        : attendee
    );
    const result = await run(getMeals(replaying(built), evening), {
      holidayId: built.facts.holiday.id
    });
    const { meals: listed } = body(result) as {
      meals: { id: string; mealtimes: { attendees: unknown[] }[] }[];
    };
    expect(listed.find((meal) => meal.id === meals.welcome.id)?.mealtimes[0]?.attendees).toEqual([
      { id: ids.ann, name: 'Ann' },
      { id: ids.bob, name: 'Bob', away: true },
      { id: ids.cat, name: 'Cat' }
    ]);
    expect(
      listed.find((meal) => meal.id === meals.saturdayDinner.id)?.mealtimes[0]?.attendees
    ).toEqual([
      { id: ids.ann, name: 'Ann' },
      { id: ids.bob, name: 'Bob' }
    ]);
  });

  /** The sample holiday with dietary needs, and Bolognese's suitability set. */
  function withDiets(suitability: Record<string, string>) {
    const { b, ids, meals } = sampleHoliday();
    const built = b.build();
    const needs: Record<string, string[]> = {
      [ids.ann]: ['lactose-intolerant', 'vegetarian'],
      [ids.bob]: ['vegetarian']
    };
    built.facts.attendees = built.facts.attendees.map((attendee) => ({
      ...attendee,
      dietaryNeeds: (needs[attendee.id] ?? []) as typeof attendee.dietaryNeeds
    }));
    built.catalogue.recipes = built.catalogue.recipes.map((recipe) => ({
      ...recipe,
      suitability: suitability
    }));
    return { built, ids, meals };
  }

  type Listed = {
    meals: { id: string; mealtimes: { attendees: unknown[]; dietNotes?: unknown[] }[] }[];
  };

  it('gives attendees’ dietary needs, and diet notes where the recipe is unsuitable or adaptable', async () => {
    const { built, ids, meals } = withDiets({
      vegetarian: 'unsuitable',
      'lactose-intolerant': 'adaptable'
    });
    const result = await run(getMeals(replaying(built), evening), {
      holidayId: built.facts.holiday.id
    });
    const { meals: listed } = body(result) as Listed;
    const welcome = listed.find((meal) => meal.id === meals.welcome.id)?.mealtimes[0];
    expect(welcome?.attendees).toEqual([
      { id: ids.ann, name: 'Ann', dietaryNeeds: ['vegetarian', 'lactose-intolerant'] },
      { id: ids.bob, name: 'Bob', dietaryNeeds: ['vegetarian'] },
      { id: ids.cat, name: 'Cat' }
    ]);
    expect(welcome?.dietNotes).toEqual([
      { attendeeId: ids.ann, name: 'Ann', need: 'vegetarian', suitability: 'unsuitable' },
      { attendeeId: ids.ann, name: 'Ann', need: 'lactose-intolerant', suitability: 'adaptable' },
      { attendeeId: ids.bob, name: 'Bob', need: 'vegetarian', suitability: 'unsuitable' }
    ]);
    const lunch = listed.find((meal) => meal.id === meals.lunch.id)?.mealtimes[0];
    expect(lunch).not.toHaveProperty('dietNotes');
  });

  it('gives no diet note for a need the recipe suits or hasn’t set', async () => {
    const { built, meals } = withDiets({ vegetarian: 'suits' });
    const result = await run(getMeals(replaying(built), evening), {
      holidayId: built.facts.holiday.id
    });
    const { meals: listed } = body(result) as Listed;
    expect(listed.find((meal) => meal.id === meals.welcome.id)?.mealtimes[0]).not.toHaveProperty(
      'dietNotes'
    );
  });

  it('lists meals in planner order, labelled as the app labels them', async () => {
    const { b, ids, meals } = sampleHoliday();
    const built = b.build();
    const result = await run(getMeals(replaying(built), evening), {
      holidayId: built.facts.holiday.id
    });
    const mealtime = (meal: (typeof meals)[keyof typeof meals]) => meal.mealtimes[0]?.id;
    expect(body(result)).toEqual({
      holiday: { id: built.facts.holiday.id, name: 'Test holiday' },
      meals: [
        {
          id: meals.welcome.id,
          label: 'Welcome dinner',
          slot: 'dinner',
          recipe: 'Bolognese',
          mealtimes: [
            {
              id: mealtime(meals.welcome),
              at: '2027-01-01T18:30',
              label: 'Welcome dinner · Dinner, Fri 1 Jan',
              eating: 3,
              attendees: [
                { id: ids.ann, name: 'Ann' },
                { id: ids.bob, name: 'Bob' },
                { id: ids.cat, name: 'Cat' }
              ]
            }
          ]
        },
        {
          id: meals.brekkie.id,
          label: 'Brekkie',
          slot: 'breakfast',
          recipe: null,
          mealtimes: [
            {
              id: mealtime(meals.brekkie),
              at: '2027-01-02T08:00',
              label: 'Brekkie · Breakfast, Sat 2 Jan',
              eating: 0,
              attendees: []
            }
          ]
        },
        {
          id: meals.lunch.id,
          label: 'Lunch',
          slot: 'lunch',
          recipe: null,
          mealtimes: [
            {
              id: mealtime(meals.lunch),
              at: '2027-01-02T12:00',
              label: 'Lunch, Sat 2 Jan',
              eating: 1,
              attendees: [{ id: ids.ann, name: 'Ann' }]
            }
          ]
        },
        {
          id: meals.saturdayDinner.id,
          label: 'Bolognese',
          slot: 'dinner',
          recipe: 'Bolognese',
          mealtimes: [
            {
              id: mealtime(meals.saturdayDinner),
              at: '2027-01-02T18:30',
              label: 'Bolognese · Dinner, Sat 2 Jan',
              eating: 2,
              attendees: [
                { id: ids.ann, name: 'Ann' },
                { id: ids.bob, name: 'Bob' }
              ]
            }
          ]
        }
      ]
    });
  });

  it('breaks a tie in time by slot, as the planner does, not by name', async () => {
    const b = factsBuilder();
    const snack = b.meal({ slot: 'snacks', name: 'Apples', at: '2027-01-01T12:00' });
    const lunch = b.meal({ slot: 'lunch', name: 'Zucchini slice', at: '2027-01-01T12:00' });
    const built = b.build();
    const result = body(
      await run(getMeals(replaying(built), evening), { holidayId: built.facts.holiday.id })
    ) as { meals: { id: string }[] };
    expect(result.meals.map((meal) => meal.id)).toEqual([lunch.id, snack.id]);
  });

  it('counts and lists only attendees the holiday still has as eating', async () => {
    const b = factsBuilder();
    const [ann, bob] = b.attendees('Ann', 'Bob');
    b.meal({ slot: 'dinner', name: 'Roast', at: '2027-01-01T18:00', eaters: [ann, bob] });
    const built = b.build();
    // Deleting an attendee doesn't take them off mealtimes.
    built.facts.attendees = built.facts.attendees.filter((each) => each.id !== bob);
    const result = body(
      await run(getMeals(replaying(built), evening), { holidayId: built.facts.holiday.id })
    ) as { meals: { mealtimes: { eating: number; attendees: unknown[] }[] }[] };
    expect(result.meals[0]?.mealtimes[0]?.eating).toBe(1);
    expect(result.meals[0]?.mealtimes[0]?.attendees).toEqual([{ id: ann, name: 'Ann' }]);
  });

  it('lists who is eating in the holiday’s attendee order, as the app does', async () => {
    const b = factsBuilder();
    const [ann, bob, cat] = b.attendees('Ann', 'Bob', 'Cat');
    b.meal({ slot: 'dinner', name: 'Roast', at: '2027-01-01T18:00', eaters: [cat, ann, bob] });
    const built = b.build();
    const result = body(
      await run(getMeals(replaying(built), evening), { holidayId: built.facts.holiday.id })
    ) as { meals: { mealtimes: { attendees: { name: string }[] }[] }[] };
    expect(result.meals[0]?.mealtimes[0]?.attendees.map((each) => each.name)).toEqual([
      'Ann',
      'Bob',
      'Cat'
    ]);
  });

  it('lists every mealtime of a meal over several days', async () => {
    const b = factsBuilder();
    b.meal({ slot: 'breakfast', name: 'Cereal', ats: ['2027-01-02T08:00', '2027-01-01T08:00'] });
    const built = b.build();
    const result = body(
      await run(getMeals(replaying(built), evening), { holidayId: built.facts.holiday.id })
    ) as { meals: { mealtimes: { label: string }[] }[] };
    expect(result.meals[0]?.mealtimes.map((each) => each.label)).toEqual([
      'Cereal · Breakfast, Fri 1 Jan',
      'Cereal · Breakfast, Sat 2 Jan'
    ]);
  });
});

describe('get_meals filters', () => {
  type Shown = {
    meals: { id: string; mealtimes: { id: string; at: string; [key: string]: unknown }[] }[];
  };

  /** The sample holiday with the welcome dinner on Friday, Saturday and Sunday. */
  function threeDayWelcome() {
    const { b, ids, meals } = sampleHoliday();
    const built = b.build();
    built.facts.meals = built.facts.meals.map((meal) =>
      meal.id === meals.welcome.id
        ? {
            ...meal,
            mealtimes: ['2027-01-01', '2027-01-02', '2027-01-03'].map((date, index) => ({
              id: `0193a000-0000-7000-8000-00000000c00${index}`,
              at: `${date}T18:30`,
              attendeeIds: [ids.ann, ids.bob, ids.cat],
              cookIds: [],
              helpYourself: false
            }))
          }
        : meal
    );
    return { built, ids, meals };
  }

  const shown = async (built: ReturnType<typeof threeDayWelcome>['built'], args: object) =>
    body(
      await run(getMeals(replaying(built), evening), {
        holidayId: built.facts.holiday.id,
        ...args
      })
    ) as Shown;

  it('takes from, to, slot and compact', () => {
    const tool = getMeals(replaying(factsBuilder().build()), evening);
    expect(Object.keys(tool.inputSchema.properties)).toEqual([
      'holidayId',
      'from',
      'to',
      'slot',
      'compact'
    ]);
    expect(tool.inputSchema.required).toEqual(['holidayId']);
  });

  it('says a hidden recipe is flagged recipeHidden', () => {
    const tool = getMeals(replaying(factsBuilder().build()), evening);
    expect(tool.description).toMatch(/recipeHidden: true[^.]*hidden/);
  });

  it('describes cooks and helpYourself, full and compact, as only labels', () => {
    const tool = getMeals(replaying(factsBuilder().build()), evening);
    expect(tool.description).toMatch(/cooks/);
    expect(tool.description).toMatch(/helpYourself: true/);
    expect(tool.description).toMatch(/only labels/);
    expect(JSON.stringify(tool.inputSchema.properties.compact)).toMatch(/cooks/);
  });

  it('gives cooks and helpYourself, full and compact', async () => {
    const { built, ids, meals } = threeDayWelcome();
    built.facts.meals = built.facts.meals.map((meal) =>
      meal.id === meals.welcome.id
        ? {
            ...meal,
            mealtimes: meal.mealtimes.map((mealtime, index) =>
              index === 0
                ? { ...mealtime, cookIds: [ids.cat, ids.ann], helpYourself: true }
                : mealtime
            )
          }
        : meal
    );
    const full = await shown(built, { to: '2027-01-02' });
    const welcome = full.meals.find((meal) => meal.id === meals.welcome.id);
    expect(welcome?.mealtimes[0]).toMatchObject({
      cooks: [
        { id: ids.ann, name: 'Ann' },
        { id: ids.cat, name: 'Cat' }
      ],
      helpYourself: true
    });
    expect(welcome?.mealtimes[1]).not.toHaveProperty('cooks');
    expect(welcome?.mealtimes[1]).not.toHaveProperty('helpYourself');
    const compact = await shown(built, { to: '2027-01-02', compact: true });
    expect(compact.meals.find((meal) => meal.id === meals.welcome.id)?.mealtimes[0]).toMatchObject({
      cooks: ['Ann', 'Cat'],
      helpYourself: true
    });
  });

  it('keeps only the mealtimes from and to the dates given, inclusive, leaving out meals with none', async () => {
    const { built, meals } = threeDayWelcome();
    const { meals: listed } = await shown(built, { from: '2027-01-02', to: '2027-01-02' });
    expect(listed.map((meal) => meal.id)).toEqual([
      meals.brekkie.id,
      meals.lunch.id,
      meals.welcome.id,
      meals.saturdayDinner.id
    ]);
    const welcome = listed.find((meal) => meal.id === meals.welcome.id);
    expect(welcome?.mealtimes.map((each) => each.at)).toEqual(['2027-01-02T18:30']);
  });

  it.each([
    [{ from: '2027-01-03' }, ['2027-01-03T18:30']],
    [{ to: '2027-01-01' }, ['2027-01-01T18:30']],
    [
      { from: '2027-01-01', to: '2027-01-03' },
      ['2027-01-01T18:30', '2027-01-02T18:30', '2027-01-03T18:30']
    ]
  ])('with %j keeps the welcome dinner’s mealtimes %j', async (range, ats) => {
    const { built, meals } = threeDayWelcome();
    const { meals: listed } = await shown(built, range);
    const welcome = listed.find((meal) => meal.id === meals.welcome.id);
    expect(welcome?.mealtimes.map((each) => each.at)).toEqual(ats);
  });

  it('leaves out every meal outside the range', async () => {
    const { built } = threeDayWelcome();
    const { meals: listed } = await shown(built, { from: '2027-01-04' });
    expect(listed).toEqual([]);
  });

  it('keeps one slot', async () => {
    const { built, meals } = threeDayWelcome();
    const { meals: listed } = await shown(built, { slot: 'dinner', to: '2027-01-02' });
    expect(listed.map((meal) => meal.id)).toEqual([meals.welcome.id, meals.saturdayDinner.id]);
    expect(listed[0]?.mealtimes).toHaveLength(2);
  });

  it('compact drops each mealtime’s attendees, keeping eating, diet notes and who’s away', async () => {
    const { b, ids, meals } = sampleHoliday();
    const built = b.build();
    built.facts.attendees = built.facts.attendees.map((attendee) =>
      attendee.id === ids.bob
        ? {
            ...attendee,
            dietaryNeeds: ['vegetarian'],
            awayDates: [{ from: '2027-01-01', to: '2027-01-01' }]
          }
        : attendee
    );
    built.catalogue.recipes = built.catalogue.recipes.map((recipe) => ({
      ...recipe,
      suitability: { vegetarian: 'unsuitable' }
    }));
    const { meals: listed } = await shown(built, { compact: true });
    const welcome = listed.find((meal) => meal.id === meals.welcome.id);
    expect(welcome).toEqual({
      id: meals.welcome.id,
      label: 'Welcome dinner',
      slot: 'dinner',
      recipe: 'Bolognese',
      mealtimes: [
        {
          id: meals.welcome.mealtimes[0]?.id,
          at: '2027-01-01T18:30',
          label: 'Welcome dinner · Dinner, Fri 1 Jan',
          eating: 3,
          away: ['Bob'],
          dietNotes: [
            { attendeeId: ids.bob, name: 'Bob', need: 'vegetarian', suitability: 'unsuitable' }
          ]
        }
      ]
    });
    const lunch = listed.find((meal) => meal.id === meals.lunch.id);
    expect(lunch?.mealtimes[0]).toEqual({
      id: meals.lunch.mealtimes[0]?.id,
      at: '2027-01-02T12:00',
      label: 'Lunch, Sat 2 Jan',
      eating: 1
    });
  });

  it('compact: false is the full view', async () => {
    const { built } = threeDayWelcome();
    expect(await shown(built, { compact: false })).toEqual(await shown(built, {}));
  });

  it.each([
    [{ from: '2 Jan' }, /from must be a date, YYYY-MM-DD/],
    [{ to: '2027-02-30' }, /to must be a date, YYYY-MM-DD/],
    [{ from: '2027-01-03', to: '2027-01-02' }, /to can’t be before from/],
    [{ slot: 'brunch' }, /slot must be one of breakfast, /],
    [{ compact: 'yes' }, /compact must be true or false/]
  ])('refuses %j before reading', async (args, text) => {
    const built = factsBuilder().build();
    const replay = replaying(built);
    const result = await run(getMeals(replay, evening), {
      holidayId: built.facts.holiday.id,
      ...args
    });
    expect(result.isError).toBe(true);
    expect(result.content[0]?.text).toMatch(text);
    expect(replay.get).not.toHaveBeenCalled();
  });
});

describe('get_trips', () => {
  it('lists trips by time with sections, status, item count and whether one is unfinished', async () => {
    const { b, trips } = sampleHoliday();
    const done = b.trip('Bakery run', '2027-01-01T09:00', ['bakery'], { status: 'done' });
    const built = b.build();
    const result = await run(getTrips(replaying(built), evening), {
      holidayId: built.facts.holiday.id
    });
    expect(body(result)).toEqual({
      trips: [
        {
          id: done.id,
          name: 'Bakery run',
          at: '2027-01-01T09:00',
          sections: 'Bakery',
          status: 'done',
          notFinished: false,
          items: 0
        },
        {
          id: trips.bigShop.id,
          name: 'Big shop',
          at: '2027-01-01T10:00',
          sections: 'All sections',
          status: 'planned',
          notFinished: true,
          items: 2
        },
        {
          id: trips.dairy.id,
          name: 'Corner dairy',
          at: '2027-01-02T09:00',
          sections: 'Dairy',
          status: 'planned',
          notFinished: false,
          items: 0
        }
      ]
    });
  });
});

describe('get_shopping_list', () => {
  it('requires a holidayId and a tripId', () => {
    const tool = getShoppingList(replaying(factsBuilder().build()), evening);
    expect(tool.name).toBe('get_shopping_list');
    expect(tool.annotations).toMatchObject({ readOnlyHint: true });
    expect(tool.inputSchema.required).toEqual(['holidayId', 'tripId']);
  });

  it('groups a planned trip’s list by shop section, with what’s been recorded', async () => {
    const { b, ids, trips } = sampleHoliday();
    b.purchase(trips.bigShop.id, ids.mince, 625);
    b.purchase(trips.bigShop.id, ids.onion, 2);
    b.purchase(trips.bigShop.id, ids.milkL, 2);
    const built = b.build();
    const result = await run(getShoppingList(replaying(built), evening), {
      holidayId: built.facts.holiday.id,
      tripId: trips.bigShop.id
    });
    expect(body(result)).toEqual({
      trip: {
        id: trips.bigShop.id,
        name: 'Big shop',
        at: '2027-01-01T10:00',
        status: 'planned',
        notFinished: true
      },
      sections: [
        {
          section: 'Produce',
          lines: [
            {
              ingredientId: ids.onion,
              ingredient: 'Onion',
              listed: '2.5 each',
              recorded: '2 each',
              state: 'short',
              text: 'Got 2 of 2.5 each'
            }
          ]
        },
        {
          section: 'Meat and fish',
          lines: [
            {
              ingredientId: ids.mince,
              ingredient: 'Mince',
              listed: '625 g',
              recorded: '625 g',
              state: 'got',
              text: 'Got 625 g'
            }
          ]
        },
        {
          section: 'Dairy',
          lines: [
            {
              ingredientId: ids.milkL,
              ingredient: 'Milk',
              listed: null,
              recorded: '2 l',
              state: 'extra',
              text: 'Got 2 l, not on the list'
            }
          ]
        }
      ]
    });
  });

  it('keeps same-named ingredients side by side, with their units', async () => {
    const b = factsBuilder();
    const [ann] = b.attendees('Ann');
    const milkMl = b.ingredient('Milk', 'ml', 'dairy');
    const butter = b.ingredient('Butter', 'g', 'dairy');
    const milkL = b.ingredient('Milk', 'l', 'dairy');
    const latte = b.recipe('Latte', 1, [
      [milkMl, 200],
      [butter, 10],
      [milkL, 1]
    ]);
    b.meal({
      slot: 'breakfast',
      name: 'Coffee',
      at: '2027-01-02T10:00',
      recipe: latte,
      eaters: [ann]
    });
    const dairy = b.trip('Corner dairy', '2027-01-02T09:00', ['dairy']);
    const built = b.build();
    const result = body(
      await run(getShoppingList(replaying(built), evening), {
        holidayId: built.facts.holiday.id,
        tripId: dairy.id
      })
    ) as { sections: { section: string; lines: { ingredient: string; listed: string }[] }[] };
    expect(
      result.sections.map((s) => [s.section, s.lines.map((l) => `${l.ingredient} ${l.listed}`)])
    ).toEqual([['Dairy', ['Butter 10 g', 'Milk 1 l', 'Milk 200 ml']]]);
  });

  it('shows a done trip’s lines with nothing bought as not bought', async () => {
    const { b, ids, trips } = sampleHoliday();
    trips.bigShop.status = 'done';
    b.purchase(trips.bigShop.id, ids.mince, 625);
    const built = b.build();
    const result = body(
      await run(getShoppingList(replaying(built), evening), {
        holidayId: built.facts.holiday.id,
        tripId: trips.bigShop.id
      })
    ) as {
      trip: { status: string; notFinished: boolean };
      sections: { lines: { ingredient: string; recorded: string | null; state: string }[] }[];
    };
    expect(result.trip).toMatchObject({ status: 'done', notFinished: false });
    const lines = result.sections.flatMap((section) => section.lines);
    expect(lines).toContainEqual(
      expect.objectContaining({ ingredient: 'Onion', recorded: null, state: 'notBought' })
    );
    expect(lines).toContainEqual(
      expect.objectContaining({ ingredient: 'Mince', recorded: '625 g', state: 'got' })
    );
  });

  it.each(['planned', 'done'] as const)(
    'flags a line the shopper is not getting on a %s trip, with what was listed and recorded',
    async (status) => {
      const { b, ids, trips } = sampleHoliday();
      trips.bigShop.status = status;
      b.purchase(trips.bigShop.id, ids.mince, 200);
      const built = b.build();
      const mark = (tripId: string, ingredientId: string, n: number) => ({
        id: `00000000-0000-7000-8000-0000000009${String(n).padStart(2, '0')}`,
        kind: 'notGetting' as const,
        tripId,
        ingredientId,
        version: 1,
        updatedAt: '2027-01-01T00:00:00Z',
        updatedBy: 'test-user'
      });
      built.facts.stockChanges.push(
        mark(trips.bigShop.id, ids.mince, 1),
        // Two marks mean one; a mark on another trip doesn't count here.
        mark(trips.bigShop.id, ids.mince, 2),
        mark(trips.dairy.id, ids.onion, 3)
      );
      const result = body(
        await run(getShoppingList(replaying(built), evening), {
          holidayId: built.facts.holiday.id,
          tripId: trips.bigShop.id
        })
      ) as {
        sections: {
          lines: { ingredient: string; listed: string | null; recorded: string | null }[];
        }[];
      };
      const lines = result.sections.flatMap((section) => section.lines);
      const mince = lines.find((line) => line.ingredient === 'Mince');
      expect(mince).toMatchObject({ notGetting: true, recorded: '200 g', state: 'notGetting' });
      expect(mince?.listed).not.toBeNull();
      expect(lines.find((line) => line.ingredient === 'Onion')).not.toHaveProperty('notGetting');
    }
  );

  it('says so for a trip the holiday doesn’t have', async () => {
    const built = factsBuilder().build();
    const result = await run(getShoppingList(replaying(built), evening), {
      holidayId: built.facts.holiday.id,
      tripId: 'gone'
    });
    expect(result.isError).toBe(true);
    expect(result.content[0]?.text).toMatch(/no such trip/i);
  });
});

describe('get_holiday_shopping', () => {
  /** The sample, with purchases on the Big shop and a done Bakery run first. */
  function shopped() {
    const { b, ids, trips } = sampleHoliday();
    b.purchase(trips.bigShop.id, ids.mince, 625);
    b.purchase(trips.bigShop.id, ids.milkL, 2);
    const bakery = b.trip('Bakery run', '2027-01-01T09:00', ['bakery'], { status: 'done' });
    return { built: b.build(), trips: { ...trips, bakery } };
  }

  it('gives every trip by time, as get_trips shows it, with get_shopping_list’s sections', async () => {
    const { built, trips } = shopped();
    const replay = replaying(built);
    const holidayId = built.facts.holiday.id;
    const result = body(await run(getHolidayShopping(replay, evening), { holidayId })) as {
      trips: { trip: unknown; sections: unknown }[];
    };
    expect(replay.get).toHaveBeenCalledTimes(2);
    const listed = body(await run(getTrips(replaying(built), evening), { holidayId })) as {
      trips: unknown[];
    };
    expect(result.trips.map((each) => each.trip)).toEqual(listed.trips);
    for (const [index, trip] of [trips.bakery, trips.bigShop, trips.dairy].entries()) {
      const list = body(
        await run(getShoppingList(replaying(built), evening), { holidayId, tripId: trip.id })
      ) as { trip: object; sections: unknown };
      expect(result.trips[index]?.trip).toMatchObject(list.trip);
      expect(result.trips[index]?.sections).toEqual(list.sections);
    }
    expect(result.trips[1]?.sections).not.toEqual([]);
  });

  it('flags a marked line on its own trip only', async () => {
    const { built, trips } = shopped();
    const mince = built.catalogue.ingredients.find((each) => each.name === 'Mince');
    built.facts.stockChanges.push({
      id: '00000000-0000-7000-8000-000000000901',
      kind: 'notGetting',
      tripId: trips.bigShop.id,
      ingredientId: mince?.id ?? '',
      version: 1,
      updatedAt: '2027-01-01T00:00:00Z',
      updatedBy: 'test-user'
    });
    const result = body(
      await run(getHolidayShopping(replaying(built), evening), {
        holidayId: built.facts.holiday.id
      })
    ) as { trips: { sections: { lines: { ingredient: string; notGetting?: boolean }[] }[] }[] };
    const flagged = result.trips.map((each) =>
      each.sections
        .flatMap((section) => section.lines)
        .filter((line) => line.notGetting)
        .map((line) => line.ingredient)
    );
    expect(flagged).toEqual([[], ['Mince'], []]);
  });

  it('includes a trip with an empty list, with no sections', async () => {
    const { built, trips } = shopped();
    const result = body(
      await run(getHolidayShopping(replaying(built), evening), {
        holidayId: built.facts.holiday.id
      })
    ) as { trips: { trip: { id: string; items: number }; sections: unknown[] }[] };
    expect(result.trips[2]?.trip).toMatchObject({ id: trips.dairy.id, items: 0 });
    expect(result.trips[2]?.sections).toEqual([]);
  });

  it('gives no trips for a holiday without any', async () => {
    const built = factsBuilder().build();
    const result = await run(getHolidayShopping(replaying(built), evening), {
      holidayId: built.facts.holiday.id
    });
    expect(body(result)).toEqual({ trips: [] });
  });
});

describe('get_shortfalls', () => {
  it('names each short mealtime by its label and day, and the ingredient, past ones too', async () => {
    const { b, ids, trips } = sampleHoliday();
    // Big shop is done with only the onions bought, so the mince never came.
    trips.bigShop.status = 'done';
    b.purchase(trips.bigShop.id, ids.onion, 3);
    b.add(ids.mince, 200, '2027-01-01T09:00');
    const built = b.build();
    const result = body(
      await run(getShortfalls(replaying(built), evening), { holidayId: built.facts.holiday.id })
    ) as { shortfalls: Record<string, unknown>[] };
    expect(result.shortfalls).toEqual([
      expect.objectContaining({
        meal: 'Welcome dinner · Dinner, Fri 1 Jan',
        at: '2027-01-01T18:30',
        ingredientId: ids.mince,
        ingredient: 'Mince',
        needed: '375 g',
        available: '200 g',
        missing: '175 g',
        past: true,
        text: 'Short 175 g Mince (need 375, have 200)'
      }),
      expect.objectContaining({
        meal: 'Bolognese · Dinner, Sat 2 Jan',
        at: '2027-01-02T18:30',
        ingredient: 'Mince',
        needed: '250 g',
        available: '0 g',
        missing: '250 g',
        past: false
      })
    ]);
  });

  it('marks shortfalls before now as past', async () => {
    const b = factsBuilder();
    const [ann] = b.attendees('Ann');
    const mince = b.ingredient('Mince', 'g', 'meat-fish');
    const recipe = b.recipe('Burgers', 1, [[mince, 100]]);
    b.meal({ slot: 'lunch', name: '', at: '2027-01-01T12:00', recipe, eaters: [ann] });
    const built = b.build();
    const result = body(
      await run(getShortfalls(replaying(built), evening), { holidayId: built.facts.holiday.id })
    ) as { shortfalls: Record<string, unknown>[] };
    expect(result.shortfalls).toEqual([
      expect.objectContaining({ meal: 'Burgers · Lunch, Fri 1 Jan', past: true })
    ]);
  });

  it('says when there are none', async () => {
    const built = factsBuilder().build();
    const result = await run(getShortfalls(replaying(built), evening), {
      holidayId: built.facts.holiday.id
    });
    expect(body(result)).toEqual({ shortfalls: [], staleUses: [], goesOffUnused: [] });
  });
});

describe('get_stock', () => {
  /** 1 kg of mince on Friday morning; 375 g of it eaten Friday night. */
  function stocked() {
    const b = factsBuilder();
    const [ann, bob, cat] = b.attendees('Ann', 'Bob', 'Cat');
    const mince = b.ingredient('Mince', 'g', 'meat-fish');
    const salt = b.ingredient('Salt', 'g', 'pantry');
    const recipe = b.recipe('Bolognese', 4, [[mince, 500]]);
    b.meal({ slot: 'dinner', at: '2027-01-01T18:30', recipe, eaters: [ann, bob, cat] });
    b.add(mince, 1000, '2027-01-01T09:00');
    b.add(salt, 50, '2027-01-01T09:00');
    b.remove(salt, 50, '2027-01-01T19:00');
    return { built: b.build(), mince };
  }

  it('takes an optional holiday-local time', () => {
    const tool = getStock(replaying(factsBuilder().build()), evening);
    expect(tool.inputSchema.required).toEqual(['holidayId']);
    expect(tool.inputSchema.properties).toHaveProperty('at');
  });

  it('shows stock now, by shop section, by default', async () => {
    const { built, mince } = stocked();
    const result = await run(getStock(replaying(built), evening), {
      holidayId: built.facts.holiday.id
    });
    expect(body(result)).toEqual({
      at: '2027-01-01T20:00',
      sections: [
        {
          section: 'Meat and fish',
          ingredients: [{ ingredientId: mince, ingredient: 'Mince', quantity: '625 g' }]
        }
      ]
    });
  });

  it('shows stock at an explicit time', async () => {
    const { built } = stocked();
    const result = body(
      await run(getStock(replaying(built), evening), {
        holidayId: built.facts.holiday.id,
        at: '2027-01-01T12:00'
      })
    ) as { at: string; sections: { section: string; ingredients: { quantity: string }[] }[] };
    expect(result.at).toBe('2027-01-01T12:00');
    expect(result.sections.map((s) => [s.section, s.ingredients[0]?.quantity])).toEqual([
      ['Meat and fish', '1000 g'],
      ['Pantry', '50 g']
    ]);
  });

  it('flags an ingredient that will run short', async () => {
    const b = factsBuilder();
    const [ann] = b.attendees('Ann');
    const mince = b.ingredient('Mince', 'g', 'meat-fish');
    const recipe = b.recipe('Burgers', 1, [[mince, 300]]);
    b.meal({ slot: 'dinner', name: '', at: '2027-01-02T18:00', recipe, eaters: [ann] });
    b.add(mince, 100, '2027-01-01T09:00');
    const built = b.build();
    const result = body(
      await run(getStock(replaying(built), evening), { holidayId: built.facts.holiday.id })
    );
    expect(result).toEqual({
      at: '2027-01-01T20:00',
      sections: [
        {
          section: 'Meat and fish',
          ingredients: [
            {
              ingredientId: mince,
              ingredient: 'Mince',
              quantity: '100 g',
              shortfall: 'Short 200 g by Sat 2 Jan'
            }
          ]
        }
      ]
    });
  });

  it('flags shortfalls from an explicit time on, not from now', async () => {
    const b = factsBuilder();
    const [ann] = b.attendees('Ann');
    const mince = b.ingredient('Mince', 'g', 'meat-fish');
    const recipe = b.recipe('Burgers', 1, [[mince, 300]]);
    b.meal({ slot: 'lunch', name: '', at: '2027-01-01T12:00', recipe, eaters: [ann] });
    b.meal({ slot: 'dinner', name: '', at: '2027-01-02T18:00', recipe, eaters: [ann] });
    b.meal({ slot: 'dinner', name: '', at: '2027-01-04T18:00', recipe, eaters: [ann] });
    b.add(mince, 100, '2027-01-01T09:00');
    const built = b.build();
    const shortfallAt = async (at: string) => {
      const result = body(
        await run(getStock(replaying(built), evening), { holidayId: built.facts.holiday.id, at })
      ) as { sections: { ingredients: { shortfall?: string }[] }[] };
      return result.sections[0]?.ingredients[0]?.shortfall;
    };
    // Friday lunch is past at now (Friday evening), but still ahead on Friday morning.
    expect(await shortfallAt('2027-01-01T10:00')).toBe('Short 200 g by Fri 1 Jan');
    // Saturday dinner is ahead of now, but past by Sunday.
    expect(await shortfallAt('2027-01-03T12:00')).toBe('Short 300 g by Mon 4 Jan');
  });

  it.each(['tomorrow', '2027-01-01', '2027-01-01T25:00', 3])(
    'refuses an `at` of %j',
    async (at) => {
      const built = factsBuilder().build();
      const result = await run(getStock(replaying(built), evening), {
        holidayId: built.facts.holiday.id,
        at
      });
      expect(result.isError).toBe(true);
      expect(result.content[0]?.text).toMatch(/YYYY-MM-DDTHH:mm/);
    }
  );
});

describe('search_catalogue', () => {
  function catalogue() {
    const b = factsBuilder();
    const tomato = b.ingredient('Tomato', 'each', 'produce');
    const tinned = b.ingredient('Tomatoes', 'can', 'pantry');
    const paste = b.ingredient('Tomato paste', 'g', 'pantry', { deleted: true });
    b.ingredient('Mince', 'g', 'meat-fish');
    const soup = b.recipe('Tomato soup', 4, [[tinned, 2]]);
    const salad = b.recipe('Tomato salad', 2, [[tomato, 3]], { deleted: true });
    return { built: b.build(), tomato, tinned, soup, paste, salad };
  }

  it('is read-only and takes an optional query and limit', () => {
    const tool = searchCatalogue(replaying(factsBuilder().build()));
    expect(tool.name).toBe('search_catalogue');
    expect(tool.annotations).toMatchObject({ readOnlyHint: true });
    expect(tool.inputSchema.required ?? []).toEqual([]);
    expect(tool.inputSchema.properties).toHaveProperty('query');
    expect(tool.inputSchema.properties).toHaveProperty('limit');
  });

  it('fuzzy-matches recipes and ingredients as the pickers do, leaving hidden ones out', async () => {
    const { built, tomato, tinned, soup } = catalogue();
    const replay = replaying(built);
    const result = await run(searchCatalogue(replay), { query: 'tomatos' });
    expect(body(result)).toEqual({
      recipes: [{ id: soup, name: 'Tomato soup', servings: 4, suitability: {}, tags: [] }],
      recipeTags: [],
      ingredients: [
        { id: tomato, name: 'Tomato', unit: 'each', section: 'Produce' },
        { id: tinned, name: 'Tomatoes', unit: 'can', section: 'Pantry' }
      ]
    });
    expect(replay.get).toHaveBeenCalledExactlyOnceWith('/catalogue');
  });

  it('returns at most `limit` of each', async () => {
    const { built } = catalogue();
    const result = body(
      await run(searchCatalogue(replaying(built)), { query: 'tomato', limit: 1 })
    ) as { recipes: unknown[]; ingredients: unknown[] };
    expect(result.recipes).toHaveLength(1);
    expect(result.ingredients).toHaveLength(1);
  });

  it('takes an optional includeHidden', () => {
    const tool = searchCatalogue(replaying(factsBuilder().build()));
    expect(tool.inputSchema.properties.includeHidden).toMatchObject({ type: 'boolean' });
    expect(tool.description).toMatch(/includeHidden/);
  });

  it('with includeHidden, includes hidden ones too, flagged hidden: true', async () => {
    const { built, tomato, tinned, soup, paste, salad } = catalogue();
    const result = await run(searchCatalogue(replaying(built)), {
      query: 'tomato',
      includeHidden: true
    });
    const { recipes, ingredients } = body(result) as {
      recipes: unknown[];
      ingredients: unknown[];
    };
    expect(recipes).toHaveLength(2);
    expect(recipes).toContainEqual({
      id: soup,
      name: 'Tomato soup',
      servings: 4,
      suitability: {},
      tags: []
    });
    expect(recipes).toContainEqual({
      id: salad,
      name: 'Tomato salad',
      servings: 2,
      suitability: {},
      tags: [],
      hidden: true
    });
    expect(ingredients).toHaveLength(3);
    expect(ingredients).toContainEqual({
      id: tomato,
      name: 'Tomato',
      unit: 'each',
      section: 'Produce'
    });
    expect(ingredients).toContainEqual({
      id: tinned,
      name: 'Tomatoes',
      unit: 'can',
      section: 'Pantry'
    });
    expect(ingredients).toContainEqual({
      id: paste,
      name: 'Tomato paste',
      unit: 'g',
      section: 'Pantry',
      hidden: true
    });
  });

  it('with includeHidden false, answers as without it', async () => {
    const { built } = catalogue();
    const without = body(await run(searchCatalogue(replaying(built)), { query: 'tomato' }));
    const withFalse = body(
      await run(searchCatalogue(replaying(built)), { query: 'tomato', includeHidden: false })
    );
    expect(withFalse).toEqual(without);
  });

  it.each([
    { query: 3 },
    { query: null },
    { query: 'x', limit: 0 },
    { query: 'x', limit: 'two' },
    { query: 'x', includeHidden: 'yes' }
  ])('refuses %j', async (args) => {
    const result = await run(searchCatalogue(replaying(factsBuilder().build())), args);
    expect(result.isError).toBe(true);
  });

  it('with no query, lists everything by name', async () => {
    const { built, tomato, tinned, soup } = catalogue();
    const without = body(await run(searchCatalogue(replaying(built)), {})) as {
      recipes: { id: string }[];
      ingredients: { id: string }[];
    };
    expect(without).toEqual(body(await run(searchCatalogue(replaying(built)), { query: '' })));
    expect(without.recipes.map((r) => r.id)).toEqual([soup]);
    expect(without.ingredients.map((i) => i.id)).toEqual([expect.any(String), tomato, tinned]);
  });

  /** Recipes with each suitability for vegetarian, and one with none set. */
  function dietCatalogue() {
    const b = factsBuilder();
    const bean = b.ingredient('Bean', 'can', 'pantry');
    const chilli = b.recipe('Bean chilli', 4, [[bean, 2]], {
      suitability: { vegetarian: 'suits', 'lactose-intolerant': 'adaptable' }
    });
    const lasagne = b.recipe('Lasagne', 6, [[bean, 1]], {
      suitability: { vegetarian: 'adaptable', 'lactose-intolerant': 'unsuitable' }
    });
    const steak = b.recipe('Steak', 2, [[bean, 1]], { suitability: { vegetarian: 'unsuitable' } });
    const toast = b.recipe('Toast', 1, [[bean, 1]]);
    return { built: b.build(), chilli, lasagne, steak, toast };
  }

  it('takes an optional suitability filter', () => {
    const tool = searchCatalogue(replaying(factsBuilder().build()));
    expect(tool.inputSchema.properties.suitability).toMatchObject({ type: 'object' });
    expect(tool.description).toMatch(/suitability/);
    expect(tool.description).toMatch(/moreRecipes/);
  });

  it('gives each recipe its suitability, as get_recipe shows it', async () => {
    const { built, chilli, toast } = dietCatalogue();
    const { recipes } = body(await run(searchCatalogue(replaying(built)), { query: '' })) as {
      recipes: { id: string; suitability: unknown }[];
    };
    expect(recipes.find((r) => r.id === chilli)?.suitability).toEqual({
      vegetarian: 'suits',
      'lactose-intolerant': 'adaptable'
    });
    expect(recipes.find((r) => r.id === toast)?.suitability).toEqual({});
  });

  it('with suitability, keeps matching recipes only, and no ingredients', async () => {
    const { built, chilli, lasagne } = dietCatalogue();
    const result = body(
      await run(searchCatalogue(replaying(built)), {
        suitability: { vegetarian: ['suits', 'adaptable'] }
      })
    ) as { recipes: { id: string }[] };
    expect(result).not.toHaveProperty('ingredients');
    expect(result).not.toHaveProperty('moreRecipes');
    expect(result.recipes.map((r) => r.id)).toEqual([chilli, lasagne]);
  });

  it('with suitability, matches every need named, and notSet for a need left out', async () => {
    const { built, chilli, steak, toast } = dietCatalogue();
    const both = body(
      await run(searchCatalogue(replaying(built)), {
        suitability: { vegetarian: ['suits', 'adaptable'], 'lactose-intolerant': ['adaptable'] }
      })
    ) as { recipes: { id: string }[] };
    expect(both.recipes.map((r) => r.id)).toEqual([chilli]);
    const notSet = body(
      await run(searchCatalogue(replaying(built)), {
        suitability: { 'lactose-intolerant': ['notSet'] }
      })
    ) as { recipes: { id: string }[] };
    expect(notSet.recipes.map((r) => r.id)).toEqual([steak, toast]);
  });

  it('with suitability and a query, keeps the query’s matches that suit', async () => {
    const { built, lasagne } = dietCatalogue();
    const result = body(
      await run(searchCatalogue(replaying(built)), {
        query: 'lasagne',
        suitability: { vegetarian: ['adaptable'] }
      })
    ) as { recipes: { id: string }[] };
    expect(result.recipes.map((r) => r.id)).toEqual([lasagne]);
  });

  it('says moreRecipes: true only when more recipes match than the limit', async () => {
    const { built } = dietCatalogue();
    const filter = { vegetarian: ['suits', 'adaptable'] };
    const cut = body(
      await run(searchCatalogue(replaying(built)), { suitability: filter, limit: 1 })
    ) as { recipes: unknown[]; moreRecipes?: boolean };
    expect(cut.recipes).toHaveLength(1);
    expect(cut.moreRecipes).toBe(true);
    const exact = body(
      await run(searchCatalogue(replaying(built)), { suitability: filter, limit: 2 })
    ) as { recipes: unknown[] };
    expect(exact.recipes).toHaveLength(2);
    expect(exact).not.toHaveProperty('moreRecipes');
    const unfiltered = body(
      await run(searchCatalogue(replaying(built)), { query: '', limit: 1 })
    ) as { recipes: unknown[]; moreRecipes?: boolean };
    expect(unfiltered.moreRecipes).toBe(true);
    expect(unfiltered).toHaveProperty('ingredients');
  });

  it.each([
    [{ suitability: 'vegetarian' }, /dietary need \(vegetarian, lactose-intolerant\)/],
    [{ suitability: ['suits'] }, /dietary need \(vegetarian, lactose-intolerant\)/],
    [{ suitability: null }, /dietary need \(vegetarian, lactose-intolerant\)/],
    [{ suitability: { vegan: ['suits'] } }, /vegan isn’t a dietary need; use vegetarian/],
    [{ suitability: { vegetarian: ['great'] } }, /suits, adaptable, unsuitable or notSet/],
    [{ suitability: { vegetarian: [] } }, /suits, adaptable, unsuitable or notSet/],
    [{ suitability: { vegetarian: 'suits' } }, /suits, adaptable, unsuitable or notSet/]
  ])('refuses %j, naming what’s allowed', async (args, message) => {
    const result = await run(searchCatalogue(replaying(factsBuilder().build())), args);
    expect(result.isError).toBe(true);
    expect(result.content[0]?.text).toMatch(message);
  });

  /** Recipes with tags, one of them hidden, and one without any. */
  function tagCatalogue() {
    const b = factsBuilder();
    const egg = b.ingredient('Egg', 'each', 'chilled');
    const pancakes = b.recipe('Pancakes', 4, [[egg, 2]], { tags: ['Breakfast', 'Quick'] });
    const omelette = b.recipe('Omelette', 2, [[egg, 3]], { tags: ['quick', 'Breakfast'] });
    const kebabs = b.recipe('Kebabs', 4, [[egg, 1]], { tags: ['BBQ'] });
    const frittata = b.recipe('Frittata', 4, [[egg, 6]], {
      tags: ['Picnic', 'Breakfast'],
      deleted: true
    });
    const toast = b.recipe('Toast', 1, [[egg, 1]]);
    return { built: b.build(), pancakes, omelette, kebabs, frittata, toast };
  }

  it('takes an optional tags filter, a list of strings', () => {
    const tool = searchCatalogue(replaying(factsBuilder().build()));
    expect(tool.inputSchema.properties.tags).toMatchObject({
      type: 'array',
      items: { type: 'string' }
    });
    expect(tool.description).toMatch(/tags/);
    expect(tool.description).toMatch(/recipeTags/);
  });

  it('gives each recipe its tags', async () => {
    const { built, pancakes, toast } = tagCatalogue();
    const { recipes } = body(await run(searchCatalogue(replaying(built)), {})) as {
      recipes: { id: string; tags: unknown }[];
    };
    expect(recipes.find((r) => r.id === pancakes)?.tags).toEqual(['Breakfast', 'Quick']);
    expect(recipes.find((r) => r.id === toast)?.tags).toEqual([]);
  });

  it('with tags, keeps recipes with every tag, ignoring case, and no ingredients', async () => {
    const { built, pancakes, omelette } = tagCatalogue();
    const both = body(
      await run(searchCatalogue(replaying(built)), { tags: ['QUICK', 'breakfast'] })
    ) as { recipes: { id: string }[] };
    expect(both).not.toHaveProperty('ingredients');
    expect(both.recipes.map((r) => r.id)).toEqual([omelette, pancakes]);
    const bbqAndQuick = body(
      await run(searchCatalogue(replaying(built)), { tags: ['BBQ', 'Quick'] })
    ) as { recipes: unknown[] };
    expect(bbqAndQuick.recipes).toEqual([]);
  });

  it('with an empty tags list, filters nothing but still answers recipes only', async () => {
    const { built } = tagCatalogue();
    const result = body(await run(searchCatalogue(replaying(built)), { tags: [] })) as {
      recipes: unknown[];
    };
    expect(result.recipes).toHaveLength(4);
  });

  it('answers recipeTags, the tags in use, with and without filters', async () => {
    const { built } = tagCatalogue();
    const plain = body(await run(searchCatalogue(replaying(built)), {}));
    expect(plain).toMatchObject({ recipeTags: ['BBQ', 'Breakfast', 'Quick'] });
    const filtered = body(
      await run(searchCatalogue(replaying(built)), { query: 'kebab', tags: ['bbq'] })
    );
    expect(filtered).toMatchObject({ recipeTags: ['BBQ', 'Breakfast', 'Quick'] });
    const suits = body(
      await run(searchCatalogue(replaying(built)), { suitability: { vegetarian: ['suits'] } })
    );
    expect(suits).toMatchObject({ recipes: [], recipeTags: ['BBQ', 'Breakfast', 'Quick'] });
  });

  it('includes hidden recipes’ tags in recipeTags only with includeHidden', async () => {
    const { built, frittata } = tagCatalogue();
    const result = body(
      await run(searchCatalogue(replaying(built)), { tags: ['picnic'], includeHidden: true })
    ) as { recipes: { id: string }[]; recipeTags: string[] };
    expect(result.recipeTags).toEqual(['BBQ', 'Breakfast', 'Picnic', 'Quick']);
    expect(result.recipes.map((r) => r.id)).toEqual([frittata]);
  });

  it.each([
    [{ tags: 'BBQ' }, /tags must be a list of tags/],
    [{ tags: null }, /tags must be a list of tags/],
    [{ tags: ['BBQ', 3] }, /tags must be a list of tags/]
  ])('refuses %j', async (args, message) => {
    const result = await run(searchCatalogue(replaying(factsBuilder().build())), args);
    expect(result.isError).toBe(true);
    expect(result.content[0]?.text).toMatch(message);
  });
});

describe('search_catalogue’s keep times', () => {
  it('shows an ingredient’s keepsDays when it has one, and says so', async () => {
    const b = factsBuilder();
    const lettuce = b.ingredient('Lettuce', 'head', 'produce', { keepsDays: 3 });
    const salt = b.ingredient('Salt', 'g', 'pantry');
    const tool = searchCatalogue(replaying(b.build()));
    expect(tool.description).toMatch(/keepsDays/);
    const result = body(await run(tool, {})) as { ingredients: unknown[] };
    expect(result.ingredients).toEqual([
      { id: lettuce, name: 'Lettuce', unit: 'head', section: 'Produce', keepsDays: 3 },
      { id: salt, name: 'Salt', unit: 'g', section: 'Pantry' }
    ]);
  });
});

describe('get_stock’s batches', () => {
  /**
   * Lettuce keeps 1 day: 2 head added Friday morning, 3 more Saturday morning,
   * and 1 eaten Saturday night, from the oldest. Salt keeps.
   */
  function lettuce() {
    const b = factsBuilder();
    const [ann] = b.attendees('Ann');
    const lettuceId = b.ingredient('Lettuce', 'head', 'produce', { keepsDays: 1 });
    const salt = b.ingredient('Salt', 'g', 'pantry');
    const salad = b.recipe('Salad', 1, [[lettuceId, 1]]);
    b.meal({ slot: 'dinner', name: '', at: '2027-01-02T18:00', recipe: salad, eaters: [ann] });
    b.add(lettuceId, 2, '2027-01-01T09:00');
    b.add(lettuceId, 3, '2027-01-02T09:00');
    b.add(salt, 50, '2027-01-01T09:00');
    return { built: b.build(), lettuceId, salt };
  }

  it('describes batches and keep times as advice only', () => {
    const tool = getStock(replaying(factsBuilder().build()), evening);
    expect(tool.description).toMatch(/batches/);
    expect(tool.description).toMatch(/oldest first/);
    expect(tool.description).toMatch(/advice only/i);
  });

  it('gives each batch with stock left then, oldest first, with its good through date and whether it may be off', async () => {
    const { built, lettuceId, salt } = lettuce();
    const result = body(
      await run(getStock(replaying(built), evening), {
        holidayId: built.facts.holiday.id,
        at: '2027-01-03T12:00'
      })
    );
    expect(result).toEqual({
      at: '2027-01-03T12:00',
      sections: [
        {
          section: 'Produce',
          ingredients: [
            {
              ingredientId: lettuceId,
              ingredient: 'Lettuce',
              quantity: '4 head',
              batches: [
                {
                  added: '2027-01-01T09:00',
                  quantity: '1 head',
                  goodThrough: '2027-01-02',
                  mayBeOff: true
                },
                {
                  added: '2027-01-02T09:00',
                  quantity: '3 head',
                  goodThrough: '2027-01-03',
                  mayBeOff: false
                }
              ]
            }
          ]
        },
        {
          section: 'Pantry',
          ingredients: [{ ingredientId: salt, ingredient: 'Salt', quantity: '50 g' }]
        }
      ]
    });
  });

  it('leaves out batches added later than the time asked for', async () => {
    const { built } = lettuce();
    const result = body(
      await run(getStock(replaying(built), evening), { holidayId: built.facts.holiday.id })
    ) as { sections: { ingredients: { batches?: unknown[] }[] }[] };
    expect(result.sections[0]?.ingredients[0]?.batches).toEqual([
      { added: '2027-01-01T09:00', quantity: '2 head', goodThrough: '2027-01-02', mayBeOff: false }
    ]);
  });
});

describe('get_shortfalls’ stale uses', () => {
  /** Sat 2 Jan 2027, 20:00 in Auckland. */
  const saturdayEvening = () => new Date('2027-01-02T07:00:00Z');

  /**
   * Lettuce keeps 0 days: 4 head added Friday, so off from Saturday. A salad
   * for one at Saturday lunch (past) and for two at Sunday dinner, both stale;
   * the last head goes off unused on Friday (past). Milk keeps 2 days: 1 l
   * added Saturday, never used, good through Monday.
   */
  function stale() {
    const b = factsBuilder();
    const [ann, bob] = b.attendees('Ann', 'Bob');
    const lettuce = b.ingredient('Lettuce', 'head', 'produce', { keepsDays: 0 });
    const milk = b.ingredient('Milk', 'l', 'dairy', { keepsDays: 2 });
    const salad = b.recipe('Salad', 1, [[lettuce, 1]]);
    b.meal({ slot: 'lunch', name: '', at: '2027-01-02T12:00', recipe: salad, eaters: [ann] });
    const sunday = b.meal({
      slot: 'dinner',
      name: '',
      at: '2027-01-03T18:00',
      recipe: salad,
      eaters: [ann, bob]
    });
    b.add(lettuce, 4, '2027-01-01T08:00');
    b.add(milk, 1, '2027-01-02T09:00');
    return { built: b.build(), lettuce, milk, sunday };
  }

  it('describes stale uses and goes off unused as advice only', () => {
    const tool = getShortfalls(replaying(factsBuilder().build()), evening);
    expect(tool.description).toMatch(/staleUses/);
    expect(tool.description).toMatch(/goesOffUnused/);
    expect(tool.description).toMatch(/advice only/i);
  });

  it('lists upcoming stale uses, leaving out past ones, and stock going off unused from today on', async () => {
    const { built, lettuce, milk, sunday } = stale();
    const result = body(
      await run(getShortfalls(replaying(built), saturdayEvening), {
        holidayId: built.facts.holiday.id
      })
    );
    expect(result).toEqual({
      shortfalls: [],
      staleUses: [
        {
          meal: 'Salad · Dinner, Sun 3 Jan',
          mealId: sunday.id,
          mealtimeId: sunday.mealtimes[0]?.id,
          at: '2027-01-03T18:00',
          ingredientId: lettuce,
          ingredient: 'Lettuce',
          quantity: '2 head',
          offFrom: '2027-01-02',
          text: 'May have gone off 1 day ago'
        }
      ],
      goesOffUnused: [
        {
          ingredientId: milk,
          ingredient: 'Milk',
          quantity: '1 l',
          added: '2027-01-02T09:00',
          goodThrough: '2027-01-04'
        }
      ]
    });
  });
});
