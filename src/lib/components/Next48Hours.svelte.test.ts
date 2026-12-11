import { render, screen, within } from '@testing-library/svelte';
import { describe, expect, it } from 'vitest';
import type { Schemas } from '#lib/api/client.js';
import type { LocalDateTime, ShoppingListLine, Shortfall } from '#lib/engine/index.js';
import { t } from '#lib/i18n/en.js';
import { recipe } from '#lib/test/catalogue.js';
import { holidayId, meta } from '#lib/test/holiday.js';
import Next48Hours from './Next48Hours.svelte';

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
const pie = recipe('Pie');

const meal = (id: string, name: string, at: string, recipeId: string | null): Schemas['Meal'] => ({
  id: `0190a0b0-0000-7000-8000-0000000c00${id}`,
  name,
  slot: 'dinner',
  recipeId,
  mealtimes: [
    {
      id: `0190a0b0-0000-7000-8000-0000000d00${id}`,
      at,
      attendeeIds: [ann.id, bob.id],
      cookIds: [],
      helpYourself: false
    }
  ],
  version: 1,
  ...meta
});
const feast = meal('01', 'Feast', '2026-12-30T18:00', pie.id);
const lunch = meal('02', 'Picnic', '2026-12-31T12:00', null);
const bigShop: Schemas['ShoppingTrip'] = {
  id: '0190a0b0-0000-7000-8000-0000000000b1',
  name: 'Big shop',
  at: '2026-12-31T09:00',
  sections: ['pantry'],
  status: 'planned',
  version: 1,
  ...meta
};

const line = (n: number): ShoppingListLine => ({
  ingredientId: `0190a0b0-0000-7000-8000-00000000010${n}`,
  listQuantity: 1,
  recordedQuantity: 0
});
const short = (ingredient: number): Shortfall => ({
  mealtimeId: feast.mealtimes[0]?.id ?? '',
  mealId: feast.id,
  ingredientId: `0190a0b0-0000-7000-8000-00000000010${ingredient}`,
  at: '2026-12-30T18:00',
  needed: 2,
  available: 1,
  missing: 1,
  past: false
});

function show(
  now: LocalDateTime | null = '2026-12-30T12:00',
  meals: Schemas['Meal'][] = [lunch, feast]
) {
  render(Next48Hours, {
    holidayId,
    meals,
    trips: [bigShop],
    attendees: [ann, bob],
    recipes: [pie],
    shortfalls: [short(1), short(2)],
    shoppingLists: new Map([[bigShop.id, [line(1), line(2), line(3)]]]),
    now
  });
}

const text = (element: HTMLElement) => element.textContent.replace(/\s+/g, ' ').trim();

describe('Next48Hours', () => {
  it('lists mealtimes and trips in order', () => {
    show();

    const rows = screen.getAllByRole('listitem');
    expect(rows.map((row) => within(row).getByRole('link').textContent.trim())).toEqual([
      'Feast',
      'Big shop',
      'Picnic'
    ]);
  });

  it('shows a mealtime’s time, recipe, servings and shortfall mark, linking to its editor', () => {
    show();

    const row = screen.getAllByRole('listitem')[0] as HTMLElement;
    expect(text(row)).toContain('Wed 30 Dec 18:00');
    expect(text(row)).toContain('Pie');
    expect(text(row)).toContain('2 eating');
    expect(text(row)).toContain('short of 2 ingredients');
    expect(within(row).getByText('!').getAttribute('aria-hidden')).toBe('true');
    expect(within(row).getByRole('link').getAttribute('href')).toBe(
      `/holidays/${holidayId}/meals/${feast.id}`
    );
  });

  it('shows a mealtime’s eaters as named icons, before its servings', () => {
    show();

    const row = screen.getAllByRole('listitem')[0] as HTMLElement;
    const icons = within(row).getAllByRole('img');
    expect(icons.map((icon) => icon.getAttribute('aria-label'))).toEqual(['Ann', 'Bob']);
    const servings = within(row).getByText('2 eating');
    for (const icon of icons) {
      expect(
        icon.compareDocumentPosition(servings) & Node.DOCUMENT_POSITION_FOLLOWING
      ).toBeTruthy();
    }
  });

  it('shows 5 icons and a +N for more than 6 eaters', () => {
    const names = ['Cat', 'Dan', 'Eve', 'Fay', 'Gus'];
    const more = names.map((name, n) => ({
      ...ann,
      id: `0190a0b0-0000-7000-8000-0000000000e${n}`,
      name
    }));
    const attendees = [ann, bob, ...more];
    const crowd: Schemas['Meal'] = {
      ...feast,
      mealtimes: feast.mealtimes.map((mealtime) => ({
        ...mealtime,
        attendeeIds: attendees.map(({ id }) => id)
      }))
    };
    render(Next48Hours, {
      holidayId,
      meals: [crowd],
      trips: [],
      attendees,
      recipes: [pie],
      shortfalls: [],
      shoppingLists: new Map(),
      now: '2026-12-30T12:00'
    });

    const row = screen.getAllByRole('listitem')[0] as HTMLElement;
    expect(
      within(row)
        .getAllByRole('img')
        .map((icon) => icon.getAttribute('aria-label'))
    ).toEqual([
      'Ann',
      'Bob',
      'Cat',
      'Dan',
      'Eve',
      t('people.icon.overflow', { names: 'Fay, Gus' })
    ]);
    expect(text(row)).toContain(t('people.icon.overflowCount', { count: 2 }));
  });

  it('shows no icons for a trip', () => {
    show();

    const row = screen.getAllByRole('listitem')[1] as HTMLElement;
    expect(within(row).queryAllByRole('img')).toEqual([]);
  });

  it('says when a mealtime has no recipe yet, and gives no mark when nothing is short', () => {
    show();

    const row = screen.getAllByRole('listitem')[2] as HTMLElement;
    expect(text(row)).toContain('Thu 31 Dec 12:00');
    expect(text(row)).toContain('No recipe yet');
    expect(text(row)).not.toContain('short of');
    expect(within(row).queryByText('!')).toBeNull();
  });

  it('shows a trip’s time and list size, linking to its page', () => {
    show();

    const row = screen.getAllByRole('listitem')[1] as HTMLElement;
    expect(text(row)).toContain('Thu 31 Dec 09:00');
    expect(text(row)).toContain('3 items');
    expect(within(row).getByRole('link').getAttribute('href')).toBe(
      `/holidays/${holidayId}/trips/${bigShop.id}`
    );
  });

  it('says when nothing is in the next 48 hours', () => {
    show('2027-01-05T12:00');

    expect(screen.getByText('Nothing in the next 48 hours')).toBeTruthy();
    expect(screen.queryByRole('list')).toBeNull();
  });

  it('shows nothing upcoming without a now', () => {
    show(null);

    expect(screen.getByText('Nothing in the next 48 hours')).toBeTruthy();
  });
});

describe('Next48Hours, nameless meals', () => {
  it('links a nameless mealtime’s recipe to its editor, without repeating it', () => {
    show('2026-12-30T12:00', [{ ...feast, name: '' }]);

    const row = screen.getAllByRole('listitem')[0] as HTMLElement;
    const link = within(row).getByRole('link', { name: 'Pie' });
    expect(link.getAttribute('href')).toBe(`/holidays/${holidayId}/meals/${feast.id}`);
    expect(within(row).getAllByText('Pie')).toHaveLength(1);
    expect(text(row)).toContain('2 eating');
  });

  it('links No recipe yet for a nameless mealtime with no recipe', () => {
    show('2026-12-30T12:00', [{ ...lunch, name: '' }]);

    const row = screen.getAllByRole('listitem')[1] as HTMLElement;
    expect(within(row).getByRole('link', { name: 'No recipe yet' })).toBeTruthy();
    expect(within(row).getAllByText('No recipe yet')).toHaveLength(1);
  });
});

describe('Next48Hours diet notes', () => {
  it('badges a mealtime’s eaters’ icons, named with the notes, with no diet notes list', () => {
    const lasagne = recipe('Lasagne', {
      suitability: { vegetarian: 'unsuitable', 'lactose-intolerant': 'adaptable' }
    });
    render(Next48Hours, {
      holidayId,
      meals: [meal('03', 'Feast', '2026-12-30T18:00', lasagne.id), lunch],
      trips: [],
      attendees: [
        { ...ann, dietaryNeeds: ['vegetarian'] },
        { ...bob, dietaryNeeds: ['lactose-intolerant'] }
      ],
      recipes: [lasagne],
      shortfalls: [],
      shoppingLists: new Map(),
      now: '2026-12-30T12:00'
    });

    expect(screen.queryByRole('list', { name: t('dietNotes.label') })).toBeNull();
    expect(screen.queryByText(/doesn’t suit|adaptable/u)).toBeNull();
    const badge = (name: string) =>
      screen
        .getByRole('img', { name })
        .querySelector('.diet-badge')
        ?.getAttribute('data-suitability');
    expect(badge('Ann (vegetarian): Lasagne doesn’t suit')).toBe('unsuitable');
    expect(badge('Bob (lactose intolerant): Lasagne is adaptable, see notes')).toBe('adaptable');
    // The picnic, with no recipe, has no notes: its icons keep their names.
    expect(screen.getAllByRole('img', { name: 'Ann' })).toHaveLength(1);
    expect(document.querySelectorAll('.diet-badge')).toHaveLength(2);
  });
});

describe('Next48Hours cooks', () => {
  const cat = { ...ann, id: '0190a0b0-0000-7000-8000-0000000000a3', name: 'Cat' };

  function showWith(fields: Partial<Schemas['Mealtime']>) {
    const cooked: Schemas['Meal'] = {
      ...feast,
      mealtimes: feast.mealtimes.map((mealtime) => ({ ...mealtime, ...fields }))
    };
    render(Next48Hours, {
      holidayId,
      meals: [cooked],
      trips: [],
      attendees: [ann, bob, cat],
      recipes: [pie],
      shortfalls: [],
      shoppingLists: new Map(),
      now: '2026-12-30T12:00'
    });
    return screen.getAllByRole('listitem')[0] as HTMLElement;
  }

  it('says who’s cooking, in attendee order, with decorative person icons', () => {
    const row = showWith({ cookIds: [cat.id, ann.id] });

    expect(within(row).getByText('Cooking: Ann, Cat')).toBeTruthy();
    const cooks = row.querySelector('.cooks .icons');
    expect(cooks?.getAttribute('aria-hidden')).toBe('true');
    expect(cooks?.querySelectorAll('.icon')).toHaveLength(2);
  });

  it('shows a cook who isn’t eating, but not among the eaters or servings', () => {
    const row = showWith({ cookIds: [cat.id] });

    expect(within(row).getByText('Cooking: Cat')).toBeTruthy();
    expect(
      within(row)
        .getAllByRole('img')
        .map((icon) => icon.getAttribute('aria-label'))
    ).toEqual(['Ann', 'Bob']);
    expect(text(row)).toContain('2 eating');
  });

  it('shows nothing about cooks with none, or only deleted ones', () => {
    const row = showWith({ cookIds: ['0190a0b0-0000-7000-8000-0000000000ff'] });

    expect(row.querySelector('.cooks')).toBeNull();
    expect(text(row)).not.toContain('Cooking');
  });

  it('says help yourself alone, with its icon', () => {
    const row = showWith({ helpYourself: true });

    expect(within(row).getByText('Help yourself')).toBeTruthy();
    expect(row.querySelector('.help-yourself-icon')).not.toBeNull();
  });

  it('says cooks and help yourself together', () => {
    const row = showWith({ cookIds: [ann.id], helpYourself: true });

    expect(within(row).getByText('Cooking: Ann, help yourself')).toBeTruthy();
  });

  it('says help yourself when its only cooks were deleted', () => {
    const row = showWith({
      cookIds: ['0190a0b0-0000-7000-8000-0000000000ff'],
      helpYourself: true
    });

    expect(within(row).getByText('Help yourself')).toBeTruthy();
    expect(text(row)).not.toContain('Cooking');
  });
});
