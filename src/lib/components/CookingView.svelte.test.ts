import { render, screen, within } from '@testing-library/svelte';
import { describe, expect, it } from 'vitest';
import type { Schemas } from '#lib/api/client.js';
import { plan as planOf } from '#lib/engine/index.js';
import { t } from '#lib/i18n/en.js';
import { ingredient, recipe as recipeOf } from '#lib/test/catalogue.js';
import { facts, holidayId, meta } from '#lib/test/holiday.js';
import CookingView from './CookingView.svelte';

type Attendee = Schemas['Attendee'];
type Meal = Schemas['Meal'];
type Recipe = Schemas['Recipe'];

const person = (n: number, overrides: Partial<Attendee> = {}): Attendee => ({
  id: `0190a0b0-0000-7000-8000-3000000000${String(n).padStart(2, '0')}`,
  name: ['Ann', 'Bob', 'Cat', 'Dan', 'Eve', 'Fay', 'Gus'][n - 1] ?? `Person ${n}`,
  awayDates: [],
  dietaryNeeds: [],
  version: 1,
  ...meta,
  ...overrides
});
const people = [
  person(1, { dietaryNeeds: ['vegetarian'] }),
  ...[2, 3, 4, 5, 6].map((n) => person(n)),
  person(7, { dietaryNeeds: ['lactose-intolerant'] })
];
const ids = (...ns: number[]) => ns.map((n) => people[n - 1]?.id ?? '');

const sauce = ingredient('Sauce', 'jar');
const pasta = ingredient('Pasta', 'g');
const cheese = ingredient('Cheese', 'g');

const bolognese = recipeOf('Bolognese', {
  servings: 4,
  lines: [
    { ingredientId: sauce.id, quantity: 2 },
    { ingredientId: pasta.id, quantity: 400 },
    { ingredientId: cheese.id, quantity: 100 }
  ],
  notes: 'Brown 500 g of mince.\nSimmer for 20 minutes, stirring now and then.',
  suitability: { vegetarian: 'unsuitable' }
});

const mealId = '0190a0b0-0000-7000-8000-4000000000c1';
const dinnerId = '0190a0b0-0000-7000-8000-4000000000d1';
const lunchId = '0190a0b0-0000-7000-8000-4000000000d2';
const emptyId = '0190a0b0-0000-7000-8000-4000000000d3';

function dinner(overrides: Partial<Meal> = {}): Meal {
  return {
    id: mealId,
    name: '',
    slot: 'dinner',
    recipeId: bolognese.id,
    mealtimes: [
      { id: dinnerId, at: '2026-12-27T18:30', attendeeIds: ids(1, 2, 3, 4, 5, 6, 7) },
      { id: lunchId, at: '2026-12-28T12:00', attendeeIds: ids(2, 3, 4, 5) },
      { id: emptyId, at: '2026-12-29T18:00', attendeeIds: [] }
    ],
    version: 1,
    ...meta,
    ...overrides
  };
}

const stockAdd = (
  item: Schemas['Ingredient'],
  quantity: number,
  n: number
): Schemas['StockChange'] => ({
  id: `0190a0b0-0000-7000-8000-5000000000e${String(n)}`,
  kind: 'add',
  ingredientId: item.id,
  quantity,
  at: '2026-12-26T00:00',
  version: 1,
  ...meta
});
const plenty = [stockAdd(sauce, 100, 1), stockAdd(pasta, 10000, 2), stockAdd(cheese, 10000, 3)];

function show(
  options: {
    mealtimeId?: string;
    meal?: Meal | undefined;
    recipe?: Recipe;
    stock?: Schemas['StockChange'][];
    attendees?: Attendee[];
  } = {}
) {
  const { mealtimeId = dinnerId, recipe = bolognese, stock = plenty, attendees = people } = options;
  // An explicit `meal: undefined` is an unknown meal, not the default.
  const meal = Object.hasOwn(options, 'meal') ? options.meal : dinner();
  const holiday = facts({ attendees, meals: meal ? [meal] : [], stockChanges: stock });
  const ingredients = [sauce, pasta, cheese];
  const plan = planOf(holiday, { recipes: [recipe], ingredients }, '2026-12-26T09:00');
  return render(CookingView, {
    holidayId,
    holidayName: 'Summer',
    mealId,
    mealtimeId,
    meal,
    recipes: [recipe],
    ingredients,
    attendees,
    plan
  });
}

const header = (): HTMLElement => {
  const found = screen.getByRole('heading', { level: 1 }).closest('header');
  if (!found) throw new Error('No header');
  return found;
};
const ingredientList = () => screen.getByRole('list', { name: t('cook.ingredients') });
const lines = () =>
  within(ingredientList())
    .getAllByRole('listitem')
    .map((item) => item.textContent?.replace(/\s+/gu, ' ').trim());

describe('CookingView', () => {
  it('heads the page with the meal’s label', () => {
    show();

    expect(screen.getByRole('heading', { level: 1 }).textContent?.trim()).toBe('Bolognese');
  });

  it('heads a named meal with its name', () => {
    show({ meal: dinner({ name: 'Feast' }) });

    expect(screen.getByRole('heading', { level: 1 }).textContent?.trim()).toBe('Feast');
  });

  it('says how many it’s for, how many the recipe serves, and the local time', () => {
    show();

    expect(screen.getByText('For 7 · recipe serves 4')).toBeTruthy();
    expect(screen.getByText('Sun 27 Dec 18:30')).toBeTruthy();
  });

  it('shows a named icon for each eater in the header, in attendee order', () => {
    show({ mealtimeId: lunchId });

    const icons = within(header()).getAllByRole('img');
    expect(icons.map((icon) => icon.getAttribute('aria-label'))).toEqual([
      'Bob',
      'Cat',
      'Dan',
      'Eve'
    ]);
    expect(icons.map((icon) => icon.getAttribute('title'))).toEqual(['Bob', 'Cat', 'Dan', 'Eve']);
    expect(icons.map((icon) => icon.textContent?.trim())).toEqual(['B', 'C', 'D', 'E']);
  });

  it('shows every eater’s icon with no “+N”, however many there are', () => {
    const nine = [...people, person(8, { name: 'Hal' }), person(9, { name: 'Ivy' })];
    const meal = dinner({
      mealtimes: [
        { id: dinnerId, at: '2026-12-27T18:30', attendeeIds: nine.map((each) => each.id) }
      ]
    });

    // No suitability, so no notes: every icon is named by its eater.
    show({ meal, attendees: nine, recipe: { ...bolognese, suitability: {} } });

    const icons = within(header()).getAllByRole('img');
    expect(icons.map((icon) => icon.getAttribute('aria-label'))).toEqual(
      nine.map((each) => each.name)
    );
    expect(screen.queryByText(/^\+\d+$/u)).toBeNull();
  });

  it('lists each ingredient scaled, with its unit, in the recipe’s order', () => {
    show();

    expect(lines()).toEqual(['3.5 jar Sauce', '700 g Pasta', '175 g Cheese']);
  });

  it('scales to the attendees of the mealtime shown', () => {
    show({ mealtimeId: lunchId });

    expect(screen.getByText('For 4 · recipe serves 4')).toBeTruthy();
    expect(screen.getByText('Mon 28 Dec 12:00')).toBeTruthy();
    expect(lines()).toEqual(['2 jar Sauce', '400 g Pasta', '100 g Cheese']);
  });

  it('says in text how short a short line is', () => {
    show({ stock: [stockAdd(sauce, 100, 1), stockAdd(pasta, 500, 2), stockAdd(cheese, 1000, 3)] });

    expect(lines()).toEqual(['3.5 jar Sauce', '700 g Pasta 200 g short', '175 g Cheese']);
    const short = within(ingredientList()).getByText('200 g short');
    expect(short.closest('li')?.textContent).toContain('Pasta');
  });

  it('shows the diet notes for this mealtime’s attendees', () => {
    show();

    const notes = screen.getByRole('list', { name: t('dietNotes.label') });
    expect(
      within(notes)
        .getAllByRole('listitem')
        .map((item) => item.textContent?.trim())
    ).toEqual(['Ann (vegetarian): Bolognese doesn’t suit']);
  });

  it('leaves out diet notes for attendees not eating at this mealtime', () => {
    show({ mealtimeId: lunchId });

    expect(screen.queryByRole('list', { name: t('dietNotes.label') })).toBeNull();
  });

  it('shows the recipe’s notes as written, saying their numbers aren’t scaled', () => {
    show();

    const notes = screen.getByRole('region', { name: t('cook.notes') });
    expect(notes.textContent).toContain(
      'Brown 500 g of mince.\nSimmer for 20 minutes, stirring now and then.'
    );
    expect(within(notes).getByText(t('cook.notScaled'))).toBeTruthy();
  });

  it('doesn’t say the notes aren’t scaled when the recipe serves the same number', () => {
    show({ mealtimeId: lunchId });

    expect(screen.getByRole('region', { name: t('cook.notes') })).toBeTruthy();
    expect(screen.queryByText(t('cook.notScaled'))).toBeNull();
  });

  it('leaves out the notes when the recipe has none', () => {
    show({ recipe: { ...bolognese, notes: '' } });

    expect(screen.queryByRole('region', { name: t('cook.notes') })).toBeNull();
  });

  it('links back to the meal', () => {
    show();

    const back = screen.getByRole('link', { name: t('cook.back') });
    expect(back.getAttribute('href')).toBe(`/holidays/${holidayId}/meals/${mealId}`);
  });

  it.each([
    ['an unknown mealtime', { mealtimeId: 'nope' }],
    ['a mealtime no one is eating at', { mealtimeId: emptyId }],
    ['a meal without a recipe', { meal: dinner({ recipeId: null }) }],
    ['an unknown meal', { meal: undefined }]
  ])('says there’s nothing to cook for %s, linking back to the meal', (_, options) => {
    show(options);

    expect(screen.getByRole('heading', { level: 1 }).textContent?.trim()).toBe(
      t('cook.nothing.heading')
    );
    expect(screen.queryByRole('list', { name: t('cook.ingredients') })).toBeNull();
    const back = screen.getByRole('link', { name: t('cook.back') });
    expect(back.getAttribute('href')).toBe(`/holidays/${holidayId}/meals/${mealId}`);
  });
});

describe('CookingView, the recipe’s suitability', () => {
  const header = () => screen.getByRole('heading', { level: 1 }).closest('header') as HTMLElement;
  const symbols = () =>
    [...header().querySelectorAll<HTMLElement>('.symbol[data-suitability]')].map((s) => s.title);

  it('shows the recipe’s suitability as symbols in the header, outside the heading', () => {
    show();

    expect(symbols()).toEqual(['Vegetarian: doesn’t suit']);
    expect(within(header()).getByText('Vegetarian: doesn’t suit')).toBeTruthy();
    expect(screen.getByRole('heading', { level: 1 }).textContent?.trim()).toBe('Bolognese');
  });

  it('shows none when the recipe has no needs set', () => {
    const plain = { ...bolognese, suitability: {} };
    show({ recipe: plain });

    expect(symbols()).toEqual([]);
  });
});

describe('CookingView diet badges', () => {
  const badge = (name: string) =>
    within(header())
      .getByRole('img', { name })
      .querySelector('.diet-badge')
      ?.getAttribute('data-suitability');

  it('badges an eater’s icon with their notes, named by the notes', () => {
    show({
      recipe: {
        ...bolognese,
        suitability: { vegetarian: 'unsuitable', 'lactose-intolerant': 'adaptable' }
      }
    });

    expect(badge('Ann (vegetarian): Bolognese doesn’t suit')).toBe('unsuitable');
    expect(badge('Gus (lactose intolerant): Bolognese is adaptable, see notes')).toBe('adaptable');
    expect(header().querySelectorAll('.diet-badge')).toHaveLength(2);
  });

  it('keeps an eater without notes named by their name, with no badge', () => {
    show();

    expect(badge('Ann (vegetarian): Bolognese doesn’t suit')).toBe('unsuitable');
    const bob = within(header()).getByRole('img', { name: 'Bob' });
    expect(bob.querySelector('.diet-badge')).toBeNull();
    // Gus's need isn't set for the recipe, so he has no note.
    expect(
      within(header()).getByRole('img', { name: 'Gus' }).querySelector('.diet-badge')
    ).toBeNull();
  });

  it('still lists the diet notes below the badged icons', () => {
    show();

    const notes = screen.getByRole('list', { name: t('dietNotes.label') });
    expect(
      within(notes)
        .getAllByRole('listitem')
        .map((item) => item.textContent?.trim())
    ).toEqual(['Ann (vegetarian): Bolognese doesn’t suit']);
  });
});
