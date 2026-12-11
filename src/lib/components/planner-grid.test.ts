import { describe, expect, it } from 'vitest';
import type { Schemas } from '#lib/api/client.js';
import { recipe } from '#lib/test/catalogue.js';
import { facts, meta } from '#lib/test/holiday.js';
import { plannerGrid, slotWeights } from './planner-grid.js';

const ann = {
  id: '0190a0b0-0000-7000-8000-0000000000a1',
  name: 'Ann',
  awayDates: [],
  dietaryNeeds: [],
  note: '',
  version: 1,
  ...meta
};

let next = 0;
function meal(
  slot: Schemas['MealSlot'],
  ats: string[],
  overrides: Partial<Schemas['Meal']> = {}
): Schemas['Meal'] {
  next++;
  return {
    id: `0190a0b0-0000-7000-8000-0000000c${String(next).padStart(4, '0')}`,
    name: `Meal ${next}`,
    slot,
    recipeId: null,
    mealtimes: ats.map((at, n) => ({
      id: `0190a0b0-0000-7000-8000-000000${String(next).padStart(4, '0')}d${n}`.padEnd(36, '0'),
      at,
      attendeeIds: [ann.id],
      cookIds: [],
      helpYourself: false
    })),
    version: 1,
    ...meta,
    ...overrides
  };
}

const holiday = (meals: Schemas['Meal'][]) =>
  facts({
    holiday: { ...facts().holiday, startDate: '2026-12-31', endDate: '2027-01-02' },
    attendees: [ann],
    meals
  });

describe('plannerGrid', () => {
  it('has a row per day, start to end, and a cell per slot', () => {
    const grid = plannerGrid(holiday([]));

    expect(grid.days.map((day) => day.date)).toEqual(['2026-12-31', '2027-01-01', '2027-01-02']);
    expect(Object.keys(grid.days[0]?.cells ?? {})).toEqual([
      'breakfast',
      'lunch',
      'dinner',
      'snacks',
      'other'
    ]);
    expect(grid.outside).toEqual([]);
  });

  it('puts each mealtime in its date’s row and its meal’s slot, with its servings', () => {
    const dinner = meal('dinner', ['2027-01-01T18:30']);
    // A late snack is still in the snacks column, whatever its time.
    const snack = meal('snacks', ['2027-01-01T23:00']);
    const grid = plannerGrid(holiday([dinner, snack]));

    const day = grid.days[1];
    expect(day?.cells.dinner.map((chip) => [chip.meal.id, chip.servings])).toEqual([
      [dinner.id, 1]
    ]);
    expect(day?.cells.snacks.map((chip) => chip.meal.id)).toEqual([snack.id]);
    expect(day?.cells.lunch).toEqual([]);
  });

  it('sorts parallel meals in a cell by time, then id', () => {
    const later = meal('dinner', ['2027-01-01T19:00']);
    const b = meal('dinner', ['2027-01-01T18:30']);
    const a = meal('dinner', ['2027-01-01T18:30'], { id: '0190a0b0-0000-7000-8000-000000000000' });
    const grid = plannerGrid(holiday([later, b, a]));

    expect(grid.days[1]?.cells.dinner.map((chip) => chip.meal.id)).toEqual([a.id, b.id, later.id]);
  });

  it('lists meals with mealtimes outside the holiday dates, once each', () => {
    const early = meal('lunch', ['2026-12-30T12:30', '2026-12-29T12:30']);
    const split = meal('lunch', ['2027-01-02T12:30', '2027-01-03T12:30']);
    const grid = plannerGrid(holiday([early, split]));

    expect(grid.outside.map((m) => m.id)).toEqual([early.id, split.id]);
    // The mealtime inside the dates is still on the grid.
    expect(grid.days[2]?.cells.lunch.map((chip) => chip.meal.id)).toEqual([split.id]);
  });

  describe('runs', () => {
    const wide = (meals: Schemas['Meal'][]) =>
      facts({
        holiday: { ...facts().holiday, startDate: '2027-01-01', endDate: '2027-01-07' },
        attendees: [ann],
        meals
      });
    const runs = (grid: ReturnType<typeof plannerGrid>, slot: Schemas['MealSlot'], id: string) =>
      grid.days.map((day) => day.cells[slot].find((chip) => chip.meal.id === id)?.run ?? null);

    it('joins a meal’s mealtimes on consecutive days into one run, with positions', () => {
      const lunch = meal('lunch', [
        '2027-01-03T12:30',
        '2027-01-01T12:30',
        '2027-01-02T12:30',
        '2027-01-05T12:30',
        '2027-01-04T12:30'
      ]);
      const grid = plannerGrid(wide([lunch]));

      expect(runs(grid, 'lunch', lunch.id)).toEqual([
        { index: 1, length: 5 },
        { index: 2, length: 5 },
        { index: 3, length: 5 },
        { index: 4, length: 5 },
        { index: 5, length: 5 },
        null,
        null
      ]);
    });

    it('splits a run at a gap day, and a lone mealtime is a run of 1', () => {
      const lunch = meal('lunch', [
        '2027-01-01T12:30',
        '2027-01-02T12:30',
        '2027-01-04T12:30',
        '2027-01-05T12:30',
        '2027-01-06T12:30',
        '2027-01-07T12:30'
      ]);
      const dinner = meal('dinner', ['2027-01-03T18:30']);
      const grid = plannerGrid(wide([lunch, dinner]));

      expect(runs(grid, 'lunch', lunch.id)).toEqual([
        { index: 1, length: 2 },
        { index: 2, length: 2 },
        null,
        { index: 1, length: 4 },
        { index: 2, length: 4 },
        { index: 3, length: 4 },
        { index: 4, length: 4 }
      ]);
      expect(runs(grid, 'dinner', dinner.id)[2]).toEqual({ index: 1, length: 1 });
    });

    it('keeps parallel meals in their own runs', () => {
      const a = meal('dinner', ['2027-01-01T18:30', '2027-01-02T18:30', '2027-01-03T18:30']);
      const b = meal('dinner', ['2027-01-02T18:45', '2027-01-03T18:45']);
      const grid = plannerGrid(wide([a, b]));

      expect(runs(grid, 'dinner', a.id).slice(0, 3)).toEqual([
        { index: 1, length: 3 },
        { index: 2, length: 3 },
        { index: 3, length: 3 }
      ]);
      expect(runs(grid, 'dinner', b.id).slice(0, 3)).toEqual([
        null,
        { index: 1, length: 2 },
        { index: 2, length: 2 }
      ]);
    });

    it('counts only the days on the grid', () => {
      const lunch = meal('lunch', ['2026-12-31T12:30', '2027-01-01T12:30', '2027-01-02T12:30']);
      const grid = plannerGrid(wide([lunch]));

      expect(runs(grid, 'lunch', lunch.id).slice(0, 2)).toEqual([
        { index: 1, length: 2 },
        { index: 2, length: 2 }
      ]);
    });
  });
});

describe('joins', () => {
  const wide = (meals: Schemas['Meal'][]) =>
    facts({
      holiday: { ...facts().holiday, startDate: '2027-01-01', endDate: '2027-01-07' },
      attendees: [ann],
      meals
    });
  const at = (day: number, time = '12:30') => `2027-01-0${String(day)}T${time}`;
  const series = (days: number[]) =>
    meal(
      'lunch',
      days.map((day) => at(day))
    );
  /** Per day, the meal's run position and visual join, or null where it has no chip. */
  const places = (grid: ReturnType<typeof plannerGrid>, id: string) =>
    grid.days.map((day) => {
      const chip = day.cells.lunch.find((c) => c.meal.id === id);
      return chip ? [chip.run.index, chip.run.length, chip.join] : null;
    });

  it('joins a series with no parallel meals throughout', () => {
    const lunch = series([1, 2, 3]);
    expect(places(plannerGrid(wide([lunch])), lunch.id).slice(0, 4)).toEqual([
      [1, 3, 'start'],
      [2, 3, 'middle'],
      [3, 3, 'end'],
      null
    ]);
  });

  it('breaks the bar on a day the cell shares, keeping the run’s positions', () => {
    const lunch = series([1, 2, 3, 4, 5]);
    const picnic = meal('lunch', [at(4, '12:00')]);
    const grid = plannerGrid(wide([lunch, picnic]));

    expect(places(grid, lunch.id).slice(0, 5)).toEqual([
      [1, 5, 'start'],
      [2, 5, 'middle'],
      [3, 5, 'end'],
      [4, 5, 'none'],
      // Alone again, but nothing follows to join.
      [5, 5, 'none']
    ]);
    expect(places(grid, picnic.id)[3]).toEqual([1, 1, 'none']);
  });

  it('starts a new segment after a shared day', () => {
    const lunch = series([1, 2, 3, 4, 5, 6]);
    const picnic = meal('lunch', [at(3, '13:00')]);
    const grid = plannerGrid(wide([lunch, picnic]));

    expect(places(grid, lunch.id).slice(0, 6)).toEqual([
      [1, 6, 'start'],
      [2, 6, 'end'],
      [3, 6, 'none'],
      [4, 6, 'start'],
      [5, 6, 'middle'],
      [6, 6, 'end']
    ]);
  });

  it('starts the bar on the day after a shared first day', () => {
    const lunch = series([1, 2, 3]);
    const picnic = meal('lunch', [at(1, '13:00')]);
    const grid = plannerGrid(wide([lunch, picnic]));

    expect(places(grid, lunch.id).slice(0, 3)).toEqual([
      [1, 3, 'none'],
      [2, 3, 'start'],
      [3, 3, 'end']
    ]);
  });

  it('leaves a lone chip unjoined', () => {
    const lunch = series([2]);
    expect(places(plannerGrid(wide([lunch])), lunch.id)[1]).toEqual([1, 1, 'none']);
  });
});

describe('plannerGrid shortfalls', () => {
  const short = (mealtimeId: string, ingredientId: string, past = false) => ({
    mealtimeId,
    ingredientId,
    past
  });
  const flour = '0190a0b0-0000-7000-8000-0000000000f1';
  const eggs = '0190a0b0-0000-7000-8000-0000000000f2';

  it('gives each chip the number of distinct ingredients its mealtime is short of', () => {
    const dinner = meal('dinner', ['2027-01-01T18:30']);
    const lunch = meal('lunch', ['2027-01-01T12:30']);
    const id = dinner.mealtimes[0]?.id ?? '';
    const grid = plannerGrid({
      ...holiday([dinner, lunch]),
      // Eggs twice (the engine can report an ingredient more than once): still 2 ingredients.
      shortfalls: [short(id, flour), short(id, eggs), short(id, eggs)]
    });

    expect(grid.days[1]?.cells.dinner[0]?.shortCount).toBe(2);
    expect(grid.days[1]?.cells.lunch[0]?.shortCount).toBe(0);
  });

  it('counts past shortfalls too', () => {
    const dinner = meal('dinner', ['2026-12-31T18:30']);
    const grid = plannerGrid({
      ...holiday([dinner]),
      shortfalls: [short(dinner.mealtimes[0]?.id ?? '', flour, true)]
    });

    expect(grid.days[0]?.cells.dinner[0]?.shortCount).toBe(1);
  });

  it('counts 0 without any shortfalls given', () => {
    const dinner = meal('dinner', ['2027-01-01T18:30']);
    const grid = plannerGrid(holiday([dinner]));

    expect(grid.days[1]?.cells.dinner[0]?.shortCount).toBe(0);
  });
});

describe('plannerGrid trips', () => {
  const trip = (id: string, name: string, at: string): Schemas['ShoppingTrip'] => ({
    id: `0190a0b0-0000-7000-8000-0000000000${id}`,
    name,
    at,
    sections: ['pantry'],
    status: 'planned',
    version: 1,
    ...meta
  });
  const withTrips = (trips: Schemas['ShoppingTrip'][]) => ({ ...holiday([]), trips });

  it('gives each day its trips, in time order', () => {
    const late = trip('f1', 'Top-up', '2027-01-01T17:00');
    const big = trip('f2', 'Big shop', '2027-01-01T10:00');
    const early = trip('f3', 'Bakery', '2026-12-31T08:00');
    const grid = plannerGrid(withTrips([late, big, early]));

    expect(grid.days.map((day) => day.trips.map((t) => t.id))).toEqual([
      [early.id],
      [big.id, late.id],
      []
    ]);
    expect(grid.outside).toEqual([]);
  });

  it('lists a trip outside the dates as outside, after the meals', () => {
    const before = trip('f1', 'Airport shop', '2026-12-30T16:00');
    const after = trip('f2', 'Last shop', '2027-01-03T09:00');
    const early = meal('lunch', ['2026-12-30T12:30']);
    const grid = plannerGrid({ ...holiday([early]), trips: [after, before] });

    expect(grid.outside.map((item) => item.id)).toEqual([early.id, before.id, after.id]);
    expect(grid.days.every((day) => day.trips.length === 0)).toBe(true);
  });
});

describe('plannerGrid away dates', () => {
  it('gives each chip its eaters who are away that day', () => {
    const away = { ...ann, awayDates: [{ from: '2027-01-01', to: '2027-01-01' }] };
    const grid = plannerGrid({
      ...holiday([meal('dinner', ['2026-12-31T18:30', '2027-01-01T18:30'])]),
      attendees: [away]
    });

    expect(grid.days[0]?.cells.dinner[0]?.away).toEqual([]);
    expect(grid.days[1]?.cells.dinner[0]?.away).toEqual([away]);
  });
});

describe('plannerGrid diet notes', () => {
  const veg = { ...ann, dietaryNeeds: ['vegetarian' as const] };
  const lasagne = recipe('Lasagne', { suitability: { vegetarian: 'unsuitable' } });

  it('gives each chip its mealtime’s diet notes for the meal’s recipe', () => {
    const grid = plannerGrid({
      ...holiday([
        meal('dinner', ['2026-12-31T18:30'], { recipeId: lasagne.id }),
        meal('lunch', ['2026-12-31T12:30'])
      ]),
      attendees: [veg],
      recipes: new Map([[lasagne.id, lasagne]])
    });

    expect(grid.days[0]?.cells.dinner[0]?.diet).toEqual([
      { attendee: veg, need: 'vegetarian', suitability: 'unsuitable' }
    ]);
    expect(grid.days[0]?.cells.lunch[0]?.diet).toEqual([]);
  });

  it('gives none without the recipes', () => {
    const grid = plannerGrid({
      ...holiday([meal('dinner', ['2026-12-31T18:30'], { recipeId: lasagne.id })]),
      attendees: [veg]
    });

    expect(grid.days[0]?.cells.dinner[0]?.diet).toEqual([]);
  });
});

describe('plannerGrid eaters', () => {
  const bob = { ...ann, id: '0190a0b0-0000-7000-8000-0000000000a2', name: 'Bob' };
  const cat = { ...ann, id: '0190a0b0-0000-7000-8000-0000000000a3', name: 'Cat' };
  const gone = '0190a0b0-0000-7000-8000-0000000000a9';

  it('gives each chip its eaters in attendee order, with their indexes, skipping unknown IDs', () => {
    const dinner = meal('dinner', ['2026-12-31T18:30']);
    const grid = plannerGrid({
      ...holiday([
        {
          ...dinner,
          mealtimes: dinner.mealtimes.map((mealtime) => ({
            ...mealtime,
            attendeeIds: [cat.id, gone, ann.id, cat.id]
          }))
        }
      ]),
      attendees: [ann, bob, cat]
    });

    expect(grid.days[0]?.cells.dinner[0]?.eaters).toEqual([
      { attendee: ann, index: 0 },
      { attendee: cat, index: 2 }
    ]);
  });
});

describe('plannerGrid cooks', () => {
  const bob = { ...ann, id: '0190a0b0-0000-7000-8000-0000000000a2', name: 'Bob' };
  const cat = { ...ann, id: '0190a0b0-0000-7000-8000-0000000000a3', name: 'Cat' };
  const gone = '0190a0b0-0000-7000-8000-0000000000a9';

  const withMealtime = (fields: Partial<Schemas['Mealtime']>) => {
    const dinner = meal('dinner', ['2026-12-31T18:30']);
    return plannerGrid({
      ...holiday([
        {
          ...dinner,
          mealtimes: dinner.mealtimes.map((mealtime) => ({ ...mealtime, ...fields }))
        }
      ]),
      attendees: [ann, bob, cat]
    }).days[0]?.cells.dinner[0];
  };

  it('gives each chip its cooks in attendee order, with their indexes, skipping unknown IDs', () => {
    const chip = withMealtime({ cookIds: [cat.id, gone, ann.id, cat.id] });

    expect(chip?.cooks).toEqual([
      { attendee: ann, index: 0 },
      { attendee: cat, index: 2 }
    ]);
    expect(chip?.helpYourself).toBe(false);
  });

  it('shows a cook who isn’t eating, without adding them to the eaters or servings', () => {
    const chip = withMealtime({ attendeeIds: [ann.id], cookIds: [bob.id] });

    expect(chip?.cooks).toEqual([{ attendee: bob, index: 1 }]);
    expect(chip?.eaters).toEqual([{ attendee: ann, index: 0 }]);
    expect(chip?.servings).toBe(1);
  });

  it('gives no cooks when there are none, or only deleted ones', () => {
    expect(withMealtime({ cookIds: [] })?.cooks).toEqual([]);
    expect(withMealtime({ cookIds: [gone] })?.cooks).toEqual([]);
  });

  it('gives each chip its mealtime’s help yourself', () => {
    const chip = withMealtime({ cookIds: [gone], helpYourself: true });

    expect(chip?.helpYourself).toBe(true);
    expect(chip?.cooks).toEqual([]);
  });
});

describe('slotWeights', () => {
  const weights = (meals: Schemas['Meal'][]) => slotWeights(plannerGrid(holiday(meals)));

  it('gives every slot 1 with no meals', () => {
    expect(weights([])).toEqual({ breakfast: 1, lunch: 1, dinner: 1, snacks: 1, other: 1 });
  });

  it('gives a slot the most chips one day has in its cell', () => {
    const a = meal('dinner', ['2027-01-01T18:30']);
    const b = meal('dinner', ['2027-01-01T19:00', '2027-01-02T19:00']);
    const lunch = meal('lunch', ['2027-01-01T12:30']);

    expect(weights([a, b, lunch])).toEqual({
      breakfast: 1,
      lunch: 1,
      dinner: 2,
      snacks: 1,
      other: 1
    });
  });

  it('counts a joined bar as one chip a day', () => {
    const lunch = meal('lunch', ['2026-12-31T12:30', '2027-01-01T12:30', '2027-01-02T12:30']);
    expect(weights([lunch]).lunch).toBe(1);
  });

  it('counts 2 on a day where a bar’s cell also holds another meal', () => {
    const lunch = meal('lunch', ['2026-12-31T12:30', '2027-01-01T12:30', '2027-01-02T12:30']);
    const picnic = meal('lunch', ['2027-01-01T13:00']);
    expect(weights([lunch, picnic]).lunch).toBe(2);
  });

  it('counts only days within the holiday’s dates', () => {
    const a = meal('dinner', ['2027-01-03T18:30', '2027-01-02T18:30']);
    const b = meal('dinner', ['2027-01-03T19:00']);
    const c = meal('dinner', ['2027-01-03T19:30']);
    expect(weights([a, b, c]).dinner).toBe(1);
  });
});
