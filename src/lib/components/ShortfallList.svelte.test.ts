import { render, screen, within } from '@testing-library/svelte';
import { describe, expect, it } from 'vitest';
import type { Schemas } from '#lib/api/client.js';
import type { Shortfall } from '#lib/engine/index.js';
import { t } from '#lib/i18n/en.js';
import { ingredient, recipe } from '#lib/test/catalogue.js';
import { holidayId, meta } from '#lib/test/holiday.js';
import ShortfallList from './ShortfallList.svelte';

const beans = ingredient('Beans', 'can');
const rice = ingredient('Rice', 'g');
const pancakes = recipe('Pancakes');

const feast: Schemas['Meal'] = {
  id: '0190a0b0-0000-7000-8000-0000000000c1',
  name: 'Feast',
  slot: 'dinner',
  recipeId: null,
  mealtimes: [
    {
      id: '0190a0b0-0000-7000-8000-0000000000d1',
      at: '2027-01-01T18:30',
      attendeeIds: [],
      cookIds: [],
      helpYourself: false
    }
  ],
  version: 1,
  ...meta
};
const lunches: Schemas['Meal'] = {
  id: '0190a0b0-0000-7000-8000-0000000000c2',
  name: '1–5 Jan Lunch',
  slot: 'lunch',
  recipeId: null,
  mealtimes: [
    {
      id: '0190a0b0-0000-7000-8000-0000000000d2',
      at: '2027-01-02T12:00',
      attendeeIds: [],
      cookIds: [],
      helpYourself: false
    },
    {
      id: '0190a0b0-0000-7000-8000-0000000000d3',
      at: '2027-01-03T12:00',
      attendeeIds: [],
      cookIds: [],
      helpYourself: false
    }
  ],
  version: 1,
  ...meta
};

// Nameless: by recipe, and with no recipe (the slot).
const brekkies: Schemas['Meal'] = {
  ...lunches,
  id: '0190a0b0-0000-7000-8000-0000000000c3',
  name: '',
  slot: 'breakfast',
  recipeId: pancakes.id,
  mealtimes: [
    {
      id: '0190a0b0-0000-7000-8000-0000000000d4',
      at: '2027-01-02T08:00',
      attendeeIds: [],
      cookIds: [],
      helpYourself: false
    },
    {
      id: '0190a0b0-0000-7000-8000-0000000000d5',
      at: '2027-01-03T08:00',
      attendeeIds: [],
      cookIds: [],
      helpYourself: false
    }
  ]
};
const supper: Schemas['Meal'] = {
  ...feast,
  id: '0190a0b0-0000-7000-8000-0000000000c4',
  name: '',
  mealtimes: [
    {
      id: '0190a0b0-0000-7000-8000-0000000000d6',
      at: '2027-01-04T18:00',
      attendeeIds: [],
      cookIds: [],
      helpYourself: false
    }
  ]
};

const shortOf = (
  meal: Schemas['Meal'],
  index: number,
  item: Schemas['Ingredient'],
  overrides: Partial<Shortfall> = {}
): Shortfall => {
  const mealtime = meal.mealtimes[index];
  if (!mealtime) throw new Error('no such mealtime');
  return {
    mealtimeId: mealtime.id,
    mealId: meal.id,
    ingredientId: item.id,
    at: mealtime.at,
    needed: 3,
    available: 1,
    missing: 2,
    past: false,
    ...overrides
  };
};

function show(shortfalls: Shortfall[]) {
  render(ShortfallList, {
    holidayId,
    shortfalls,
    meals: [feast, lunches, brekkies, supper],
    recipes: [pancakes],
    ingredients: [beans, rice]
  });
}

const cards = () => screen.queryAllByRole('article');
const details = () => document.querySelector('details');

describe('ShortfallList', () => {
  it('says when there are no upcoming shortfalls', () => {
    show([]);

    expect(screen.getByText(t('overview.shortfalls.none'))).toBeTruthy();
    expect(cards()).toHaveLength(0);
    expect(details()).toBeNull();
  });

  it('heads a one-off meal’s card with its name, linking to its editor', () => {
    show([shortOf(feast, 0, beans)]);

    const [card] = cards();
    if (!card) throw new Error('no card');
    const heading = within(card).getByRole('heading', { name: 'Feast' });
    const link = within(heading).getByRole('link');
    expect(link.getAttribute('href')).toBe(`/holidays/${holidayId}/meals/${feast.id}`);
  });

  it('adds the day to the heading for a meal with several mealtimes', () => {
    show([shortOf(lunches, 1, beans)]);

    const [card] = cards();
    if (!card) throw new Error('no card');
    expect(within(card).getByRole('heading').textContent?.trim()).toBe('1–5 Jan Lunch, Sun 3 Jan');
  });

  it('lists each short ingredient with a link to its stock history', () => {
    show([
      shortOf(feast, 0, beans),
      shortOf(feast, 0, rice, { needed: 250, available: 0, missing: 250 })
    ]);

    const [card] = cards();
    if (!card) throw new Error('no card');
    const lines = within(card).getAllByRole('listitem');
    expect(lines).toHaveLength(2);
    expect(lines[0]?.textContent).toContain('Short 2 can Beans (need 3, have 1)');
    expect(lines[1]?.textContent).toContain('Short 250 g Rice (need 250, have 0)');
    const stock = within(lines[0] as HTMLElement).getByRole('link', { name: 'Beans stock' });
    expect(stock.getAttribute('href')).toBe(`/holidays/${holidayId}/stock/${beans.id}`);
  });

  it('rounds quantities for display', () => {
    show([shortOf(feast, 0, beans, { needed: 1, available: 1 / 3, missing: 2 / 3 })]);

    expect(cards()[0]?.textContent).toContain('Short 0.67 can Beans (need 1, have 0.33)');
  });

  it('shows one card per mealtime, in the plan’s order', () => {
    show([shortOf(lunches, 0, beans), shortOf(feast, 0, rice), shortOf(lunches, 1, rice)]);

    expect(cards().map((card) => within(card).getByRole('heading').textContent?.trim())).toEqual([
      '1–5 Jan Lunch, Sat 2 Jan',
      'Feast',
      '1–5 Jan Lunch, Sun 3 Jan'
    ]);
  });

  it('keeps past shortfalls in a closed section with their count', () => {
    show([
      shortOf(feast, 0, beans, { past: true }),
      shortOf(lunches, 0, beans, { past: true }),
      shortOf(lunches, 1, rice)
    ]);

    const section = details();
    if (!section) throw new Error('no past section');
    expect(section.open).toBe(false);
    expect(section.querySelector('summary')?.textContent?.trim()).toBe(
      t('overview.shortfalls.past', { count: 2 })
    );
    expect(within(section).getAllByRole('article', { hidden: true })).toHaveLength(2);
    // Upcoming cards come first, outside the past section.
    const upcoming = cards().filter((card) => !section.contains(card));
    expect(upcoming).toHaveLength(1);
    expect(upcoming[0]?.textContent).toContain('Sun 3 Jan');
  });

  it('offers Add a trip before this on an upcoming card, 2 hours before the mealtime', () => {
    show([shortOf(feast, 0, beans), shortOf(lunches, 0, beans)]);

    const [first, second] = cards();
    if (!first || !second) throw new Error('no cards');
    const link = within(first).getByRole('link', { name: t('overview.shortfalls.addTrip') });
    expect(link.getAttribute('href')).toBe(`/holidays/${holidayId}/trips?new=2027-01-01T16:30`);
    expect(
      within(second)
        .getByRole('link', { name: t('overview.shortfalls.addTrip') })
        .getAttribute('href')
    ).toBe(`/holidays/${holidayId}/trips?new=2027-01-02T10:00`);
  });

  it('offers no trip on a past card', () => {
    show([shortOf(feast, 0, beans, { past: true })]);

    const section = details();
    if (!section) throw new Error('no past section');
    section.open = true;
    expect(within(section).getAllByRole('article')).toHaveLength(1);
    expect(
      within(section).queryByRole('link', { name: t('overview.shortfalls.addTrip') })
    ).toBeNull();
  });

  it('says there are no upcoming shortfalls when all are past', () => {
    show([shortOf(feast, 0, beans, { past: true })]);

    expect(screen.getByText(t('overview.shortfalls.none'))).toBeTruthy();
    expect(details()).not.toBeNull();
  });
});

describe('ShortfallList, nameless meals', () => {
  it('heads a nameless meal’s card with its recipe, slot and day', () => {
    show([shortOf(brekkies, 1, beans)]);

    expect(cards()[0]?.querySelector('h3')?.textContent?.trim()).toBe(
      'Pancakes · Breakfast, Sun 3 Jan'
    );
  });

  it('heads a nameless meal with no recipe by its slot and day, even with one mealtime', () => {
    show([shortOf(supper, 0, beans)]);

    const [card] = cards();
    if (!card) throw new Error('no card');
    expect(within(card).getByRole('heading', { name: 'Dinner, Mon 4 Jan' })).toBeTruthy();
  });
});
