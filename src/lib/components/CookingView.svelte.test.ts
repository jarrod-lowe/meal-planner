import { render, screen, within } from '@testing-library/svelte';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it } from 'vitest';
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
  note: '',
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
      {
        id: dinnerId,
        at: '2026-12-27T18:30',
        attendeeIds: ids(1, 2, 3, 4, 5, 6, 7),
        cookIds: [],
        helpYourself: false
      },
      {
        id: lunchId,
        at: '2026-12-28T12:00',
        attendeeIds: ids(2, 3, 4, 5),
        cookIds: [],
        helpYourself: false
      },
      { id: emptyId, at: '2026-12-29T18:00', attendeeIds: [], cookIds: [], helpYourself: false }
    ],
    version: 1,
    ...meta,
    ...overrides
  };
}

const stockAdd = (
  item: Schemas['Ingredient'],
  quantity: number,
  n: number,
  at = '2026-12-26T00:00'
): Schemas['StockChange'] => ({
  id: `0190a0b0-0000-7000-8000-5000000000e${String(n)}`,
  kind: 'add',
  ingredientId: item.id,
  quantity,
  at,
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
    ingredients?: Schemas['Ingredient'][];
  } = {}
) {
  const {
    mealtimeId = dinnerId,
    recipe = bolognese,
    stock = plenty,
    attendees = people,
    ingredients = [sauce, pasta, cheese]
  } = options;
  // An explicit `meal: undefined` is an unknown meal, not the default.
  const meal = Object.hasOwn(options, 'meal') ? options.meal : dinner();
  const holiday = facts({ attendees, meals: meal ? [meal] : [], stockChanges: stock });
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
        {
          id: dinnerId,
          at: '2026-12-27T18:30',
          attendeeIds: nine.map((each) => each.id),
          cookIds: [],
          helpYourself: false
        }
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
    const text = notes.querySelector('.note-text p');
    expect(text?.textContent).toBe(
      'Brown 500 g of mince.Simmer for 20 minutes, stirring now and then.'
    );
    expect(text?.querySelectorAll('br')).toHaveLength(1);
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

describe('CookingView ticks', () => {
  const storageKey = (id: string) => `meal-planner:cook-ticks:${id}`;
  const box = (name: string) => screen.getByRole<HTMLInputElement>('checkbox', { name });
  const store = (id: string, keys: string[], touched = Date.now()) => {
    localStorage.setItem(storageKey(id), JSON.stringify({ touched, keys }));
  };
  const clearButton = () => screen.queryByRole('button', { name: t('cook.clearTicks') });

  beforeEach(() => {
    localStorage.clear();
  });

  it('makes each line a checkbox named by its full text, shortfall included', () => {
    show({ stock: [stockAdd(sauce, 100, 1), stockAdd(pasta, 500, 2), stockAdd(cheese, 1000, 3)] });

    const boxes = within(ingredientList()).getAllByRole('checkbox');
    expect(boxes).toHaveLength(3);
    expect(box('3.5 jar Sauce').checked).toBe(false);
    expect(box('700 g Pasta 200 g short')).toBeTruthy();
    expect(box('175 g Cheese')).toBeTruthy();
  });

  it('ticks and unticks a line when clicked, saving it for the mealtime', async () => {
    const user = userEvent.setup();
    show();

    await user.click(box('700 g Pasta'));

    expect(box('700 g Pasta').checked).toBe(true);
    expect(box('700 g Pasta').closest('li')?.classList.contains('ticked')).toBe(true);
    expect(
      (JSON.parse(localStorage.getItem(storageKey(dinnerId)) ?? '{}') as { keys?: unknown }).keys
    ).toEqual([pasta.id]);

    await user.click(box('700 g Pasta'));

    expect(box('700 g Pasta').checked).toBe(false);
    expect(box('700 g Pasta').closest('li')?.classList.contains('ticked')).toBe(false);
    expect(localStorage.getItem(storageKey(dinnerId))).toBeNull();
  });

  it('ticks a line by tapping its text', async () => {
    const user = userEvent.setup();
    show();

    await user.click(within(ingredientList()).getByText('Pasta'));

    expect(box('700 g Pasta').checked).toBe(true);
  });

  it('ticks a line from the keyboard', async () => {
    const user = userEvent.setup();
    show();

    box('3.5 jar Sauce').focus();
    await user.keyboard(' ');

    expect(box('3.5 jar Sauce').checked).toBe(true);
  });

  it('shows the ticks saved for the mealtime on a fresh render', () => {
    store(dinnerId, [sauce.id, cheese.id]);
    show();

    expect(box('3.5 jar Sauce').checked).toBe(true);
    expect(box('700 g Pasta').checked).toBe(false);
    expect(box('175 g Cheese').checked).toBe(true);
  });

  it('doesn’t show one mealtime’s ticks on another mealtime of the same meal', () => {
    store(dinnerId, [sauce.id]);
    show({ mealtimeId: lunchId });

    expect(box('2 jar Sauce').checked).toBe(false);
  });

  it('loads the other mealtime’s ticks when the mealtime changes', async () => {
    store(lunchId, [pasta.id]);
    const { rerender } = show();

    expect(box('700 g Pasta').checked).toBe(false);

    await rerender({ mealtimeId: lunchId });

    expect(box('400 g Pasta').checked).toBe(true);
  });

  it('ignores a tick for an ingredient no longer in the recipe', () => {
    store(dinnerId, ['0190a0b0-0000-7000-8000-9999999999ff']);
    show();

    expect(lines()).toEqual(['3.5 jar Sauce', '700 g Pasta', '175 g Cheese']);
    expect(
      within(ingredientList())
        .getAllByRole<HTMLInputElement>('checkbox')
        .some((each) => each.checked)
    ).toBe(false);
    expect(clearButton()).toBeNull();
  });

  it('prunes ticks untouched for over 48 hours when it opens', () => {
    store(lunchId, [sauce.id], Date.now() - 49 * 60 * 60 * 1000);
    show();

    expect(localStorage.getItem(storageKey(lunchId))).toBeNull();
  });

  it('hides Clear ticks when nothing is ticked', () => {
    show();

    expect(clearButton()).toBeNull();
  });

  it('shows Clear ticks after a tick', async () => {
    const user = userEvent.setup();
    show();

    await user.click(box('175 g Cheese'));

    expect(clearButton()).toBeTruthy();
  });

  it('unticks every line with Clear ticks, removing the stored entry', async () => {
    const user = userEvent.setup();
    store(dinnerId, [sauce.id, pasta.id]);
    show();

    const button = clearButton();
    if (!button) throw new Error('No Clear ticks button');
    await user.click(button);

    expect(
      within(ingredientList())
        .getAllByRole<HTMLInputElement>('checkbox')
        .map((each) => each.checked)
    ).toEqual([false, false, false]);
    expect(localStorage.getItem(storageKey(dinnerId))).toBeNull();
    expect(clearButton()).toBeNull();
  });

  it('moves focus to the first line’s checkbox after Clear ticks', async () => {
    const user = userEvent.setup();
    show();

    await user.click(box('175 g Cheese'));
    const button = clearButton();
    if (!button) throw new Error('No Clear ticks button');
    await user.click(button);

    expect(document.activeElement).toBe(box('3.5 jar Sauce'));
  });
});

describe('CookingView person notes', () => {
  const noted = (
    notes: Record<number, string>,
    overrides: Record<number, Partial<Attendee>> = {}
  ) =>
    people.map((attendee, i) => ({
      ...attendee,
      ...overrides[i + 1],
      note: notes[i + 1] ?? ''
    }));
  const personNotes = () => screen.queryByRole('list', { name: t('cook.personNotes') });
  // The eaters' items (not the items of a list inside a note): name, then note.
  const eaters = (list: HTMLElement) => [...list.children] as HTMLElement[];
  const items = (list: HTMLElement) =>
    eaters(list).map((item) => [
      item.querySelector('.eater')?.textContent.trim(),
      item.querySelector('.note-text')?.textContent.trim()
    ]);

  it('lists the eaters’ notes in attendee order, after the diet notes', () => {
    show({
      attendees: noted({ 7: 'Bring the oat milk', 1: 'Hates mushrooms', 3: 'Early to bed' })
    });

    const list = personNotes();
    if (!list) throw new Error('No person notes');
    expect(items(list)).toEqual([
      ['Ann', 'Hates mushrooms'],
      ['Cat', 'Early to bed'],
      ['Gus', 'Bring the oat milk']
    ]);
    const diet = screen.getByRole('list', { name: t('dietNotes.label') });
    expect(diet.compareDocumentPosition(list) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('keeps a note’s line breaks', () => {
    show({ attendees: noted({ 2: 'Hates mushrooms\nLoves olives' }) });

    const list = personNotes();
    if (!list) throw new Error('No person notes');
    expect(items(list)).toEqual([['Bob', 'Hates mushroomsLoves olives']]);
    expect(list.querySelectorAll('.note-text br')).toHaveLength(1);
  });

  it('shows the name, then the note formatted below it', () => {
    show({ attendees: noted({ 2: 'Allergies:\n\n- *peanuts*\n- shellfish' }) });

    const list = personNotes();
    if (!list) throw new Error('No person notes');
    const [bob] = eaters(list);
    if (!bob) throw new Error('No item');
    const name = bob.querySelector('.eater');
    const note = bob.querySelector('.note-text');
    expect(name?.textContent.trim()).toBe('Bob');
    expect(
      name && note && name.compareDocumentPosition(note) & Node.DOCUMENT_POSITION_FOLLOWING
    ).toBeTruthy();
    const nested = note?.querySelector('ul');
    if (!nested) throw new Error('No list in the note');
    expect(
      within(nested)
        .getAllByRole('listitem')
        .map((item) => item.textContent.trim())
    ).toEqual(['peanuts', 'shellfish']);
    expect(nested.querySelector('em')?.textContent).toBe('peanuts');
  });

  it('leaves out the notes of attendees not eating, or away, at this mealtime', () => {
    // Lunch is Bob, Cat, Dan and Eve; Fay is away that day, so isn't eating.
    show({
      mealtimeId: lunchId,
      attendees: noted(
        { 1: 'Hates mushrooms', 4: 'Likes it spicy', 6: 'Back on the 29th' },
        { 6: { awayDates: [{ from: '2026-12-28', to: '2026-12-28' }] } }
      )
    });

    const list = personNotes();
    if (!list) throw new Error('No person notes');
    expect(items(list)).toEqual([['Dan', 'Likes it spicy']]);
  });

  it('lists them when the mealtime has no diet notes', () => {
    show({ recipe: { ...bolognese, suitability: {} }, attendees: noted({ 5: 'Hates mushrooms' }) });

    expect(screen.queryByRole('list', { name: t('dietNotes.label') })).toBeNull();
    const list = personNotes();
    if (!list) throw new Error('No person notes');
    expect(items(list)).toEqual([['Eve', 'Hates mushrooms']]);
  });

  it('shows no list when no eater has a note', () => {
    show({ mealtimeId: lunchId, attendees: noted({ 1: 'Hates mushrooms', 7: '  ' }) });

    expect(personNotes()).toBeNull();
  });
});

describe('CookingView note tick-boxes', () => {
  const storageKey = `meal-planner:cook-ticks:${dinnerId}`;
  const stored = () =>
    (JSON.parse(localStorage.getItem(storageKey) ?? '{}') as { keys?: string[] }).keys ?? [];
  const store = (keys: string[]) => {
    localStorage.setItem(storageKey, JSON.stringify({ touched: Date.now(), keys }));
  };
  const notesRegion = () => screen.getByRole('region', { name: t('cook.notes') });
  const personNotes = () => screen.getByRole('list', { name: t('cook.personNotes') });
  const noteBox = (name: string, inside: HTMLElement = notesRegion()) =>
    within(inside).getByRole<HTMLInputElement>('checkbox', { name });
  const clearButton = () => screen.queryByRole('button', { name: t('cook.clearTicks') });
  const method = {
    ...bolognese,
    notes: 'Method:\n\n1. [ ] Brown the mince\n2. [x] Boil the water\n3. [ ] Taste'
  };
  const bob = people[1] as Attendee;
  const withNote = (note: string) =>
    people.map((attendee) => (attendee.id === bob.id ? { ...attendee, note } : attendee));

  beforeEach(() => {
    localStorage.clear();
  });

  it('ticks a recipe note’s tick-box, striking it through, and keeps it after a remount', async () => {
    const user = userEvent.setup();
    const { unmount } = show({ recipe: method });

    expect(noteBox('Brown the mince').checked).toBe(false);
    await user.click(noteBox('Brown the mince'));

    expect(noteBox('Brown the mince').checked).toBe(true);
    expect(noteBox('Brown the mince').closest('li')?.classList.contains('ticked')).toBe(true);
    expect(stored()).toEqual(['note:recipe:0:Brown the mince']);

    unmount();
    show({ recipe: method });

    expect(noteBox('Brown the mince').checked).toBe(true);
  });

  it('unticks an item written [x], and keeps it unticked after a remount', async () => {
    const user = userEvent.setup();
    const { unmount } = show({ recipe: method });

    expect(noteBox('Boil the water').checked).toBe(true);
    await user.click(noteBox('Boil the water'));

    expect(noteBox('Boil the water').checked).toBe(false);
    expect(noteBox('Boil the water').closest('li')?.classList.contains('ticked')).toBe(false);

    unmount();
    show({ recipe: method });

    expect(noteBox('Boil the water').checked).toBe(false);
  });

  it('shows Clear ticks for a note’s tick alone', async () => {
    const user = userEvent.setup();
    show({ recipe: method });

    expect(clearButton()).toBeNull();
    await user.click(noteBox('Taste'));

    expect(clearButton()).toBeTruthy();
  });

  it('shows Clear ticks when an item written [x] is unticked', async () => {
    const user = userEvent.setup();
    show({ recipe: method });

    await user.click(noteBox('Boil the water'));

    expect(clearButton()).toBeTruthy();
  });

  it('ignores a stored note key that no note shown has', () => {
    store(['note:recipe:0:Long gone', `note:${bob.id}:0:Taste`]);
    show({ recipe: method });

    expect(clearButton()).toBeNull();
  });

  it('clears ingredient and note ticks together, putting [x] items back as written', async () => {
    const user = userEvent.setup();
    show({ recipe: method, attendees: withNote('- [ ] Salt on the side') });

    await user.click(screen.getByRole('checkbox', { name: '700 g Pasta' }));
    await user.click(noteBox('Brown the mince'));
    await user.click(noteBox('Boil the water'));
    await user.click(noteBox('Salt on the side', personNotes()));
    const button = clearButton();
    if (!button) throw new Error('No Clear ticks button');
    await user.click(button);

    expect(screen.getByRole<HTMLInputElement>('checkbox', { name: '700 g Pasta' }).checked).toBe(
      false
    );
    expect(noteBox('Brown the mince').checked).toBe(false);
    expect(noteBox('Boil the water').checked).toBe(true);
    expect(noteBox('Salt on the side', personNotes()).checked).toBe(false);
    expect(localStorage.getItem(storageKey)).toBeNull();
    expect(clearButton()).toBeNull();
    expect(document.activeElement).toBe(screen.getByRole('checkbox', { name: '3.5 jar Sauce' }));
  });

  it('keeps a person note’s tick-boxes apart from the recipe’s', async () => {
    const user = userEvent.setup();
    show({ recipe: method, attendees: withNote('- [ ] Taste') });

    await user.click(noteBox('Taste', personNotes()));

    expect(noteBox('Taste', personNotes()).checked).toBe(true);
    expect(noteBox('Taste').checked).toBe(false);
    expect(stored()).toEqual([`note:${bob.id}:0:Taste`]);

    await user.click(noteBox('Taste'));

    expect(stored().sort()).toEqual([`note:${bob.id}:0:Taste`, 'note:recipe:0:Taste'].sort());
  });
});

describe('CookingView cooks', () => {
  /** The cooking view of the lunch (Bob, Cat, Dan, Eve eating), with these fields. */
  function showLunch(fields: Partial<Schemas['Mealtime']>) {
    const meal = dinner({
      mealtimes: [
        {
          id: lunchId,
          at: '2026-12-28T12:00',
          attendeeIds: ids(2, 3, 4, 5),
          cookIds: [],
          helpYourself: false,
          ...fields
        }
      ]
    });
    show({ meal, mealtimeId: lunchId });
  }

  it('says who’s cooking in the header, in attendee order, with decorative icons', () => {
    showLunch({ cookIds: ids(3, 2) });

    expect(within(header()).getByText('Cooking: Bob, Cat')).toBeTruthy();
    const icons = header().querySelector('.cooks .icons');
    expect(icons?.getAttribute('aria-hidden')).toBe('true');
    expect(icons?.querySelectorAll('.icon')).toHaveLength(2);
  });

  it('shows a cook who isn’t eating, but not among the eaters or servings', () => {
    showLunch({ cookIds: ids(1) });

    expect(within(header()).getByText('Cooking: Ann')).toBeTruthy();
    expect(
      within(header())
        .getAllByRole('img')
        .map((icon) => icon.getAttribute('aria-label'))
    ).toEqual(['Bob', 'Cat', 'Dan', 'Eve']);
    expect(screen.getByText('For 4 · recipe serves 4')).toBeTruthy();
  });

  it('shows nothing about cooks with none, or only deleted ones', () => {
    showLunch({ cookIds: ['0190a0b0-0000-7000-8000-3000000000ff'] });

    expect(header().querySelector('.cooks')).toBeNull();
    expect(header().textContent).not.toContain('Cooking');
  });

  it('says help yourself alone, with its icon', () => {
    showLunch({ helpYourself: true });

    expect(within(header()).getByText('Help yourself')).toBeTruthy();
    expect(header().querySelector('.help-yourself-icon')).not.toBeNull();
  });

  it('says cooks and help yourself together', () => {
    showLunch({ cookIds: ids(2), helpYourself: true });

    expect(within(header()).getByText('Cooking: Bob, help yourself')).toBeTruthy();
  });

  it('says help yourself when its only cooks were deleted', () => {
    showLunch({ cookIds: ['0190a0b0-0000-7000-8000-3000000000ff'], helpYourself: true });

    expect(within(header()).getByText('Help yourself')).toBeTruthy();
    expect(header().textContent).not.toContain('Cooking');
  });
});

describe('CookingView freshness', () => {
  // Dinner is on the 27th. Stock added on D with keepsDays N is off from D + N + 1.
  const keeping = (keepsDays: number) => ({ ...cheese, keepsDays });
  const showKeeping = (keepsDays: number, at: string, quantity = 10000) =>
    show({
      ingredients: [sauce, pasta, keeping(keepsDays)],
      stock: [stockAdd(sauce, 100, 1), stockAdd(pasta, 10000, 2), stockAdd(cheese, quantity, 3, at)]
    });
  const cheeseLine = () => {
    const found = within(ingredientList()).getByText('Cheese').closest('li');
    if (!found) throw new Error('No cheese line');
    return found;
  };

  it.each([
    [0, '2026-12-24T09:00', '175 g Cheese May have gone off 2 days ago', true],
    [0, '2026-12-26T09:00', '175 g Cheese May have gone off today', true],
    [1, '2026-12-26T09:00', '175 g Cheese Use soon May go off tomorrow', false],
    [3, '2026-12-26T09:00', '175 g Cheese Use soon May go off in 3 days', false],
    [4, '2026-12-26T09:00', '175 g Cheese', false]
  ])('keeping %i days from %s, the line reads %j', (keepsDays, at, text, stale) => {
    showKeeping(keepsDays, at);

    expect(lines()[2]).toBe(text);
    expect(cheeseLine().classList.contains('stale')).toBe(stale);
  });

  it('shows the use soon label as a pill in text', () => {
    showKeeping(2, '2026-12-26T09:00');

    const pill = within(cheeseLine()).getByText(t('cook.useSoon'));
    expect(pill.classList.contains('pill')).toBe(true);
    expect(within(cheeseLine()).getByText('May go off in 2 days')).toBeTruthy();
  });

  it('shows a short, stale line both texts', () => {
    showKeeping(0, '2026-12-24T09:00', 100);

    expect(lines()[2]).toBe('175 g Cheese 75 g short May have gone off 2 days ago');
  });

  it('never shows the keep time', () => {
    // Keeps 2 days, added on the 24th: off from the 27th, so "today".
    showKeeping(2, '2026-12-24T09:00');

    expect(lines()[2]).toBe('175 g Cheese May have gone off today');
    expect(document.body.textContent).not.toMatch(/2 days|keep/iu);
  });

  it("names a line's checkbox with its freshness text", () => {
    showKeeping(1, '2026-12-26T09:00');

    expect(
      screen.getByRole('checkbox', { name: '175 g Cheese Use soon May go off tomorrow' })
    ).toBeTruthy();
  });
});

describe('CookingView use soon', () => {
  const coleslaw = ingredient('Coleslaw', 'tub', { keepsDays: 1 });
  const milk = ingredient('Milk', 'l', { keepsDays: 0 });
  const butter = ingredient('Butter', 'g', { keepsDays: 0 });
  const bread = ingredient('Bread', 'loaf', { keepsDays: 9 });
  const staleCheese = { ...cheese, keepsDays: 0 };

  const showUseSoon = () =>
    show({
      ingredients: [sauce, pasta, staleCheese, coleslaw, milk, butter, bread],
      stock: [
        ...plenty,
        stockAdd(coleslaw, 1, 4),
        stockAdd(milk, 2, 5),
        // After dinner: nothing in stock then.
        stockAdd(butter, 250, 6, '2026-12-27T20:00'),
        stockAdd(bread, 1, 7)
      ]
    });
  const useSoonList = () => screen.getByRole('list', { name: t('cook.useSoon') });

  it('lists other ingredients in stock that may go off soon, soonest first', () => {
    showUseSoon();

    expect(screen.getByRole('heading', { level: 2, name: t('cook.useSoon') })).toBeTruthy();
    expect(
      within(useSoonList())
        .getAllByRole('listitem')
        .map((item) => item.textContent?.replace(/\s+/gu, ' ').trim())
    ).toEqual(['Milk, 2 l · May have gone off today', 'Coleslaw, 1 tub · May go off tomorrow']);
  });

  it("leaves out the recipe's own ingredients, even when stale", () => {
    showUseSoon();

    expect(lines()[2]).toBe('175 g Cheese May have gone off today');
    expect(within(useSoonList()).queryByText(/Cheese/u)).toBeNull();
  });

  it('comes after the ingredients and before the notes', () => {
    showUseSoon();

    const heading = screen.getByRole('heading', { name: t('cook.useSoon') });
    const ingredients = screen.getByRole('heading', { name: t('cook.ingredients') });
    const notes = screen.getByRole('heading', { name: t('cook.notes') });
    expect(ingredients.compareDocumentPosition(heading) & Node.DOCUMENT_POSITION_FOLLOWING).toBe(
      Node.DOCUMENT_POSITION_FOLLOWING
    );
    expect(heading.compareDocumentPosition(notes) & Node.DOCUMENT_POSITION_FOLLOWING).toBe(
      Node.DOCUMENT_POSITION_FOLLOWING
    );
  });

  it('is left out when nothing else may go off soon', () => {
    show();

    expect(screen.queryByRole('heading', { name: t('cook.useSoon') })).toBeNull();
  });
});
