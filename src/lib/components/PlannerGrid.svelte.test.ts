import { fireEvent, render, screen, within } from '@testing-library/svelte';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import type { Schemas } from '#lib/api/client.js';
import type { Shortfall } from '#lib/engine/index.js';
import { t } from '#lib/i18n/en.js';
import { recipe } from '#lib/test/catalogue.js';
import { facts, holidayId, meta } from '#lib/test/holiday.js';
import PlannerGrid from './PlannerGrid.svelte';

const ann = {
  id: '0190a0b0-0000-7000-8000-0000000000a1',
  name: 'Ann',
  awayDates: [],
  dietaryNeeds: [],
  note: '',
  version: 1,
  ...meta
};
const bob = {
  id: '0190a0b0-0000-7000-8000-0000000000a2',
  name: 'Bob',
  awayDates: [],
  dietaryNeeds: [],
  note: '',
  version: 1,
  ...meta
};
const gone = '0190a0b0-0000-7000-8000-0000000000a9';
const bolognese = recipe('Bolognese');

const meal = (
  id: string,
  name: string,
  slot: Schemas['MealSlot'],
  at: string,
  overrides: Partial<Schemas['Meal']> = {}
): Schemas['Meal'] => ({
  id: `0190a0b0-0000-7000-8000-0000000000${id}`,
  name,
  slot,
  recipeId: null,
  mealtimes: [
    {
      id: `0190a0b0-0000-7000-8000-0000000001${id}`,
      at,
      attendeeIds: [ann.id],
      cookIds: [],
      helpYourself: false
    }
  ],
  version: 1,
  ...meta,
  ...overrides
});

const dinnerA = meal('c1', 'Dinner A', 'dinner', '2027-01-01T18:30', {
  recipeId: bolognese.id,
  mealtimes: [
    {
      id: '0190a0b0-0000-7000-8000-0000000001c1',
      at: '2027-01-01T18:30',
      attendeeIds: [ann.id, bob.id, gone],
      cookIds: [],
      helpYourself: false
    }
  ]
});
const dinnerB = meal('c2', 'Dinner B', 'dinner', '2027-01-01T18:45');
const early = meal('c3', 'Early lunch', 'lunch', '2026-12-30T12:30');

function setup(
  meals: Schemas['Meal'][] = [dinnerB, dinnerA],
  shortfalls: Shortfall[] = [],
  endDate = '2027-01-02',
  trips: Schemas['ShoppingTrip'][] = [],
  attendees: Schemas['Attendee'][] = [ann, bob]
) {
  const input = facts({
    holiday: { ...facts().holiday, startDate: '2026-12-31', endDate },
    attendees,
    meals,
    trips
  });
  const view = render(PlannerGrid, { holidayId, facts: input, recipes: [bolognese], shortfalls });
  return { user: userEvent.setup(), input, rerender: view.rerender };
}

const table = () => screen.getByRole('table', { name: t('plan.caption') });
const phone = () => screen.getByTestId('planner-days');
const editor = (id: string) => `/holidays/${holidayId}/meals/${id}`;

describe('PlannerGrid', () => {
  it('has a row per day and a column per meal slot, with headers', () => {
    setup([]);

    const columns = within(table()).getAllByRole('columnheader');
    expect(columns.map((th) => th.textContent?.trim())).toEqual([
      t('plan.day'),
      t('slots.breakfast'),
      t('slots.lunch'),
      t('slots.dinner'),
      t('slots.snacks'),
      t('slots.other')
    ]);
    expect(columns.every((th) => th.getAttribute('scope') === 'col')).toBe(true);
    const rows = within(table()).getAllByRole('rowheader');
    expect(rows.map((th) => th.textContent?.trim())).toEqual([
      'Thu 31 Dec',
      'Fri 1 Jan',
      'Sat 2 Jan'
    ]);
    expect(rows.every((th) => th.getAttribute('scope') === 'row')).toBe(true);
  });

  it('shows each meal as a chip with its name, recipe and servings, linking to the editor', () => {
    setup();

    const chip = within(table()).getByRole('link', { name: /Dinner A/ });
    expect(chip.textContent).toContain('Bolognese');
    // The deleted attendee isn't counted.
    expect(chip.textContent).toContain(t('plan.servings', { count: 2 }));
    expect(chip.getAttribute('href')).toBe(editor(dinnerA.id));
  });

  it('says No recipe yet for a meal without one', () => {
    setup();

    const chip = within(table()).getByRole('link', { name: /Dinner B/ });
    expect(chip.textContent).toContain(t('plan.noRecipe'));
    expect(chip.textContent).toContain(t('plan.servings', { count: 1 }));
  });

  it('puts parallel meals side by side in one cell, by time, with a link to add another', () => {
    setup();

    const cell = within(table())
      .getByRole('link', { name: /Dinner A/ })
      .closest('td');
    const links = within(cell as HTMLElement).getAllByRole('link');
    expect(links.map((a) => a.getAttribute('href'))).toEqual([
      editor(dinnerA.id),
      editor(dinnerB.id),
      `${editor('new')}?date=2027-01-01&slot=dinner`
    ]);
    expect(links.at(-1)?.getAttribute('aria-label')).toBe(
      t('plan.addAnotherLabel', { slot: t('slots.dinner'), date: 'Fri 1 Jan' })
    );
  });

  it('offers a + on each empty cell, prefilled with its date and slot', () => {
    setup();

    const add = within(table()).getByRole('link', {
      name: t('plan.addLabel', { slot: t('slots.breakfast'), date: 'Thu 31 Dec' })
    });
    expect(add.textContent?.trim()).toBe(t('plan.add'));
    expect(add.getAttribute('href')).toBe(`${editor('new')}?date=2026-12-31&slot=breakfast`);
    // 15 cells: 14 empty ones with a +, and the dinner with its add another.
    const adds = within(table()).getAllByRole('link', { name: /^Add / });
    expect(adds.filter((a) => a.textContent?.trim() === t('plan.add'))).toHaveLength(14);
  });

  it('lists meals outside the holiday dates below the grid', () => {
    setup([dinnerA, early]);

    const outside = screen.getByRole('region', { name: t('plan.outside.heading') });
    const link = within(outside).getByRole('link');
    expect(link.textContent).toBe(
      t('plan.outside.meal', { name: 'Early lunch', date: '30 Dec 2026' })
    );
    expect(link.getAttribute('href')).toBe(editor(early.id));
  });

  it('has no outside list when every meal is inside the dates', () => {
    setup();

    expect(screen.queryByRole('region', { name: t('plan.outside.heading') })).toBeNull();
  });

  it('has a phone layout: a list of days, each with its slots and the same cells', () => {
    setup();

    const days = within(phone()).getAllByRole('listitem', { name: /./ });
    expect(days.map((day) => within(day).getAllByRole('heading')[0]?.textContent?.trim())).toEqual([
      'Thu 31 Dec',
      'Fri 1 Jan',
      'Sat 2 Jan'
    ]);
    const friday = days[1] as HTMLElement;
    const headings = within(friday).getAllByRole('heading');
    expect(headings.map((h) => h.textContent?.trim())).toEqual([
      'Fri 1 Jan',
      t('slots.breakfast'),
      t('slots.lunch'),
      t('slots.dinner'),
      t('slots.snacks'),
      t('slots.other')
    ]);
    expect(
      within(friday)
        .getByRole('link', { name: /Dinner A/ })
        .getAttribute('href')
    ).toBe(editor(dinnerA.id));
  });

  it('moves between cells with the arrow keys', async () => {
    const { user } = setup();

    const chip = within(table()).getByRole('link', { name: /Dinner A/ });
    chip.focus();
    await user.keyboard('{ArrowLeft}');
    expect(document.activeElement?.getAttribute('href')).toBe(
      `${editor('new')}?date=2027-01-01&slot=lunch`
    );
    await user.keyboard('{ArrowDown}');
    expect(document.activeElement?.getAttribute('href')).toBe(
      `${editor('new')}?date=2027-01-02&slot=lunch`
    );
    await user.keyboard('{ArrowUp}{ArrowUp}{ArrowRight}');
    expect(document.activeElement?.getAttribute('href')).toBe(
      `${editor('new')}?date=2026-12-31&slot=dinner`
    );
  });

  describe('joined bars', () => {
    const series = meal('c4', '31 Dec–2 Jan Lunch', 'lunch', '2026-12-31T12:30', {
      recipeId: bolognese.id,
      mealtimes: ['2026-12-31', '2027-01-01', '2027-01-02'].map((date, n) => ({
        id: `0190a0b0-0000-7000-8000-0000000002c${n}`,
        at: `${date}T12:30`,
        attendeeIds: n === 1 ? [ann.id] : [ann.id, bob.id],
        cookIds: [],
        helpYourself: false
      }))
    });
    const chips = (scope: HTMLElement) =>
      within(scope).getAllByRole('link', { name: /31 Dec–2 Jan Lunch/ });

    it('labels each chip with its day of the run, and servings per day', () => {
      setup([series]);

      const day = (index: number) => t('plan.runDay', { index, length: 3 });
      const eating = (count: number) => t('plan.servings', { count });
      const names = [
        `31 Dec–2 Jan Lunch, ${day(1)}, Bolognese, Ann, Bob, ${eating(2)}`,
        `31 Dec–2 Jan Lunch, ${day(2)}, Ann, ${eating(1)}`,
        `31 Dec–2 Jan Lunch, ${day(3)}, Ann, Bob, ${eating(2)}`
      ];
      expect(chips(table())).toEqual(
        names.map((name) => within(table()).getByRole('link', { name }))
      );
    });

    it('marks continuations, which don’t repeat the recipe', () => {
      setup([series]);

      const [first, second, third] = chips(table());
      expect(first?.dataset.run).toBe('start');
      expect(first?.textContent).toContain('Bolognese');
      for (const chip of [second, third]) {
        expect(chip?.dataset.run).toBe('continued');
        expect(chip?.textContent).not.toContain('Bolognese');
      }
    });

    it('leaves a lone chip unmarked, without a day of the run', () => {
      setup();

      const chip = within(table()).getByRole('link', { name: /Dinner A/ });
      expect(chip.dataset.run).toBeUndefined();
      expect(chip.textContent).not.toContain(t('plan.runDay', { index: 1, length: 1 }));
    });

    it('in the table, puts a compact add another beside a run, so the bar can join', () => {
      setup([series, dinnerA]);

      const label = (slot: 'lunch' | 'dinner') =>
        t('plan.addAnotherLabel', { slot: t(`slots.${slot}`), date: 'Fri 1 Jan' });
      const beside = within(table()).getByRole('link', { name: label('lunch') });
      expect(beside.textContent?.trim()).toBe(t('plan.add'));
      expect(beside.closest('.cell')?.classList.contains('run')).toBe(true);
      // A lone chip's cell, and the phone layout, keep the full link below.
      const below = within(table()).getByRole('link', { name: label('dinner') });
      expect(below.textContent?.trim()).toBe(t('plan.addAnother'));
      expect(below.closest('.cell')?.classList.contains('run')).toBe(false);
      const phoneLink = within(phone()).getByRole('link', { name: label('lunch') });
      expect(phoneLink.textContent?.trim()).toBe(t('plan.addAnother'));
    });

    it('breaks the bar on a day shared with another meal, naming each piece', () => {
      const dates = ['2026-12-31', '2027-01-01', '2027-01-02', '2027-01-03', '2027-01-04'];
      const long = meal('c6', '31 Dec–5 Jan Lunch', 'lunch', '2026-12-31T12:30', {
        recipeId: bolognese.id,
        mealtimes: [...dates, '2027-01-05'].map((date, n) => ({
          id: `0190a0b0-0000-7000-8000-0000000003c${n}`,
          at: `${date}T12:30`,
          attendeeIds: [ann.id],
          cookIds: [],
          helpYourself: false
        }))
      });
      const picnic = meal('c7', 'Picnic', 'lunch', '2027-01-03T12:00');
      setup([long, picnic], [], '2027-01-05');

      const days = within(table()).getAllByRole('link', { name: /^31 Dec–5 Jan Lunch/ });
      const shown = days.map((chip) => ({
        name: !chip.querySelector('.name')?.classList.contains('visually-hidden'),
        recipe: chip.textContent?.includes('Bolognese'),
        run: chip.dataset.run ?? null
      }));
      const named = { name: true, recipe: true };
      const hidden = { name: false, recipe: false };
      expect(shown).toEqual([
        { ...named, run: 'start' },
        { ...hidden, run: 'continued' },
        { ...hidden, run: 'continued' },
        // Shared with the picnic: on its own, and named.
        { ...named, run: null },
        // A new piece of the bar starts, named again.
        { ...named, run: 'start' },
        { ...hidden, run: 'continued' }
      ]);
      expect(days[3]?.textContent).toContain(t('plan.runDay', { index: 4, length: 6 }));
      expect(days[3]?.closest('.cell')?.classList.contains('run')).toBe(false);
      expect(days[4]?.textContent).toContain(t('plan.runDay', { index: 5, length: 6 }));
    });

    it('in the phone layout, names every day of the run, with its day of the run', () => {
      setup([series]);

      const [, second, third] = chips(phone());
      expect(second?.textContent).toContain(t('plan.runDay', { index: 2, length: 3 }));
      for (const chip of [second, third]) {
        expect(chip?.querySelector('.name')?.classList.contains('visually-hidden')).toBe(false);
        expect(chip?.textContent).toContain('Bolognese');
        // Standalone cards, not a bar.
        expect(chip?.dataset.run).toBeUndefined();
        expect(chip?.classList.contains('continues')).toBe(false);
      }
    });
  });
});

describe('shortfall dots', () => {
  const mealtimeId = dinnerA.mealtimes[0]?.id ?? '';
  const short = (ingredientId: string, past = false): Shortfall => ({
    mealtimeId,
    mealId: dinnerA.id,
    ingredientId,
    at: '2027-01-01T18:30',
    needed: 2,
    available: 0,
    missing: 2,
    past
  });
  const flour = '0190a0b0-0000-7000-8000-0000000000f1';
  const eggs = '0190a0b0-0000-7000-8000-0000000000f2';
  const dot = (chip: HTMLElement) => chip.querySelector('.dot');
  const shortOf = (count: number) =>
    count === 1 ? t('plan.shortOne') : t('plan.short', { count });

  it('shows a dot on a chip with shortfalls, and says how many ingredients are short', () => {
    setup([dinnerB, dinnerA], [short(flour), short(eggs)]);

    const chip = within(table()).getByRole('link', { name: /Dinner A/ });
    expect(
      within(chip.parentElement as HTMLElement).getByRole('link', {
        name: `Dinner A, Bolognese, Ann, Bob, 2 eating, ${shortOf(2)}`
      })
    ).toBe(chip);
    expect(shortOf(2)).toBe('short of 2 ingredients');
    const glyph = dot(chip);
    expect(glyph?.textContent?.trim()).toBe('!');
    expect(glyph?.getAttribute('aria-hidden')).toBe('true');
  });

  it('says 1 ingredient for one, and counts a past shortfall', () => {
    setup([dinnerB, dinnerA], [short(flour, true)]);

    const chip = within(table()).getByRole('link', { name: /Dinner A/ });
    expect(
      within(chip.parentElement as HTMLElement).getByRole('link', {
        name: `Dinner A, Bolognese, Ann, Bob, 2 eating, ${shortOf(1)}`
      })
    ).toBe(chip);
    expect(shortOf(1)).toBe('short of 1 ingredient');
    expect(dot(chip)).not.toBeNull();
  });

  it('has no dot and no text without a shortfall', () => {
    setup([dinnerB, dinnerA], [short(flour)]);

    const chip = within(table()).getByRole('link', { name: /Dinner B/ });
    expect(
      within(chip.parentElement as HTMLElement).getByRole('link', {
        name: `Dinner B, ${t('plan.noRecipe')}, Ann, 1 eating`
      })
    ).toBe(chip);
    expect(dot(chip)).toBeNull();
  });

  it('shows the dot and the text in the phone layout too', () => {
    setup([dinnerB, dinnerA], [short(flour), short(eggs)]);

    const chip = within(phone()).getByRole('link', { name: /Dinner A/ });
    expect(
      within(chip.parentElement as HTMLElement).getByRole('link', {
        name: `Dinner A, Bolognese, Ann, Bob, 2 eating, ${shortOf(2)}`
      })
    ).toBe(chip);
    expect(dot(chip)).not.toBeNull();
  });

  it('keeps a run’s day labels on a short chip', () => {
    const series = meal('c4', 'Lunches', 'lunch', '2026-12-31T12:30', {
      mealtimes: ['2026-12-31', '2027-01-01'].map((date, n) => ({
        id: `0190a0b0-0000-7000-8000-0000000002c${n}`,
        at: `${date}T12:30`,
        attendeeIds: [ann.id],
        cookIds: [],
        helpYourself: false
      }))
    });
    setup(
      [series],
      [{ ...short(flour), mealtimeId: '0190a0b0-0000-7000-8000-0000000002c1', mealId: series.id }]
    );

    const day = (index: number) => t('plan.runDay', { index, length: 2 });
    const chip = within(table()).getByRole('link', { name: new RegExp(day(2)) });
    expect(
      within(chip.parentElement as HTMLElement).getByRole('link', {
        name: `Lunches, ${day(2)}, Ann, 1 eating, ${shortOf(1)}`
      })
    ).toBe(chip);
    expect(chip.dataset.run).toBe('continued');
    const first = within(table()).getByRole('link', { name: new RegExp(day(1)) });
    expect(dot(first)).toBeNull();
  });
});

describe('trip markers', () => {
  const trip = (id: string, name: string, at: string): Schemas['ShoppingTrip'] => ({
    id: `0190a0b0-0000-7000-8000-0000000000${id}`,
    name,
    at,
    sections: ['pantry'],
    status: 'planned',
    version: 1,
    ...meta
  });
  const bigShop = trip('f1', 'Big shop', '2027-01-01T10:00');
  const topUp = trip('f2', 'Top-up', '2027-01-01T17:00');
  const tripPage = (id: string) => `/holidays/${holidayId}/trips/${id}`;
  const label = (time: string, name: string) => t('plan.tripLabel', { time, name });

  it('lists a day’s trips in its row header, in time order, linking to each trip', () => {
    setup([dinnerA], [], '2027-01-02', [topUp, bigShop]);

    const friday = within(table()).getAllByRole('rowheader')[1] as HTMLElement;
    expect(friday.textContent).toContain('Fri 1 Jan');
    const links = within(friday).getAllByRole('link');
    expect(links.map((a) => a.getAttribute('href'))).toEqual([
      tripPage(bigShop.id),
      tripPage(topUp.id)
    ]);
    const big = within(friday).getByRole('link', { name: label('10:00', 'Big shop') });
    expect(big.textContent?.replace(/\s+/g, ' ').trim()).toContain('10:00 Big shop');
    // The basket glyph is decoration.
    const glyph = big.querySelector('[aria-hidden="true"]');
    expect(glyph?.textContent?.trim()).toBe(t('plan.tripGlyph'));
    expect(within(table()).getAllByRole('rowheader')[0]?.querySelector('a')).toBeNull();
    // The header is named by its date alone; the trip links keep their own names.
    // (A string name must match the whole accessible name.)
    expect(within(table()).getByRole('rowheader', { name: 'Fri 1 Jan' })).toBe(friday);
  });

  it('shows the same markers at the top of each day in the phone layout', () => {
    setup([dinnerA], [], '2027-01-02', [topUp, bigShop]);

    const friday = within(phone()).getAllByRole('listitem', { name: /./ })[1] as HTMLElement;
    const links = within(friday).getAllByRole('link');
    expect(links.slice(0, 2).map((a) => a.getAttribute('href'))).toEqual([
      tripPage(bigShop.id),
      tripPage(topUp.id)
    ]);
    expect(within(friday).getByRole('link', { name: label('17:00', 'Top-up') })).toBe(links[1]);
  });

  it('lists trips outside the holiday dates with the meals, linking to the trip’s sheet', () => {
    const away = trip('f3', 'Airport shop', '2026-12-30T16:00');
    setup([dinnerA, early], [], '2027-01-02', [away]);

    const outside = screen.getByRole('region', { name: t('plan.outside.heading') });
    const links = within(outside).getAllByRole('link');
    expect(links.map((a) => a.getAttribute('href'))).toEqual([
      editor(early.id),
      `/holidays/${holidayId}/trips?edit=${away.id}`
    ]);
    expect(links[1]?.textContent).toBe(
      t('plan.outside.trip', { name: 'Airport shop', date: '30 Dec 2026', time: '16:00' })
    );
    expect(within(table()).queryByRole('link', { name: /Airport shop/ })).toBeNull();
  });
});

describe('nameless meals', () => {
  const pancakes = meal('d1', '', 'dinner', '2027-01-01T18:30', { recipeId: bolognese.id });
  const bare = meal('d2', '', 'dinner', '2027-01-01T18:45');
  const series = meal('d3', '', 'lunch', '2026-12-31T12:30', {
    recipeId: bolognese.id,
    mealtimes: ['2026-12-31', '2027-01-01', '2027-01-02'].map((date, n) => ({
      id: `0190a0b0-0000-7000-8000-0000000004d${n}`,
      at: `${date}T12:30`,
      attendeeIds: n === 1 ? [ann.id] : [ann.id, bob.id],
      cookIds: [],
      helpYourself: false
    }))
  });
  const eating = (count: number) => t('plan.servings', { count });
  const day = (index: number) => t('plan.runDay', { index, length: 3 });

  it('has no name line: the recipe leads the chip and its link name', () => {
    setup([pancakes, bare]);

    const chip = within(table()).getByRole('link', { name: `Bolognese, Ann, ${eating(1)}` });
    expect(chip.getAttribute('href')).toBe(editor(pancakes.id));
    expect(chip.querySelector('.name')).toBeNull();
    expect(chip.textContent?.trim().startsWith('Bolognese')).toBe(true);
    // Not named twice.
    expect(chip.textContent?.match(/Bolognese/gu)).toHaveLength(1);
  });

  it('leads with No recipe yet when there’s no recipe', () => {
    setup([pancakes, bare]);

    const chip = within(table()).getByRole('link', {
      name: `${t('plan.noRecipe')}, Ann, ${eating(1)}`
    });
    expect(chip.getAttribute('href')).toBe(editor(bare.id));
    expect(chip.querySelector('.name')).toBeNull();
  });

  it('keeps the recipe in a continued chip’s link name, visually hidden', () => {
    setup([series]);

    const names = [
      `Bolognese, ${day(1)}, Ann, Bob, ${eating(2)}`,
      `Bolognese, ${day(2)}, Ann, ${eating(1)}`,
      `Bolognese, ${day(3)}, Ann, Bob, ${eating(2)}`
    ];
    const [first, second, third] = names.map((name) => within(table()).getByRole('link', { name }));
    expect(first?.dataset.run).toBe('start');
    expect(first?.querySelector('.recipe')?.classList.contains('visually-hidden')).toBe(false);
    for (const chip of [second, third]) {
      expect(chip?.dataset.run).toBe('continued');
      expect(chip?.querySelector('.recipe')?.classList.contains('visually-hidden')).toBe(true);
    }
  });

  it('shows the recipe on every phone card', () => {
    setup([series]);

    const cards = within(phone()).getAllByRole('link', { name: /^Bolognese, day/u });
    expect(cards).toHaveLength(3);
    for (const card of cards) {
      expect(card.querySelector('.name')).toBeNull();
      expect(card.querySelector('.recipe')?.classList.contains('visually-hidden')).toBe(false);
    }
  });

  it('lists one outside the dates by its recipe, or its slot', () => {
    const early = meal('d4', '', 'lunch', '2026-12-30T12:30', { recipeId: bolognese.id });
    const late = meal('d5', '', 'dinner', '2027-01-05T18:30');
    setup([early, late]);

    const outside = screen.getByRole('region', { name: t('plan.outside.heading') });
    expect(
      within(outside)
        .getAllByRole('link')
        .map((link) => link.textContent)
    ).toEqual([
      t('plan.outside.meal', { name: 'Bolognese', date: '30 Dec 2026' }),
      t('plan.outside.meal', { name: t('slots.dinner'), date: '5 Jan 2027' })
    ]);
  });
});

describe('away flags', () => {
  it('says on a chip who’s eating on a day they’re away', () => {
    const input = facts({
      holiday: { ...facts().holiday, startDate: '2026-12-31', endDate: '2027-01-02' },
      attendees: [ann, { ...bob, awayDates: [{ from: '2027-01-01', to: '2027-01-02' }] }],
      meals: [dinnerA]
    });
    render(PlannerGrid, { holidayId, facts: input, recipes: [bolognese] });

    const away = t('plan.away', { names: 'Bob' });
    expect(within(table()).getByText(away)).toBeTruthy();
    expect(
      within(table()).getByRole('link', {
        name: `Dinner A, Bolognese, Ann, Bob, 2 eating, ${away}`
      })
    ).toBeTruthy();
  });
});

describe('diet badges', () => {
  const lasagne = recipe('Lasagne', {
    suitability: { vegetarian: 'unsuitable', 'lactose-intolerant': 'adaptable' }
  });
  const dinner = meal('e1', 'Dinner A', 'dinner', '2027-01-01T18:30', {
    recipeId: lasagne.id,
    mealtimes: [
      {
        id: '0190a0b0-0000-7000-8000-0000000001e1',
        at: '2027-01-01T18:30',
        attendeeIds: [ann.id, bob.id],
        cookIds: [],
        helpYourself: false
      }
    ]
  });

  it('badges the eaters’ icons on a chip whose recipe doesn’t suit or needs adapting', () => {
    const input = facts({
      holiday: { ...facts().holiday, startDate: '2026-12-31', endDate: '2027-01-02' },
      attendees: [
        { ...ann, dietaryNeeds: ['vegetarian'] },
        {
          ...bob,
          dietaryNeeds: ['lactose-intolerant'],
          awayDates: [{ from: '2027-01-01', to: '2027-01-01' }]
        }
      ],
      meals: [dinner]
    });
    render(PlannerGrid, { holidayId, facts: input, recipes: [lasagne] });

    const annNote = 'Ann (vegetarian): Lasagne doesn’t suit';
    const bobNote = 'Bob (lactose intolerant): Lasagne is adaptable, see notes';
    const away = t('plan.away', { names: 'Bob' });
    expect(within(table()).queryByText(/doesn’t suit/u)).toBeNull();
    expect(
      within(table())
        .getByRole('img', { name: annNote })
        .querySelector('.diet-badge')
        ?.getAttribute('data-suitability')
    ).toBe('unsuitable');
    expect(
      within(table())
        .getByRole('img', { name: bobNote })
        .querySelector('.diet-badge')
        ?.getAttribute('data-suitability')
    ).toBe('adaptable');
    expect(
      within(table()).getByRole('link', {
        name: `Dinner A, Lasagne, ${annNote}, ${bobNote}, 2 eating, ${away}`
      })
    ).toBeTruthy();
  });

  it('has no badge when the recipe suits everyone', () => {
    const input = facts({
      holiday: { ...facts().holiday, startDate: '2026-12-31', endDate: '2027-01-02' },
      attendees: [{ ...ann, dietaryNeeds: ['vegetarian'] }, bob],
      meals: [dinner]
    });
    render(PlannerGrid, {
      holidayId,
      facts: input,
      recipes: [{ ...lasagne, suitability: { vegetarian: 'suits' } }]
    });

    expect(table().querySelector('.diet-badge')).toBeNull();
    expect(
      within(table()).getByRole('link', { name: 'Dinner A, Lasagne, Ann, Bob, 2 eating' })
    ).toBeTruthy();
  });
});

describe('highlighting an attendee', () => {
  const mouse = { pointerType: 'mouse' };
  const fadedIn = (scope: HTMLElement) =>
    within(scope)
      .queryAllByRole('link')
      .filter((link) => link.classList.contains('faded'));
  // Icons in the chips, not the Highlight person control.
  const ringed = () =>
    [table(), phone()].flatMap((scope) => [...scope.querySelectorAll('.highlighted')]);

  it('fades the chips, in every cell and both layouts, that the hovered attendee isn’t eating at', async () => {
    setup();

    const dinnerAChip = within(table()).getByRole('link', { name: /Dinner A/ });
    await fireEvent.pointerEnter(within(dinnerAChip).getByRole('img', { name: 'Bob' }), mouse);

    for (const scope of [table(), phone()]) {
      expect(fadedIn(scope)).toEqual([within(scope).getByRole('link', { name: /Dinner B/ })]);
    }
    // Bob's icon in Dinner A, in the table and on the phone card.
    expect([...ringed()].map((icon) => icon.getAttribute('aria-label'))).toEqual(['Bob', 'Bob']);
  });

  it('fades nothing for an attendee eating at every chip', async () => {
    setup();

    const dinnerBChip = within(table()).getByRole('link', { name: /Dinner B/ });
    await fireEvent.pointerEnter(within(dinnerBChip).getByRole('img', { name: 'Ann' }), mouse);

    expect(fadedIn(table())).toEqual([]);
    expect(ringed()).toHaveLength(4);
  });

  it('clears every fade and ring when the mouse leaves the icon', async () => {
    setup();

    const icon = within(within(table()).getByRole('link', { name: /Dinner A/ })).getByRole('img', {
      name: 'Bob'
    });
    await fireEvent.pointerEnter(icon, mouse);
    await fireEvent.pointerLeave(icon, mouse);

    expect(fadedIn(table())).toEqual([]);
    expect(fadedIn(phone())).toEqual([]);
    expect(ringed()).toHaveLength(0);
  });

  it('does nothing for a touch', async () => {
    setup();

    const icon = within(within(table()).getByRole('link', { name: /Dinner A/ })).getByRole('img', {
      name: 'Bob'
    });
    await fireEvent.pointerEnter(icon, { pointerType: 'touch' });

    expect(fadedIn(table())).toEqual([]);
    expect(ringed()).toHaveLength(0);
  });

  it('fades each chip of a joined bar on its own', async () => {
    const series = meal('c4', 'Run', 'lunch', '2026-12-31T12:30', {
      mealtimes: ['2026-12-31', '2027-01-01', '2027-01-02'].map((date, n) => ({
        id: `0190a0b0-0000-7000-8000-0000000002c${n}`,
        at: `${date}T12:30`,
        attendeeIds: n === 1 ? [ann.id] : [ann.id, bob.id],
        cookIds: [],
        helpYourself: false
      }))
    });
    setup([series]);

    const [first, second, third] = within(table()).getAllByRole('link', { name: /^Run/ });
    if (!first || !second || !third) throw new Error('no bar');
    await fireEvent.pointerEnter(within(first).getByRole('img', { name: 'Bob' }), mouse);

    expect(fadedIn(table())).toEqual([second]);
    expect(third.classList.contains('faded')).toBe(false);
  });
});

describe('the Highlight person control', () => {
  const mouse = { pointerType: 'mouse' };
  const fadedIn = (scope: HTMLElement) =>
    within(scope)
      .queryAllByRole('link')
      .filter((link) => link.classList.contains('faded'));
  const picker = () => screen.getByRole('group', { name: t('plan.highlight.label') });
  const pressed = () =>
    within(picker())
      .getAllByRole('button')
      .filter((button) => button.getAttribute('aria-pressed') === 'true');
  const carol = { ...ann, id: '0190a0b0-0000-7000-8000-0000000000a3', name: 'Carol' };

  it('shows the control once, above both layouts, with the attendees in holiday order', () => {
    setup();

    expect(screen.getAllByRole('group', { name: t('plan.highlight.label') })).toHaveLength(1);
    const buttons = within(picker()).getAllByRole('button');
    expect(buttons.map((button) => button.getAttribute('aria-label'))).toEqual(['Ann', 'Bob']);
    // Before the table and the phone cards.
    for (const layout of [table(), phone()]) {
      expect(
        picker().compareDocumentPosition(layout) & Node.DOCUMENT_POSITION_FOLLOWING
      ).toBeTruthy();
    }
  });

  it('colours each attendee as the chips do', () => {
    setup();

    const chip = within(table()).getByRole('link', { name: /Dinner A/ });
    for (const name of ['Ann', 'Bob']) {
      const colour = (icon: Element | null) =>
        [...(icon?.classList ?? [])].find((name) => name.startsWith('person-'));
      const inPicker = within(picker()).getByRole('button', { name }).querySelector('.icon');
      expect(colour(inPicker)).toBeDefined();
      expect(colour(inPicker)).toBe(colour(within(chip).getByRole('img', { name })));
    }
  });

  it('fades, in both layouts, the chips the selected attendee isn’t eating at', async () => {
    const { user } = setup();

    await user.click(within(picker()).getByRole('button', { name: 'Bob' }));

    for (const scope of [table(), phone()]) {
      expect(fadedIn(scope)).toEqual([within(scope).getByRole('link', { name: /Dinner B/ })]);
    }
  });

  it('clears every fade when the selected attendee is pressed again', async () => {
    const { user } = setup();

    const bob = within(picker()).getByRole('button', { name: 'Bob' });
    await user.click(bob);
    await user.click(bob);

    expect(fadedIn(table())).toEqual([]);
    expect(fadedIn(phone())).toEqual([]);
  });

  it('shows a hovered icon over the selection, and the selection again after', async () => {
    const { user } = setup();
    await user.click(within(picker()).getByRole('button', { name: 'Bob' }));

    const dinnerBChip = within(table()).getByRole('link', { name: /Dinner B/ });
    const ann = within(dinnerBChip).getByRole('img', { name: 'Ann' });
    await fireEvent.pointerEnter(ann, mouse);
    expect(fadedIn(table())).toEqual([]);
    expect(screen.getByText(t('plan.highlight.status', { name: 'Ann' }))).not.toBeNull();

    await fireEvent.pointerLeave(ann, mouse);
    expect(fadedIn(table())).toEqual([dinnerBChip]);
    expect(screen.getByText(t('plan.highlight.status', { name: 'Bob' }))).not.toBeNull();
  });

  it('names an attendee hovered in a chip with nothing selected, without a Clear', async () => {
    setup();
    const clear = () => screen.queryByRole('button', { name: t('plan.highlight.clear') });

    const dinnerAChip = within(table()).getByRole('link', { name: /Dinner A/ });
    const bobIcon = within(dinnerAChip).getByRole('img', { name: 'Bob' });
    await fireEvent.pointerEnter(bobIcon, mouse);
    expect(screen.getByText(t('plan.highlight.status', { name: 'Bob' }))).not.toBeNull();
    expect(clear()).toBeNull();

    await fireEvent.pointerLeave(bobIcon, mouse);
    expect(screen.queryByText(t('plan.highlight.status', { name: 'Bob' }))).toBeNull();
  });

  it('clears the selection when its attendee leaves the holiday', async () => {
    const { user, input, rerender } = setup(undefined, undefined, undefined, undefined, [
      ann,
      bob,
      carol
    ]);
    await user.click(within(picker()).getByRole('button', { name: 'Bob' }));
    expect(fadedIn(table())).not.toEqual([]);

    await rerender({ facts: { ...input, attendees: [ann, carol] } });
    expect(fadedIn(table())).toEqual([]);
    expect(fadedIn(phone())).toEqual([]);
    expect(pressed()).toEqual([]);

    // Still cleared if they come back.
    await rerender({ facts: input });
    expect(pressed()).toEqual([]);
    expect(fadedIn(table())).toEqual([]);
  });

  it('isn’t shown with one attendee', () => {
    setup(undefined, undefined, undefined, undefined, [ann]);

    expect(screen.queryByRole('group', { name: t('plan.highlight.label') })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Ann' })).toBeNull();
  });
});

describe('the Highlight cook control', () => {
  const fadedIn = (scope: HTMLElement) =>
    within(scope)
      .queryAllByRole('link')
      .filter((link) => link.classList.contains('faded'));
  const cookGroup = () => screen.getByRole('group', { name: t('plan.highlight.cookLabel') });
  const chip = (scope: HTMLElement, name: RegExp) => within(scope).getByRole('link', { name });
  const withCooks = (base: Schemas['Meal'], cookIds: string[], helpYourself = false) => ({
    ...base,
    mealtimes: base.mealtimes.map((mealtime) => ({ ...mealtime, cookIds, helpYourself }))
  });
  // Bob cooks Dinner A and eats at it; Ann eats at both and cooks nothing; Dinner B is help yourself.
  const cooked = withCooks(dinnerA, [bob.id]);
  const helped = withCooks(dinnerB, [], true);

  it('lists help yourself, then only the attendees who cook', () => {
    setup([helped, cooked]);

    expect(
      within(cookGroup())
        .getAllByRole('button')
        .map((button) => button.getAttribute('aria-label'))
    ).toEqual([t('plan.highlight.helpYourself'), 'Bob']);
  });

  it('isn’t shown without a mealtime within the holiday’s dates', () => {
    setup([]);

    expect(screen.queryByRole('group', { name: t('plan.highlight.cookLabel') })).toBeNull();
  });

  it('counts only the mealtimes within the holiday’s dates', () => {
    // Early lunch is before the holiday: it's listed outside the dates, not as a chip.
    setup([withCooks(early, [bob.id], true)]);

    expect(screen.queryByRole('group', { name: t('plan.highlight.cookLabel') })).toBeNull();
  });

  describe('No cook', () => {
    const NONE = t('plan.highlight.noCook');
    const noCookButton = () => within(cookGroup()).queryByRole('button', { name: NONE });
    // Dinner B has no cooks; Dinner A is cooked by Bob; Picnic is help yourself.
    const picnic = withCooks(meal('c4', 'Picnic', 'lunch', '2027-01-01T12:30'), [], true);

    it('sits after help yourself, before the cooks', () => {
      setup([picnic, dinnerB, cooked]);

      expect(
        within(cookGroup())
          .getAllByRole('button')
          .map((button) => button.getAttribute('aria-label'))
      ).toEqual([t('plan.highlight.helpYourself'), NONE, 'Bob']);
    });

    it('is the whole group when no mealtime has a cook or is help yourself', () => {
      setup();

      expect(
        within(cookGroup())
          .getAllByRole('button')
          .map((button) => button.getAttribute('aria-label'))
      ).toEqual([NONE]);
    });

    it('fades, in both layouts, the chips with a cook or help yourself', async () => {
      const { user } = setup([picnic, dinnerB, cooked]);

      await user.click(noCookButton() ?? document.body);

      for (const scope of [table(), phone()]) {
        expect(fadedIn(scope)).toEqual([chip(scope, /Picnic/), chip(scope, /Dinner A/)]);
      }
    });

    it('doesn’t fade a chip whose only cook was deleted', async () => {
      const { user } = setup([withCooks(dinnerB, [gone]), cooked]);

      await user.click(noCookButton() ?? document.body);

      expect(fadedIn(table())).toEqual([chip(table(), /Dinner A/)]);
    });

    it('isn’t shown for a mealtime outside the holiday’s dates', () => {
      setup([helped, cooked, early]);

      expect(noCookButton()).toBeNull();
    });

    it('goes, and its selection clears, when the last unassigned mealtime gets a cook', async () => {
      const { user, input, rerender } = setup([picnic, dinnerB, cooked]);
      await user.click(noCookButton() ?? document.body);
      expect(fadedIn(table())).not.toEqual([]);

      await rerender({
        facts: { ...input, meals: [picnic, withCooks(dinnerB, [ann.id]), cooked] }
      });
      expect(noCookButton()).toBeNull();
      expect(fadedIn(table())).toEqual([]);
      expect(fadedIn(phone())).toEqual([]);
      expect(screen.queryByRole('button', { name: t('plan.highlight.clear') })).toBeNull();

      // Still cleared if a mealtime loses its cook again.
      await rerender({ facts: input });
      expect(noCookButton()?.getAttribute('aria-pressed')).toBe('false');
      expect(fadedIn(table())).toEqual([]);
    });
  });

  it('fades, in both layouts, the chips the selected cook isn’t cooking', async () => {
    const { user } = setup([helped, cooked]);

    await user.click(within(cookGroup()).getByRole('button', { name: 'Bob' }));

    for (const scope of [table(), phone()]) {
      expect(fadedIn(scope)).toEqual([chip(scope, /Dinner B/)]);
    }
  });

  it('fades, in both layouts, the chips that aren’t help yourself', async () => {
    const { user } = setup([helped, cooked]);

    await user.click(
      within(cookGroup()).getByRole('button', { name: t('plan.highlight.helpYourself') })
    );

    for (const scope of [table(), phone()]) {
      expect(fadedIn(scope)).toEqual([chip(scope, /Dinner A/)]);
    }
  });

  it('clears the selection when its cook no longer cooks any mealtime', async () => {
    const { user, input, rerender } = setup([helped, cooked]);
    await user.click(within(cookGroup()).getByRole('button', { name: 'Bob' }));
    expect(fadedIn(table())).not.toEqual([]);

    await rerender({ facts: { ...input, meals: [helped, dinnerA] } });
    expect(fadedIn(table())).toEqual([]);
    expect(fadedIn(phone())).toEqual([]);
    expect(within(cookGroup()).queryByRole('button', { name: 'Bob' })).toBeNull();

    // Still cleared if they cook again.
    await rerender({ facts: input });
    expect(fadedIn(table())).toEqual([]);
    expect(
      within(cookGroup()).getByRole('button', { name: 'Bob' }).getAttribute('aria-pressed')
    ).toBe('false');
  });

  it('clears the selection when no mealtime is help yourself any more', async () => {
    const { user, input, rerender } = setup([helped, cooked]);
    await user.click(
      within(cookGroup()).getByRole('button', { name: t('plan.highlight.helpYourself') })
    );
    expect(fadedIn(table())).not.toEqual([]);

    await rerender({ facts: { ...input, meals: [dinnerB, cooked] } });
    expect(fadedIn(table())).toEqual([]);
    expect(fadedIn(phone())).toEqual([]);

    await rerender({ facts: input });
    expect(fadedIn(table())).toEqual([]);
  });

  it('keeps a selected person when the cooks change', async () => {
    const { user, input, rerender } = setup([helped, cooked]);
    await user.click(
      within(screen.getByRole('group', { name: t('plan.highlight.label') })).getByRole('button', {
        name: 'Bob'
      })
    );

    await rerender({ facts: { ...input, meals: [dinnerB, dinnerA] } });
    expect(fadedIn(table())).toEqual([chip(table(), /Dinner B/)]);
  });
});

describe('PlannerGrid wide view', () => {
  const renderGrid = (wide?: boolean) =>
    render(PlannerGrid, {
      holidayId,
      facts: facts({
        holiday: { ...facts().holiday, startDate: '2026-12-31', endDate: '2027-01-02' },
        attendees: [ann, bob],
        meals: [dinnerB, dinnerA]
      }),
      recipes: [bolognese],
      ...(wide === undefined ? {} : { wide })
    });

  it('marks the table and its cells wide when wide', () => {
    renderGrid(true);

    expect(table().classList.contains('wide')).toBe(true);
    const cells = table().querySelectorAll('.cell');
    expect(cells.length).toBeGreaterThan(0);
    expect([...cells].every((cell) => cell.classList.contains('wide'))).toBe(true);
  });

  it.each([undefined, false])('leaves the table and its cells normal when wide is %s', (wide) => {
    renderGrid(wide);

    expect(table().classList.contains('wide')).toBe(false);
    expect(table().querySelectorAll('.cell.wide')).toHaveLength(0);
  });

  it('marks the planner wide only when wide, so only the table sets the frame’s width', () => {
    renderGrid(true);
    expect(document.querySelector('.planner')?.classList.contains('wide')).toBe(true);
  });

  it('leaves the planner normal when not wide', () => {
    renderGrid(false);
    expect(document.querySelector('.planner')?.classList.contains('wide')).toBe(false);
  });

  it('leaves the phone list normal when wide', () => {
    renderGrid(true);

    expect(phone().querySelectorAll('.cell.wide')).toHaveLength(0);
  });
});
