import { describe, expect, it } from 'vitest';
import type { Meal, Mealtime } from '#lib/engine/index.js';
import { mealLabel, mealLabelOn } from './meal-label';

const recipes = new Map([['r-pancakes', { name: 'Pancakes' }]]);

function mealtime(id: string, at: string): Mealtime {
  return { id, at, attendeeIds: [], cookIds: [], helpYourself: false };
}

function meal(fields: Partial<Meal> = {}): Meal {
  return {
    id: 'm-1',
    name: '',
    slot: 'breakfast',
    recipeId: 'r-pancakes',
    mealtimes: [mealtime('t-1', '2027-01-02T08:00')],
    version: 1,
    updatedAt: '2027-01-01T00:00:00Z',
    updatedBy: 'u-1',
    ...fields
  };
}

describe('mealLabel', () => {
  it('gives a named meal its name', () => {
    expect(mealLabel(meal({ name: 'Brekkie' }), recipes)).toBe('Brekkie');
  });

  it("gives a nameless meal its recipe's name", () => {
    expect(mealLabel(meal(), recipes)).toBe('Pancakes');
  });

  it('gives a nameless meal with no recipe its slot', () => {
    expect(mealLabel(meal({ recipeId: null, slot: 'dinner' }), recipes)).toBe('Dinner');
  });

  it('treats a missing recipe as none', () => {
    expect(mealLabel(meal({ recipeId: 'r-gone', slot: 'lunch' }), recipes)).toBe('Lunch');
  });
});

describe('mealLabelOn', () => {
  const series = meal({
    mealtimes: [
      mealtime('t-1', '2027-01-02T08:00'),
      mealtime('t-2', '2027-01-03T08:00'),
      mealtime('t-3', '2027-01-05T08:00')
    ]
  });

  it("adds the slot and a mealtime's day", () => {
    expect(mealLabelOn(meal(), meal().mealtimes[0] ?? null, recipes)).toBe(
      'Pancakes · Breakfast, Sat 2 Jan'
    );
  });

  it('names one mealtime of a series by its own day', () => {
    expect(mealLabelOn(series, series.mealtimes[1] ?? null, recipes)).toBe(
      'Pancakes · Breakfast, Sun 3 Jan'
    );
  });

  it("names a series' range for the whole meal", () => {
    expect(mealLabelOn(series, null, recipes)).toBe('Pancakes · Breakfast, 2–5 Jan');
  });

  it('names the day for a whole meal on one day', () => {
    expect(mealLabelOn(meal(), null, recipes)).toBe('Pancakes · Breakfast, Sat 2 Jan');
  });

  it('leaves out the slot when the label already is the slot', () => {
    const noRecipe = meal({ recipeId: null, slot: 'dinner' });
    expect(mealLabelOn(noRecipe, noRecipe.mealtimes[0] ?? null, recipes)).toBe('Dinner, Sat 2 Jan');
  });

  it('keeps the slot for a named meal called after it', () => {
    const named = meal({ name: 'Dinner', slot: 'breakfast' });
    expect(mealLabelOn(named, null, recipes)).toBe('Dinner · Breakfast, Sat 2 Jan');
  });

  it('leaves out the slot for a named meal called after its own slot', () => {
    const named = meal({ name: 'Dinner', slot: 'dinner' });
    expect(mealLabelOn(named, null, recipes)).toBe('Dinner, Sat 2 Jan');
  });

  it("matches the slot ignoring case and spaces, using the slot's text", () => {
    const named = meal({ name: '  dinner ', slot: 'dinner' });
    expect(mealLabelOn(named, null, recipes)).toBe('Dinner, Sat 2 Jan');
  });

  it('gives a whole meal with no mealtimes just its label', () => {
    expect(mealLabelOn(meal({ mealtimes: [] }), null, recipes)).toBe('Pancakes');
  });
});
