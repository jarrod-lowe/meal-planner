import '#lib/test/dialog.js';
import type { BeforeNavigate } from '$app/navigation';
import { fireEvent, render, screen, within } from '@testing-library/svelte';
import { tick } from 'svelte';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Schemas } from '#lib/api/client.js';
import { t } from '#lib/i18n/en.js';
import { ingredient, loadedCatalogue, recipe, stored, uuidV7 } from '#lib/test/catalogue.js';
import { apiError, facts, holidayId, loadedHoliday, meta } from '#lib/test/holiday.js';
import { MealDrafts, mealDraftKey, type MealStash } from '#lib/stores/meal-drafts.js';
import MealEditor from './MealEditor.svelte';

/** The editor's navigation guards, newest last, and where it sends the user. */
const navigation = vi.hoisted(() => ({
  guards: [] as ((navigation: BeforeNavigate) => void)[],
  goto: vi.fn(() => Promise.resolve())
}));
vi.mock('$app/navigation', () => ({
  beforeNavigate: (guard: (navigation: BeforeNavigate) => void) => navigation.guards.push(guard),
  goto: navigation.goto
}));
beforeEach(() => {
  navigation.guards.length = 0;
  navigation.goto.mockClear();
});

const people = ['Ann', 'Bob', 'Cat', 'Dan', 'Eve', 'Fay'].map((name, n) => ({
  id: `0190a0b0-0000-7000-8000-0000000000a${n}`,
  name,
  awayDates: [],
  dietaryNeeds: [],
  note: '',
  version: 1,
  ...meta
}));
const everyone = people.map((person) => person.id);
const mince = ingredient('Mince', 'g', { shopSection: 'meat-fish' });
const onion = ingredient('Onion', 'each', { shopSection: 'produce' });
const bolognese = recipe('Bolognese', {
  servings: 4,
  lines: [
    { ingredientId: mince.id, quantity: 500 },
    { ingredientId: onion.id, quantity: 1 }
  ]
});
const curry = recipe('Curry', { servings: 2 });

const mealId = '0190a0b0-0000-7000-8000-0000000000c1';
const mealtimeId = '0190a0b0-0000-7000-8000-0000000000d1';
const saved = (overrides: Partial<Schemas['Meal']> = {}): Schemas['Meal'] => ({
  id: mealId,
  name: 'Feast',
  slot: 'lunch',
  recipeId: bolognese.id,
  mealtimes: [
    {
      id: mealtimeId,
      at: '2026-12-27T13:00',
      attendeeIds: everyone.slice(0, 2),
      cookIds: [],
      helpYourself: false
    }
  ],
  version: 3,
  ...meta,
  ...overrides
});

interface Options {
  mealId?: string;
  date?: string | null;
  slot?: string | null;
  meals?: Schemas['Meal'][];
  drafts?: MealDrafts;
  recipe?: string | null;
  oncreaterecipe?: (query: string) => void;
  /** Stock for the plan; by default, plenty of everything from the holiday's start. */
  stockChanges?: Schemas['StockChange'][];
  /** The holiday's attendees; by default, `people`. */
  attendees?: Schemas['Attendee'][];
  /** The catalogue's recipes; by default, bolognese and curry. */
  recipes?: Schemas['Recipe'][];
  /** Holiday-local now; by default, the morning of 26 December. */
  now?: string;
}

const stockAdd = (
  item: Schemas['Ingredient'],
  quantity: number,
  n: number
): Schemas['StockChange'] => ({
  id: `0190a0b0-0000-7000-8000-0000000000e${n}`,
  kind: 'add',
  ingredientId: item.id,
  quantity,
  at: '2026-12-26T00:00',
  version: 1,
  ...meta
});
const plenty = [stockAdd(mince, 100000, 1), stockAdd(onion, 1000, 2)];

async function setup(options: Options = {}) {
  const holiday = await loadedHoliday(
    facts({
      attendees: options.attendees ?? people,
      meals: options.meals ?? [],
      stockChanges: options.stockChanges ?? plenty
    })
  );
  const catalogue = await loadedCatalogue({
    recipes: options.recipes ?? [bolognese, curry],
    ingredients: [mince, onion]
  });
  const oncreated = vi.fn();
  const ondeleted = vi.fn();
  const drafts = options.drafts ?? new MealDrafts();
  const mount = (more: Pick<Options, 'recipe' | 'oncreaterecipe'> = options) =>
    render(MealEditor, {
      store: holiday.store,
      catalogue: catalogue.store,
      drafts,
      now: { current: options.now ?? '2026-12-26T09:00' },
      mealId: options.mealId ?? 'new',
      date: options.date ?? null,
      slot: options.slot ?? null,
      recipe: more.recipe ?? null,
      oncreated,
      ondeleted,
      oncreaterecipe: more.oncreaterecipe
    });
  let view = mount();
  const writes = () => holiday.requests.filter((r) => r.method !== 'GET');
  /** Leaves the editor and comes back to it, as a trip to the recipe editor does. */
  const remount = (more: Pick<Options, 'recipe' | 'oncreaterecipe'> = {}) => {
    view.unmount();
    view = mount(more);
  };
  return {
    ...holiday,
    catalogue: catalogue.store,
    drafts,
    oncreated,
    ondeleted,
    writes,
    remount,
    unmount: () => view.unmount(),
    user: userEvent.setup()
  };
}

const field = (label: string) => screen.getByLabelText<HTMLInputElement>(label);
const nameField = () => field(t('meal.name'));
const slotField = () => screen.getByLabelText<HTMLSelectElement>(t('meal.slot'));
const dateField = () => field(t('meal.date'));
const timeField = () => field(t('meal.time'));
const button = (name: string) => screen.getByRole('button', { name });
/** One day's checkbox for an attendee, by its accessible name: exactly their name. */
const attendeeBox = (name: string) =>
  within(screen.getByRole('group', { name: t('meal.eating') })).getByRole<HTMLInputElement>(
    'checkbox',
    { name }
  );
/** A checkbox's label text, leaving out the decorative initials icon. */
const labelText = (box: HTMLInputElement) => {
  const label = box.labels?.[0]?.cloneNode(true);
  if (!(label instanceof HTMLElement)) return undefined;
  for (const hidden of label.querySelectorAll('[aria-hidden="true"]')) hidden.remove();
  return label.textContent.trim();
};
const checked = () =>
  within(screen.getByRole('group', { name: t('meal.eating') }))
    .getAllByRole<HTMLInputElement>('checkbox')
    .filter((box) => box.checked)
    .map(labelText);
const preview = () => screen.getByRole('region', { name: t('meal.preview.heading') });
const setDate = (value: string) => fireEvent.input(dateField(), { target: { value } });
const body = (write: { body?: unknown } | undefined) => write?.body as Schemas['MealInput'];
const series = (dates: string[], attendeeIds = everyone): Schemas['Meal']['mealtimes'] =>
  dates.map((date, n) => ({
    id: `0190a0b0-0000-7000-8000-0000000001${String(n).padStart(2, '0')}`,
    at: `${date}T12:30`,
    attendeeIds,
    cookIds: [],
    helpYourself: false
  }));

async function chooseRecipe(user: ReturnType<typeof userEvent.setup>, query: string) {
  await user.click(screen.getByRole('combobox', { name: t('meal.findRecipe') }));
  await user.keyboard(`${query}{ArrowDown}{Enter}`);
}

describe('MealEditor', () => {
  it('starts from the query’s date and slot, with the slot’s time, everyone and no recipe', async () => {
    await setup({ date: '2027-01-01', slot: 'breakfast' });

    expect(nameField().value).toBe('');
    expect(slotField().value).toBe('breakfast');
    expect(dateField().value).toBe('2027-01-01');
    expect(timeField().value).toBe('08:00');
    expect(checked()).toEqual(['Ann', 'Bob', 'Cat', 'Dan', 'Eve', 'Fay']);
    expect(screen.getByText(t('meal.noRecipe'))).toBeTruthy();
  });

  it('defaults to the holiday’s first day and dinner, ignoring a bad query', async () => {
    await setup({ date: '2027-02-30', slot: 'brunch' });

    expect(dateField().value).toBe('2026-12-26');
    expect(slotField().value).toBe('dinner');
    expect(timeField().value).toBe('18:30');
    expect(nameField().value).toBe('');
  });

  it('labels the name optional, and suggests none as the date and slot change', async () => {
    const { user } = await setup({ date: '2027-01-01', slot: 'dinner' });
    expect(screen.getByLabelText('Name (optional)')).toBe(nameField());

    await user.selectOptions(slotField(), 'lunch');
    expect(nameField().value).toBe('');
    await setDate('2027-01-02');
    expect(nameField().value).toBe('');

    await user.type(nameField(), 'Picnic');
    await user.selectOptions(slotField(), 'snacks');
    await setDate('2027-01-01');
    expect(nameField().value).toBe('Picnic');
  });

  it('follows the slot’s default time until the time is edited', async () => {
    const { user } = await setup({ date: '2027-01-01', slot: 'dinner' });

    await user.selectOptions(slotField(), 'lunch');
    expect(timeField().value).toBe('12:30');

    await fireEvent.input(timeField(), { target: { value: '11:45' } });
    await user.selectOptions(slotField(), 'breakfast');
    expect(timeField().value).toBe('11:45');
  });

  it('ticks no one and everyone', async () => {
    const { user } = await setup();

    await user.click(button(t('meal.noOne')));
    expect(checked()).toEqual([]);
    await user.click(attendeeBox('Cat'));
    expect(checked()).toEqual(['Cat']);
    await user.click(button(t('meal.everyone')));
    expect(checked()).toEqual(['Ann', 'Bob', 'Cat', 'Dan', 'Eve', 'Fay']);
  });

  it('shows each attendee’s initials icon before their name, hidden from screen readers', async () => {
    await setup({
      attendees: people.map((person) =>
        person.name === 'Bob' ? { ...person, initials: 'bz' } : person
      )
    });

    const icons = people.map((person) => {
      const box = attendeeBox(person.name);
      expect(box.labels?.[0]?.textContent).toContain(person.name);
      const icon = box.labels?.[0]?.querySelector('[aria-hidden="true"]');
      expect(icon?.hasAttribute('role')).toBe(false);
      expect(icon?.hasAttribute('title')).toBe(false);
      return [icon?.textContent?.trim(), icon?.className.match(/person-\d/u)?.[0]];
    });
    expect(icons).toEqual([
      ['A', 'person-1'],
      ['BZ', 'person-2'],
      ['C', 'person-3'],
      ['D', 'person-4'],
      ['E', 'person-5'],
      ['F', 'person-6']
    ]);
  });

  it('previews the recipe scaled to the people eating, as they’re ticked', async () => {
    const { user } = await setup();
    expect(within(preview()).getByText(t('meal.preview.noRecipe'))).toBeTruthy();

    await chooseRecipe(user, 'bolog');

    expect(within(preview()).getByText('Serves 6 (recipe for 4, ×1.5)')).toBeTruthy();
    const rows = () =>
      within(preview())
        .getAllByRole('row')
        .slice(1)
        .map((row) =>
          within(row)
            .getAllByRole('cell')
            .map((cell) => cell.textContent?.trim())
        );
    expect(rows()).toEqual([
      ['Mince', '750', 'g'],
      ['Onion', '1.5', 'each']
    ]);

    await user.click(attendeeBox('Fay'));
    await user.click(attendeeBox('Eve'));
    expect(within(preview()).getByText('Serves 4 (recipe for 4, ×1)')).toBeTruthy();
    expect(rows()[0]).toEqual(['Mince', '500', 'g']);

    await user.click(attendeeBox('Dan'));
    expect(within(preview()).getByText('Serves 3 (recipe for 4, ×0.75)')).toBeTruthy();
    expect(rows()[1]).toEqual(['Onion', '0.75', 'each']);

    await user.click(button(t('meal.noOne')));
    expect(within(preview()).getByText(t('meal.preview.noOne'))).toBeTruthy();
  });

  it('saves a new meal as one PUT, then hands over its id', async () => {
    const { user, reply, writes, oncreated } = await setup({ date: '2027-01-01', slot: 'dinner' });
    reply('PUT', stored);
    await chooseRecipe(user, 'bolog');
    await user.click(attendeeBox('Bob'));

    await user.click(button(t('meal.save')));

    expect(writes()).toHaveLength(1);
    const [put] = writes();
    const id = put?.path.split('/').at(-1) ?? '';
    expect(id).toMatch(uuidV7);
    expect(put?.path).toBe(`/holidays/${holidayId}/meals/${id}`);
    const body = put?.body as Schemas['MealInput'];
    expect(body).toEqual({
      name: '',
      slot: 'dinner',
      recipeId: bolognese.id,
      mealtimes: [
        {
          id: body.mealtimes[0]?.id,
          at: '2027-01-01T18:30',
          attendeeIds: everyone.filter((person) => person !== everyone[1]),
          cookIds: [],
          helpYourself: false
        }
      ],
      version: 0
    });
    expect(body.mealtimes[0]?.id).toMatch(uuidV7);
    expect(oncreated).toHaveBeenCalledWith(id);
  });

  it('checks the date and time before saving, but not that there’s a name', async () => {
    const { user, writes } = await setup();

    await setDate('');
    await fireEvent.input(timeField(), { target: { value: '' } });
    await user.click(button(t('meal.save')));

    expect(writes()).toEqual([]);
    expect(nameField().getAttribute('aria-invalid')).toBeNull();
    expect(screen.getByText(t('meal.errors.dateRequired'))).toBeTruthy();
    expect(screen.getByText(t('meal.errors.timeRequired'))).toBeTruthy();
    expect(document.activeElement).toBe(dateField());
  });

  it('refuses a name of more than 100 characters', async () => {
    const { user, writes } = await setup();

    await fireEvent.input(nameField(), { target: { value: 'x'.repeat(101) } });
    await user.click(button(t('meal.save')));

    expect(writes()).toEqual([]);
    expect(screen.getByText(t('meal.errors.nameTooLong'))).toBeTruthy();
    expect(document.activeElement).toBe(nameField());
  });

  it('saves a name of only spaces as no name', async () => {
    const { user, reply, writes } = await setup({ date: '2027-01-01', slot: 'dinner' });
    reply('PUT', stored);

    await user.type(nameField(), '   ');
    await user.click(button(t('meal.save')));

    expect(body(writes()[0]).name).toBe('');
  });

  it('heads a nameless meal with its recipe, slot and day', async () => {
    const nameless = saved({
      name: '',
      slot: 'breakfast',
      recipeId: curry.id,
      mealtimes: [
        {
          id: mealtimeId,
          at: '2027-01-02T08:00',
          attendeeIds: [],
          cookIds: [],
          helpYourself: false
        }
      ]
    });
    const { user } = await setup({ mealId, meals: [nameless] });
    const label = 'Curry · Breakfast, Sat 2 Jan';

    expect(screen.getByRole('heading', { level: 1, name: label })).toBeTruthy();
    expect(document.title).toBe(t('meal.title', { name: label, holiday: 'Summer' }));
    expect(nameField().value).toBe('');

    await user.click(button(t('meal.delete')));
    expect(
      screen.getByRole('dialog', { name: t('meal.deleteHeading', { name: 'Curry' }) })
    ).toBeTruthy();
  });

  it('heads a nameless series with its range', async () => {
    const mealtimes = series(['2027-01-02', '2027-01-03', '2027-01-04', '2027-01-05']);
    await setup({ mealId, meals: [saved({ name: '', recipeId: null, mealtimes })] });

    expect(screen.getByRole('heading', { level: 1, name: 'Lunch, 2–5 Jan' })).toBeTruthy();
  });

  it('keeps a named meal’s heading as its name', async () => {
    await setup({ mealId, meals: [saved()] });

    expect(screen.getByRole('heading', { level: 1, name: 'Feast' })).toBeTruthy();
  });

  it('names a nameless meal by its recipe in a failed save’s toast', async () => {
    const { user, reply, toasts } = await setup({ date: '2027-01-01', slot: 'dinner' });
    reply('PUT', apiError(400, 'invalid', 'Nope'));
    await chooseRecipe(user, 'bolog');

    await user.click(button(t('meal.save')));

    await vi.waitFor(() => expect(toasts.items[0]?.message).toMatch(/^Couldn’t save Bolognese\b/u));
  });

  it('loads a draft stashed before names were optional, with its name-edited flag', async () => {
    const drafts = new MealDrafts();
    const key = mealDraftKey(holidayId, 'new', '2027-01-01', 'dinner');
    drafts.put(key, {
      id: mealId,
      draft: {
        name: '1 Jan Dinner',
        slot: 'dinner',
        recipeId: null,
        several: false,
        date: '2027-01-01',
        to: '2027-01-01',
        time: '18:30',
        mealtimes: [
          {
            id: mealtimeId,
            at: '2027-01-01T18:30',
            attendeeIds: everyone,
            cookIds: [],
            helpYourself: false
          }
        ],
        removedDays: []
      },
      nameEdited: false,
      timeEdited: false,
      base: { version: undefined, fields: '{}' }
    } as MealStash);
    const { user } = await setup({ date: '2027-01-01', slot: 'dinner', drafts });

    expect(nameField().value).toBe('1 Jan Dinner');
    // It no longer follows the slot.
    await user.selectOptions(slotField(), 'lunch');
    expect(nameField().value).toBe('1 Jan Dinner');
  });

  it('edits a saved meal, keeping its mealtime’s id, and saves at its version', async () => {
    const { user, reply, writes } = await setup({ mealId, meals: [saved()] });
    reply('PUT', stored);

    expect(nameField().value).toBe('Feast');
    expect(slotField().value).toBe('lunch');
    expect(dateField().value).toBe('2026-12-27');
    expect(timeField().value).toBe('13:00');
    expect(checked()).toEqual(['Ann', 'Bob']);
    expect(screen.getByText('Bolognese')).toBeTruthy();

    // A name of its own stays put when the slot changes.
    await user.selectOptions(slotField(), 'dinner');
    expect(nameField().value).toBe('Feast');
    // So does a time of its own.
    expect(timeField().value).toBe('13:00');
    await user.click(button(t('meal.save')));

    expect(writes()[0]?.body).toEqual({
      name: 'Feast',
      slot: 'dinner',
      recipeId: bolognese.id,
      mealtimes: [
        {
          id: mealtimeId,
          at: '2026-12-27T13:00',
          attendeeIds: everyone.slice(0, 2),
          cookIds: [],
          helpYourself: false
        }
      ],
      version: 3
    });
    expect(await screen.findByText(t('meal.saved'))).toBeTruthy();
  });

  it('changes and removes the recipe', async () => {
    const { user, reply, writes } = await setup({ mealId, meals: [saved()] });
    reply('PUT', stored, stored);

    await user.click(button(t('meal.changeLabel')));
    await chooseRecipe(user, 'curry');
    expect(screen.getByText('Curry')).toBeTruthy();
    expect(document.activeElement).toBe(button(t('meal.changeLabel')));

    await user.click(button(t('meal.removeLabel')));
    expect(screen.getByText(t('meal.noRecipe'))).toBeTruthy();
    await user.click(button(t('meal.save')));

    expect((writes()[0]?.body as Schemas['MealInput']).recipeId).toBeNull();
  });

  it('deletes the meal after a confirm, then goes back', async () => {
    const { user, reply, writes, ondeleted, store } = await setup({ mealId, meals: [saved()] });
    reply('DELETE', new Response(null, { status: 204 }));

    await user.click(button(t('meal.delete')));
    const dialog = screen.getByRole('dialog', { name: t('meal.deleteHeading', { name: 'Feast' }) });
    await user.click(within(dialog).getByRole('button', { name: t('meal.deleteConfirm') }));

    expect(ondeleted).toHaveBeenCalledOnce();
    expect(store.facts?.meals).toEqual([]);
    await vi.waitFor(() => expect(writes()).toHaveLength(1));
    expect(writes()[0]).toMatchObject({
      method: 'DELETE',
      path: `/holidays/${holidayId}/meals/${mealId}`
    });
  });

  it('keeps a stale draft from overwriting someone else’s change, and loads the latest', async () => {
    const { user, reply, writes, store } = await setup({ mealId, meals: [saved()] });
    await user.clear(nameField());
    await user.type(nameField(), 'Mine');

    // Someone else's change arrives on a refresh.
    reply(
      `GET /holidays/${holidayId}`,
      new Response(
        JSON.stringify(
          facts({ attendees: people, meals: [saved({ name: 'Theirs', version: 4 })] })
        ),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      )
    );
    await store.refresh();

    expect(await screen.findByText(t('meal.changedElsewhere'))).toBeTruthy();
    expect(nameField().value).toBe('Mine');
    reply('PUT', apiError(409, 'version-conflict', 'x', saved({ name: 'Theirs', version: 4 })));
    await user.click(button(t('meal.save')));
    expect(writes()[0]?.body).toMatchObject({ name: 'Mine', version: 3 });

    await user.click(await screen.findByRole('button', { name: t('meal.loadLatest') }));
    expect(nameField().value).toBe('Theirs');
    expect(screen.queryByText(t('meal.changedElsewhere'))).toBeNull();
  });

  it('takes someone else’s change at once when the draft is untouched', async () => {
    const { reply, store } = await setup({ mealId, meals: [saved()] });

    reply(
      `GET /holidays/${holidayId}`,
      new Response(
        JSON.stringify(
          facts({ attendees: people, meals: [saved({ name: 'Theirs', version: 4 })] })
        ),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      )
    );
    await store.refresh();

    await vi.waitFor(() => expect(nameField().value).toBe('Theirs'));
    expect(screen.queryByText(t('meal.changedElsewhere'))).toBeNull();
  });

  it('locks Save and Delete while its write is in flight', async () => {
    const { user, reply, writes } = await setup({ mealId, meals: [saved()] });
    let answer: (response: Response) => void = () => undefined;
    reply('PUT', new Promise<Response>((resolve) => (answer = resolve)));

    await user.click(button(t('meal.save')));
    const saving = button(t('meal.saving'));
    expect(saving.getAttribute('aria-disabled')).toBe('true');
    expect(button(t('meal.delete')).getAttribute('aria-disabled')).toBe('true');
    await user.click(saving);
    await user.click(button(t('meal.delete')));
    expect(
      screen.queryByRole('dialog', { name: t('meal.deleteHeading', { name: 'Feast' }) })
    ).toBeNull();
    expect(writes()).toHaveLength(1);

    answer(
      new Response(JSON.stringify(saved({ recipeId: null, version: 4 })), {
        status: 200,
        headers: { 'Content-Type': 'application/json' }
      })
    );
    expect(await screen.findByText(t('meal.saved'))).toBeTruthy();
  });

  it('locks a new meal’s fields while it’s first saved, so no edit is lost', async () => {
    const { user, reply, oncreated } = await setup({ date: '2027-01-01', slot: 'dinner' });
    let answer: (response: Response) => void = () => undefined;
    const pending = new Promise<Response>((resolve) => (answer = resolve));
    reply('PUT', pending);

    await user.click(button(t('meal.save')));

    expect(button(t('meal.saving')).getAttribute('aria-busy')).toBe('true');
    const controls = [
      nameField(),
      slotField(),
      dateField(),
      timeField(),
      screen.getByRole('combobox', { name: t('meal.findRecipe') }),
      button(t('meal.everyone')),
      button(t('meal.noOne')),
      ...within(screen.getByRole('group', { name: t('meal.eating') })).getAllByRole('checkbox')
    ];
    expect(controls.filter((control) => !control.matches(':disabled'))).toEqual([]);
    // Typing into a locked field changes nothing.
    await user.type(nameField(), 'Late');
    expect(nameField().value).toBe('');
    expect(oncreated).not.toHaveBeenCalled();

    answer(
      new Response(JSON.stringify(saved({ name: '1 Jan Dinner', version: 1 })), {
        status: 200,
        headers: { 'Content-Type': 'application/json' }
      })
    );
    await vi.waitFor(() => expect(oncreated).toHaveBeenCalledOnce());
  });

  it('doesn’t report a new meal created after the editor has gone', async () => {
    const { user, reply, oncreated, unmount, store } = await setup({
      date: '2027-01-01',
      slot: 'dinner'
    });
    let answer: (response: Response) => void = () => undefined;
    reply('PUT', new Promise<Response>((resolve) => (answer = resolve)));

    await user.click(button(t('meal.save')));
    // The user leaves (Back to plan) before the save comes back.
    unmount();
    answer(
      new Response(JSON.stringify(saved({ name: '1 Jan Dinner', version: 1 })), {
        status: 200,
        headers: { 'Content-Type': 'application/json' }
      })
    );

    await vi.waitFor(() => expect(store.facts?.meals.map((meal) => meal.version)).toContain(1));
    await new Promise((settle) => setTimeout(settle, 0));
    await tick();
    expect(oncreated).not.toHaveBeenCalled();
  });

  it('keeps an edit made while a saved meal’s update is in flight', async () => {
    const { user, reply, writes } = await setup({ mealId, meals: [saved()] });
    let answer: (response: Response) => void = () => undefined;
    reply('PUT', new Promise<Response>((resolve) => (answer = resolve)));

    await user.click(button(t('meal.save')));
    expect(nameField().matches(':disabled')).toBe(false);
    await user.clear(nameField());
    await user.type(nameField(), 'Later');

    answer(
      new Response(JSON.stringify(saved({ recipeId: null, version: 4 })), {
        status: 200,
        headers: { 'Content-Type': 'application/json' }
      })
    );
    await vi.waitFor(() => expect(button(t('meal.save'))).toBeTruthy());
    expect(writes()).toHaveLength(1);
    expect(nameField().value).toBe('Later');
    expect(screen.queryByText(t('meal.changedElsewhere'))).toBeNull();
  });

  it('says when the meal doesn’t exist', async () => {
    await setup({ mealId });

    expect(screen.getByRole('heading', { name: t('meal.notFound.heading') })).toBeTruthy();
    expect(screen.getByText(t('meal.notFound.message'))).toBeTruthy();
  });
});

describe('MealEditor, creating a recipe on the way', () => {
  const createOption = (query: string) =>
    screen.getByRole('option', { name: t('recipePicker.create', { query }) });

  async function createRecipe(user: ReturnType<typeof userEvent.setup>, query: string) {
    await user.click(screen.getByRole('combobox', { name: t('meal.findRecipe') }));
    await user.keyboard(query);
    await user.click(createOption(query));
  }

  it('offers no recipe-making detour while a saved meal’s update is in flight', async () => {
    const oncreaterecipe = vi.fn();
    const meals = [saved({ recipeId: null })];
    const { user, reply, drafts } = await setup({ mealId, meals, oncreaterecipe });
    const put = vi.spyOn(drafts, 'put');
    let answer: (response: Response) => void = () => undefined;
    reply('PUT', new Promise<Response>((resolve) => (answer = resolve)));

    await user.click(button(t('meal.save')));
    await user.click(screen.getByRole('combobox', { name: t('meal.findRecipe') }));
    await user.keyboard('Lasagne');

    // A stash made now would be cleared when the save lands, losing these edits.
    const option = { name: t('recipePicker.create', { query: 'Lasagne' }) };
    expect(screen.queryByRole('option', option)).toBeNull();
    expect(put).not.toHaveBeenCalled();
    expect(oncreaterecipe).not.toHaveBeenCalled();

    answer(
      new Response(JSON.stringify(saved({ recipeId: null, version: 4 })), {
        status: 200,
        headers: { 'Content-Type': 'application/json' }
      })
    );
    await vi.waitFor(() =>
      expect(button(t('meal.save')).getAttribute('aria-disabled')).not.toBe('true')
    );
    await vi.waitFor(() => expect(screen.getByRole('option', option)).toBeTruthy());
  });

  it('keeps a new meal’s draft while a recipe is made, then uses the new recipe', async () => {
    const oncreaterecipe = vi.fn();
    const env = await setup({ date: '2027-01-01', slot: 'dinner', oncreaterecipe });
    const { user, drafts, reply, writes, oncreated } = env;
    const put = vi.spyOn(drafts, 'put');
    await user.clear(nameField());
    await user.type(nameField(), 'Party');
    await fireEvent.input(timeField(), { target: { value: '19:15' } });
    await user.click(attendeeBox('Bob'));

    await createRecipe(user, 'Lasagne');

    expect(oncreaterecipe).toHaveBeenCalledWith('Lasagne');
    expect(put).toHaveBeenCalledOnce();
    const [key, stash] = put.mock.calls[0] ?? [];
    expect(key).toBe(mealDraftKey(holidayId, 'new', '2027-01-01', 'dinner'));

    // Back from the recipe editor, with the recipe it made.
    env.remount({ recipe: curry.id });

    expect(nameField().value).toBe('Party');
    expect(timeField().value).toBe('19:15');
    expect(checked()).toEqual(['Ann', 'Cat', 'Dan', 'Eve', 'Fay']);
    expect(screen.getByText('Curry')).toBeTruthy();
    // The name and time are still the user's own.
    await user.selectOptions(slotField(), 'lunch');
    expect(nameField().value).toBe('Party');
    expect(timeField().value).toBe('19:15');

    reply('PUT', stored);
    await user.click(button(t('meal.save')));
    expect(writes()).toHaveLength(1);
    expect(writes()[0]?.path).toBe(`/holidays/${holidayId}/meals/${stash?.id}`);
    expect(writes()[0]?.body).toEqual({
      name: 'Party',
      slot: 'lunch',
      recipeId: curry.id,
      mealtimes: [
        {
          id: stash?.draft.mealtimes[0]?.id,
          at: '2027-01-01T19:15',
          attendeeIds: everyone.filter((person) => person !== everyone[1]),
          cookIds: [],
          helpYourself: false
        }
      ],
      version: 0
    });
    expect(oncreated).toHaveBeenCalledWith(stash?.id);
    expect(drafts.take(key ?? '')).toBeUndefined();
  });

  it('keeps a saved meal’s draft and base version through the trip', async () => {
    const env = await setup({ mealId, meals: [saved()], oncreaterecipe: vi.fn() });
    const { user, reply, writes } = env;
    await user.clear(nameField());
    await user.type(nameField(), 'Mine');
    await user.click(button(t('meal.changeLabel')));

    await createRecipe(user, 'Pie');
    env.remount({ recipe: curry.id });

    expect(nameField().value).toBe('Mine');
    expect(screen.getByText('Curry')).toBeTruthy();
    reply('PUT', stored);
    await user.click(button(t('meal.save')));
    expect(writes()[0]?.body).toEqual({
      name: 'Mine',
      slot: 'lunch',
      recipeId: curry.id,
      mealtimes: [
        {
          id: mealtimeId,
          at: '2026-12-27T13:00',
          attendeeIds: everyone.slice(0, 2),
          cookIds: [],
          helpYourself: false
        }
      ],
      version: 3
    });
  });

  it('comes back with the draft intact when no recipe was made', async () => {
    const env = await setup({ date: '2027-01-01', slot: 'dinner', oncreaterecipe: vi.fn() });
    const { user } = env;
    await user.click(attendeeBox('Ann'));
    await createRecipe(user, 'Stew');

    env.remount();

    expect(checked()).toEqual(['Bob', 'Cat', 'Dan', 'Eve', 'Fay']);
    expect(screen.getByText(t('meal.noRecipe'))).toBeTruthy();
  });

  it('starts afresh after coming back once', async () => {
    const env = await setup({ date: '2027-01-01', slot: 'dinner', oncreaterecipe: vi.fn() });
    const { user } = env;
    await user.click(attendeeBox('Ann'));
    await createRecipe(user, 'Stew');
    env.remount();

    env.remount();

    expect(checked()).toEqual(['Ann', 'Bob', 'Cat', 'Dan', 'Eve', 'Fay']);
  });

  it('uses a returned recipe on a meal with no stashed draft', async () => {
    await setup({ mealId, meals: [saved()], recipe: curry.id });

    expect(screen.getByText('Curry')).toBeTruthy();
  });

  it('ignores a returned recipe that isn’t in the catalogue', async () => {
    await setup({ mealId, meals: [saved()], recipe: '0190a0b0-0000-7000-8000-0000000000ff' });

    expect(screen.getByText('Bolognese')).toBeTruthy();
  });

  it('offers no Create new recipe without somewhere to make one', async () => {
    const { user } = await setup();
    await user.click(screen.getByRole('combobox', { name: t('meal.findRecipe') }));
    await user.keyboard('Stew');

    expect(
      screen.queryByRole('option', { name: t('recipePicker.create', { query: 'Stew' }) })
    ).toBeNull();
  });
});

const oneDay = () => screen.getByRole<HTMLInputElement>('radio', { name: t('meal.oneDay') });
const severalDays = () =>
  screen.getByRole<HTMLInputElement>('radio', { name: t('meal.severalDays') });
const fromField = () => field(t('meal.from'));
const toField = () => field(t('meal.to'));
const setFrom = (value: string) => fireEvent.input(fromField(), { target: { value } });
const setTo = (value: string) => fireEvent.input(toField(), { target: { value } });
const cell = (name: string, day: string) =>
  screen.getByRole<HTMLInputElement>('checkbox', { name: t('meal.grid.cell', { name, day }) });
/** Who's ticked on each day of the grid, by name. */
const grid = () =>
  within(screen.getByRole('table', { name: t('meal.grid.caption') }))
    .getAllByRole('row')
    .slice(1)
    .map((row) =>
      within(row)
        .getAllByRole<HTMLInputElement>('checkbox')
        .filter((box) => box.checked)
        .map((box) => box.getAttribute('aria-label')?.split(',')[0])
    );

describe('MealEditor, several days', () => {
  it('switches one day → several → one, keeping the mealtime’s id', async () => {
    const { user, reply, writes } = await setup({ mealId, meals: [saved()] });
    reply('PUT', stored, stored);
    expect(oneDay().checked).toBe(true);

    await user.click(severalDays());
    expect(fromField().value).toBe('2026-12-27');
    expect(toField().value).toBe('2026-12-27');
    expect(grid()).toEqual([['Ann', 'Bob']]);
    await user.click(button(t('meal.save')));
    expect(body(writes()[0]).mealtimes).toEqual([
      {
        id: mealtimeId,
        at: '2026-12-27T13:00',
        attendeeIds: everyone.slice(0, 2),
        cookIds: [],
        helpYourself: false
      }
    ]);

    // Nothing to remove, so no confirm.
    await user.click(oneDay());
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(dateField().value).toBe('2026-12-27');
    await user.click(button(t('meal.save')));
    expect(body(writes()[1]).mealtimes).toEqual([
      {
        id: mealtimeId,
        at: '2026-12-27T13:00',
        attendeeIds: everyone.slice(0, 2),
        cookIds: [],
        helpYourself: false
      }
    ]);
  });

  it('confirms before going back to one day would remove days, and cancel keeps them', async () => {
    const { user, reply, writes } = await setup({ date: '2027-01-01', slot: 'lunch' });
    await user.click(severalDays());
    await setTo('2027-01-05');
    await user.click(cell('Bob', 'Fri 1 Jan'));

    await user.click(oneDay());
    const dialog = screen.getByRole('dialog', { name: t('meal.toOneDay.heading') });
    expect(
      within(dialog).getByText('The other 4 days will be removed when you save.')
    ).toBeTruthy();
    await user.click(within(dialog).getByRole('button', { name: t('confirm.cancel') }));
    expect(severalDays().checked).toBe(true);
    expect(oneDay().checked).toBe(false);
    expect(grid()).toHaveLength(5);

    await user.click(oneDay());
    await user.click(
      within(screen.getByRole('dialog', { name: t('meal.toOneDay.heading') })).getByRole('button', {
        name: t('meal.toOneDay.confirm')
      })
    );
    expect(oneDay().checked).toBe(true);
    expect(dateField().value).toBe('2027-01-01');
    expect(nameField().value).toBe('');
    expect(checked()).toEqual(['Ann', 'Cat', 'Dan', 'Eve', 'Fay']);
    reply('PUT', stored);
    await user.click(button(t('meal.save')));
    expect(body(writes()[0]).mealtimes).toHaveLength(1);
  });

  it('says “the other day” when one other day would be removed', async () => {
    const { user } = await setup({ date: '2027-01-01', slot: 'lunch' });
    await user.click(severalDays());
    await setTo('2027-01-02');

    await user.click(oneDay());

    expect(screen.getByText(t('meal.toOneDay.otherDay'))).toBeTruthy();
  });

  it('saves a 5-day meal as 5 mealtimes, with no name', async () => {
    const { user, reply, writes } = await setup({ date: '2027-01-01', slot: 'lunch' });
    reply('PUT', stored);
    await user.click(severalDays());
    await setTo('2027-01-05');
    expect(nameField().value).toBe('');
    await chooseRecipe(user, 'bolog');

    await user.click(button(t('meal.save')));

    const sent = body(writes()[0]);
    expect(sent.name).toBe('');
    expect(sent.recipeId).toBe(bolognese.id);
    expect(sent.mealtimes.map((m) => m.at)).toEqual([
      '2027-01-01T12:30',
      '2027-01-02T12:30',
      '2027-01-03T12:30',
      '2027-01-04T12:30',
      '2027-01-05T12:30'
    ]);
    expect(sent.mealtimes.every((m) => uuidV7.test(m.id))).toBe(true);
    expect(new Set(sent.mealtimes.map((m) => m.id)).size).toBe(5);
    expect(sent.mealtimes.every((m) => m.attendeeIds.length === 6)).toBe(true);
  });

  it('suggests no name as the range changes', async () => {
    const { user } = await setup({ date: '2027-01-01', slot: 'lunch' });
    await user.click(severalDays());
    expect(nameField().value).toBe('');
    await setTo('2027-02-03');
    expect(nameField().value).toBe('');
    await setFrom('2027-01-30');
    expect(nameField().value).toBe('');

    await user.type(nameField(), 'Picnics');
    await setTo('2027-02-05');
    await user.selectOptions(slotField(), 'dinner');
    expect(nameField().value).toBe('Picnics');
  });

  it('opens a stored meal with several mealtimes in Several days, and saves them all', async () => {
    const mealtimes = series(['2026-12-27', '2026-12-28', '2026-12-29']);
    const { user, reply, writes } = await setup({ mealId, meals: [saved({ mealtimes })] });
    reply('PUT', stored);

    expect(severalDays().checked).toBe(true);
    expect(fromField().value).toBe('2026-12-27');
    expect(toField().value).toBe('2026-12-29');
    expect(timeField().value).toBe('12:30');
    expect(grid()).toHaveLength(3);

    await user.click(button(t('meal.save')));
    expect(body(writes()[0]).mealtimes).toEqual(mealtimes);
  });

  it('applies a time change to every day', async () => {
    const mealtimes = series(['2026-12-27', '2026-12-28']);
    const { user, reply, writes } = await setup({ mealId, meals: [saved({ mealtimes })] });
    reply('PUT', stored);

    await fireEvent.input(timeField(), { target: { value: '13:15' } });
    await user.click(button(t('meal.save')));

    expect(body(writes()[0]).mealtimes.map((m) => [m.id, m.at])).toEqual([
      [mealtimes[0]?.id, '2026-12-27T13:15'],
      [mealtimes[1]?.id, '2026-12-28T13:15']
    ]);
  });

  it('checks the range before saving, and focuses the first bad field', async () => {
    const { user, writes } = await setup({ date: '2027-01-05', slot: 'lunch' });
    await user.click(severalDays());
    await setTo('2027-01-01');

    await user.click(button(t('meal.save')));

    expect(writes()).toEqual([]);
    expect(screen.getByText(t('meal.errors.toBeforeFrom'))).toBeTruthy();
    expect(document.activeElement).toBe(toField());

    await setTo('2027-04-15');
    expect(screen.getByText(t('meal.errors.tooManyDays'))).toBeTruthy();
  });

  it('ticks everyone and no one on every day', async () => {
    const { user } = await setup({ date: '2027-01-01', slot: 'lunch' });
    await user.click(severalDays());
    await setTo('2027-01-02');

    await user.click(button(t('meal.noOne')));
    expect(grid()).toEqual([[], []]);
    await user.click(button(t('meal.everyone')));
    expect(grid()).toEqual([
      ['Ann', 'Bob', 'Cat', 'Dan', 'Eve', 'Fay'],
      ['Ann', 'Bob', 'Cat', 'Dan', 'Eve', 'Fay']
    ]);
  });

  it('keeps a series through the trip to make a recipe', async () => {
    const env = await setup({ date: '2027-01-01', slot: 'lunch', oncreaterecipe: vi.fn() });
    const { user } = env;
    await user.click(severalDays());
    await setTo('2027-01-03');
    await user.click(cell('Cat', 'Sat 2 Jan'));
    await user.click(screen.getByRole('combobox', { name: t('meal.findRecipe') }));
    await user.keyboard('Soup');
    await user.click(
      screen.getByRole('option', { name: t('recipePicker.create', { query: 'Soup' }) })
    );

    env.remount({ recipe: curry.id });

    expect(severalDays().checked).toBe(true);
    expect(toField().value).toBe('2027-01-03');
    expect(nameField().value).toBe('');
    expect(grid()[1]).toEqual(['Ann', 'Bob', 'Dan', 'Eve', 'Fay']);
    // The name stays empty as the range changes.
    await setTo('2027-01-04');
    expect(nameField().value).toBe('');
  });
});

describe('MealEditor, unfinished dates', () => {
  it('goes to Several days with the date cleared, keeping the last valid day until the range is done', async () => {
    const { user, reply, writes } = await setup({ date: '2027-01-01', slot: 'lunch' });
    reply('PUT', stored);
    await chooseRecipe(user, 'Bolog');
    await user.click(attendeeBox('Cat'));
    await setDate('');

    await user.click(severalDays());

    expect(severalDays().checked).toBe(true);
    // The last valid day, with who's eating, in the grid and the preview.
    expect(grid()).toEqual([['Ann', 'Bob', 'Dan', 'Eve', 'Fay']]);
    expect(cell('Cat', 'Fri 1 Jan').checked).toBe(false);
    expect(within(preview()).getByText('Fri 1 Jan')).toBeTruthy();
    expect(nameField().value).toBe('');

    await setFrom('2027-01-02');
    await setTo('2027-01-03');
    expect(grid()).toEqual([
      ['Ann', 'Bob', 'Dan', 'Eve', 'Fay'],
      ['Ann', 'Bob', 'Dan', 'Eve', 'Fay']
    ]);
    expect(cell('Cat', 'Sat 2 Jan').checked).toBe(false);
    expect(cell('Cat', 'Sun 3 Jan').checked).toBe(false);
    expect(nameField().value).toBe('');

    // Clearing a date again keeps the days, and the save is refused until it's back.
    await setFrom('');
    expect(grid()).toHaveLength(2);
    await setTo('');
    expect(grid()).toHaveLength(2);
    await user.click(button(t('meal.save')));
    expect(writes()).toEqual([]);

    await setFrom('2027-01-02');
    await setTo('2027-01-03');
    await user.click(button(t('meal.save')));
    expect(body(writes()[0]).mealtimes.map((m) => m.at)).toEqual([
      '2027-01-02T12:30',
      '2027-01-03T12:30'
    ]);
  });
});

describe('MealEditor, changing the range', () => {
  async function fiveDays() {
    const env = await setup({ date: '2027-01-01', slot: 'lunch' });
    await env.user.click(severalDays());
    await setTo('2027-01-05');
    return env;
  }

  it('keeps who’s away when the range grows, and new days copy the nearest day', async () => {
    const { user, reply, writes } = await fiveDays();
    reply('PUT', stored, stored);
    await user.click(cell('Bob', 'Sun 3 Jan'));
    await user.click(cell('Cat', 'Tue 5 Jan'));
    await user.click(button(t('meal.save')));
    const before = body(writes()[0]).mealtimes.map((m) => m.id);

    await setTo('2027-01-07');

    expect(grid()).toHaveLength(7);
    expect(cell('Bob', 'Sun 3 Jan').checked).toBe(false);
    expect(cell('Cat', 'Wed 6 Jan').checked).toBe(false);
    expect(cell('Cat', 'Thu 7 Jan').checked).toBe(false);
    expect(cell('Bob', 'Thu 7 Jan').checked).toBe(true);
    await user.click(button(t('meal.save')));
    const after = body(writes()[1]).mealtimes.map((m) => m.id);
    expect(after.slice(0, 5)).toEqual(before);
    expect(after).toHaveLength(7);
  });

  it('drops days when the range shrinks, keeping the rest’s ids', async () => {
    const { user, reply, writes } = await fiveDays();
    reply('PUT', stored, stored);
    await user.click(button(t('meal.save')));
    const before = body(writes()[0]).mealtimes.map((m) => m.id);

    await setFrom('2027-01-02');
    await setTo('2027-01-03');

    expect(grid()).toHaveLength(2);
    await user.click(button(t('meal.save')));
    expect(body(writes()[1]).mealtimes.map((m) => m.id)).toEqual(before.slice(1, 3));
  });

  it('keeps every day while a date is mid-edit', async () => {
    const { user } = await fiveDays();
    await user.click(cell('Bob', 'Sun 3 Jan'));

    await setTo('');
    expect(grid()).toHaveLength(5);
    // A to date passing through a shorter range on its way loses nothing.
    await setTo('2027-01-01');
    expect(grid()).toHaveLength(1);
    await setTo('2027-01-05');
    expect(grid()).toHaveLength(5);
    expect(cell('Bob', 'Sun 3 Jan').checked).toBe(false);
  });

  /** A stored series of three days, with Ann away on the third. */
  const annAwayOnDayThree = () =>
    series(['2026-12-27', '2026-12-28', '2026-12-29']).map((mealtime, n) =>
      n === 2 ? { ...mealtime, attendeeIds: everyone.slice(1) } : mealtime
    );

  it('adds a day back after a save as a new day, copying the nearest day', async () => {
    const mealtimes = annAwayOnDayThree();
    const { user, reply, writes } = await setup({ mealId, meals: [saved({ mealtimes })] });
    reply('PUT', stored, stored);

    await setTo('2026-12-28');
    await user.click(button(t('meal.save')));
    expect(await screen.findByText(t('meal.saved'))).toBeTruthy();

    await setTo('2026-12-29');
    expect(cell('Ann', 'Tue 29 Dec').checked).toBe(true);
    await user.click(button(t('meal.save')));
    const days = body(writes()[1]).mealtimes;
    expect(days).toHaveLength(3);
    expect(days[2]?.id).not.toBe(mealtimes[2]?.id);
    expect(days[2]?.attendeeIds).toEqual(everyone);
  });

  it('still brings a removed day back as it was after a failed save', async () => {
    const mealtimes = annAwayOnDayThree();
    const { user, reply, writes } = await setup({ mealId, meals: [saved({ mealtimes })] });
    reply('PUT', apiError(400, 'invalid'));

    await setTo('2026-12-28');
    await user.click(button(t('meal.save')));
    expect(writes()).toHaveLength(1);
    await vi.waitFor(() =>
      expect(button(t('meal.save')).getAttribute('aria-disabled')).toBe('false')
    );
    expect(screen.queryByText(t('meal.saved'))).toBeNull();

    await setTo('2026-12-29');
    expect(cell('Ann', 'Tue 29 Dec').checked).toBe(false);
  });
});

describe('MealEditor, several days’ preview', () => {
  it('shows a row per day with its servings and scale, the scaled lines, and totals', async () => {
    const mealtimes = [
      ...series(['2027-01-01']),
      ...series(['2027-01-02'], everyone.slice(0, 3)).map((m) => ({ ...m, id: `${m.id}x` })),
      ...series(['2027-01-03'], []).map((m) => ({ ...m, id: `${m.id}y` }))
    ];
    await setup({ mealId, meals: [saved({ mealtimes })] });

    const table = within(preview()).getByRole('table', { name: t('meal.preview.days') });
    const text = (row: HTMLElement) =>
      [...row.querySelectorAll('th, td')].map((c) => c.textContent?.trim());
    const rows = within(table).getAllByRole('row').map(text);
    expect(rows).toEqual([
      [
        t('meal.preview.day'),
        t('meal.preview.servings'),
        t('meal.preview.scale'),
        'Mince (g)',
        'Onion (each)'
      ],
      ['Fri 1 Jan', '6', '×1.5', '750', '1.5'],
      ['Sat 2 Jan', '3', '×0.75', '375', '0.75'],
      ['Sun 3 Jan', '0', '×0', '0', '0'],
      [t('meal.preview.total'), '9', '', '1125', '2.25']
    ]);
  });

  it('updates as people are taken off a day', async () => {
    const mealtimes = series(['2027-01-01', '2027-01-02']);
    const { user } = await setup({ mealId, meals: [saved({ mealtimes })] });

    await user.click(button(t('meal.grid.everyoneLabel', { day: 'Sat 2 Jan' })));

    const table = within(preview()).getByRole('table', { name: t('meal.preview.days') });
    const last = within(table).getAllByRole('row').at(-1) as HTMLElement;
    expect(
      within(last)
        .getAllByRole('cell')
        .map((c) => c.textContent?.trim())
    ).toEqual(['6', '', '750', '1.5']);
  });

  it('says so when no one is eating on any day', async () => {
    const mealtimes = series(['2027-01-01', '2027-01-02'], []);
    await setup({ mealId, meals: [saved({ mealtimes })] });

    expect(within(preview()).getByText(t('meal.preview.noOne'))).toBeTruthy();
  });
});

describe('MealEditor, shortfalls and links in the preview', () => {
  const dot = (element: Element) => element.querySelector('.dot');
  const hidden = (element: Element) =>
    [...element.querySelectorAll('.visually-hidden')].map((span) => span.textContent?.trim());
  const stockPath = (item: Schemas['Ingredient']) => `/holidays/${holidayId}/stock/${item.id}`;
  const lineRow = (name: string) =>
    within(preview())
      .getByRole('link', { name: new RegExp(`^${name}`) })
      .closest('tr') as Element;
  const shortText = (missing: string, unit: string) =>
    `, ${t('meal.preview.short', { missing, unit })}`;

  it('marks a short line with a dot and says how much is short, and links each ingredient', async () => {
    // Ann and Bob: half the recipe, 250 g of mince, with 100 g in stock.
    await setup({
      mealId,
      meals: [saved()],
      stockChanges: [stockAdd(mince, 100, 1), stockAdd(onion, 10, 2)]
    });

    const short = within(preview()).getByRole('link', {
      name: `Mince${shortText('150', 'g')}`
    });
    expect(short.getAttribute('href')).toBe(stockPath(mince));
    const shortDot = dot(lineRow('Mince'));
    expect(shortDot?.textContent).toBe('!');
    expect(shortDot?.getAttribute('aria-hidden')).toBe('true');

    const enough = within(preview()).getByRole('link', { name: 'Onion' });
    expect(enough.getAttribute('href')).toBe(stockPath(onion));
    expect(dot(lineRow('Onion'))).toBeNull();
    expect(hidden(lineRow('Onion'))).toEqual([]);
  });

  it('follows unsaved edits to who’s eating', async () => {
    const { user } = await setup({
      mealId,
      meals: [saved()],
      stockChanges: [stockAdd(mince, 300, 1), stockAdd(onion, 10, 2)]
    });
    expect(dot(lineRow('Mince'))).toBeNull();

    await user.click(attendeeBox('Cat'));

    expect(
      within(preview()).getByRole('link', { name: `Mince${shortText('75', 'g')}` })
    ).toBeTruthy();
    expect(dot(lineRow('Mince'))).not.toBeNull();
  });

  it('marks a past shortfall too', async () => {
    const mealtimes = [
      {
        id: mealtimeId,
        at: '2026-12-26T08:00',
        attendeeIds: everyone,
        cookIds: [],
        helpYourself: false
      }
    ];
    await setup({ mealId, meals: [saved({ mealtimes })], stockChanges: [] });

    expect(
      within(preview()).getByRole('link', { name: `Onion${shortText('1.5', 'each')}` })
    ).toBeTruthy();
    expect(dot(lineRow('Onion'))).not.toBeNull();
  });

  it('marks only the short day’s cell in several days, not the totals, and links the columns', async () => {
    // 750 g on Fri, then 375 g on Sat, from 1000 g: Sat is 125 g short.
    const mealtimes = [
      ...series(['2027-01-01']),
      ...series(['2027-01-02'], everyone.slice(0, 3)).map((m) => ({ ...m, id: `${m.id}x` }))
    ];
    await setup({
      mealId,
      meals: [saved({ mealtimes })],
      stockChanges: [stockAdd(mince, 1000, 1), stockAdd(onion, 10, 2)]
    });

    const table = within(preview()).getByRole('table', { name: t('meal.preview.days') });
    const minceLink = within(table).getByRole('link', { name: 'Mince' });
    expect(minceLink.getAttribute('href')).toBe(stockPath(mince));
    expect(minceLink.closest('th')?.textContent?.trim()).toBe('Mince (g)');
    expect(within(table).getByRole('link', { name: 'Onion' }).getAttribute('href')).toBe(
      stockPath(onion)
    );

    const [, friday, saturday, totals] = within(table).getAllByRole('row');
    const cells = (row: HTMLElement | undefined) => within(row as HTMLElement).getAllByRole('cell');
    // Servings, scale, then Mince and Onion.
    const [, , friMince, friOnion] = cells(friday);
    const [, , satMince, satOnion] = cells(saturday);
    expect(dot(satMince as Element)?.getAttribute('aria-hidden')).toBe('true');
    expect(hidden(satMince as Element)).toEqual([shortText('125', 'g').trim()]);
    for (const cell of [friMince, friOnion, satOnion, ...cells(totals)]) {
      expect(dot(cell as Element)).toBeNull();
      expect(hidden(cell as Element)).toEqual([]);
    }
  });
});

describe('MealEditor, leaving with unsaved changes', () => {
  const origin = 'http://localhost';
  const mealPath = `/holidays/${holidayId}/meals/${mealId}`;
  const stockPath = `/holidays/${holidayId}/stock/${mince.id}`;
  const leaveDialog = () => screen.queryByRole('dialog', { name: t('unsaved.heading') });

  /** Runs the editor's guard on a navigation, as SvelteKit would, and says whether it was cancelled. */
  async function navigate(
    to = stockPath,
    {
      from = mealPath,
      ...more
    }: { from?: string; type?: BeforeNavigate['type']; delta?: number; willUnload?: boolean } = {}
  ) {
    const cancel = vi.fn();
    const at = (path: string) => ({ url: new URL(path, origin), params: {}, route: { id: null } });
    navigation.guards.at(-1)?.({
      type: 'link',
      from: at(from),
      to: at(to),
      willUnload: false,
      complete: Promise.resolve(),
      cancel,
      ...more
    } as unknown as BeforeNavigate); // Only what the guard reads.
    await tick();
    return cancel.mock.calls.length > 0;
  }

  /** Whether the page would ask before a tab close or reload. */
  function unloadBlocked() {
    const event = new Event('beforeunload', { cancelable: true });
    window.dispatchEvent(event);
    return event.defaultPrevented;
  }

  async function rename(user: ReturnType<typeof userEvent.setup>, name: string) {
    await user.clear(nameField());
    await user.type(nameField(), name);
  }

  it('lets a clean editor go without asking', async () => {
    await setup({ mealId, meals: [saved()] });

    expect(await navigate()).toBe(false);
    expect(leaveDialog()).toBeNull();
    expect(unloadBlocked()).toBe(false);
  });

  it('asks before leaving an edited meal, and Stay keeps the edits', async () => {
    const { user } = await setup({ mealId, meals: [saved()] });
    await rename(user, 'Mine');

    expect(await navigate()).toBe(true);
    const dialog = leaveDialog();
    expect(dialog).not.toBeNull();
    expect(within(dialog as HTMLElement).getByText(t('meal.leaveMessage'))).toBeTruthy();

    await user.click(
      within(dialog as HTMLElement).getByRole('button', { name: t('unsaved.stay') })
    );

    expect(leaveDialog()).toBeNull();
    expect(navigation.goto).not.toHaveBeenCalled();
    expect(nameField().value).toBe('Mine');
    // Still guarded.
    expect(await navigate()).toBe(true);
  });

  it('goes on to where it was headed on Leave, without asking again', async () => {
    const { user } = await setup({ mealId, meals: [saved()] });
    await rename(user, 'Mine');
    await navigate();

    const dialog = leaveDialog() as HTMLElement;
    await user.click(within(dialog).getByRole('button', { name: t('unsaved.confirm') }));

    expect(navigation.goto).toHaveBeenCalledWith(new URL(stockPath, origin));
    expect(await navigate(stockPath, { type: 'goto' })).toBe(false);
  });

  it('asks on the browser’s Back, then goes back on Leave', async () => {
    const back = vi.spyOn(window.history, 'go').mockImplementation(() => undefined);
    const { user } = await setup({ mealId, meals: [saved()] });
    await rename(user, 'Mine');
    const plan = `/holidays/${holidayId}/plan`;

    expect(await navigate(plan, { type: 'popstate', delta: -1 })).toBe(true);
    // Not until SvelteKit's step back to this entry has settled: Chromium closes a modal opened before.
    expect(leaveDialog()).toBeNull();
    window.dispatchEvent(new PopStateEvent('popstate'));
    expect(leaveDialog()).toBeNull();
    await vi.waitFor(() => expect(leaveDialog()).not.toBeNull());
    await user.click(
      within(leaveDialog() as HTMLElement).getByRole('button', { name: t('unsaved.confirm') })
    );

    expect(back).toHaveBeenCalledWith(-1);
    expect(navigation.goto).not.toHaveBeenCalled();
    expect(await navigate(plan, { type: 'popstate', delta: -1 })).toBe(false);
    back.mockRestore();
  });

  it('leaves a tab close or reload to the browser’s own prompt, while there are edits', async () => {
    const { user, reply } = await setup({ mealId, meals: [saved()] });
    reply('PUT', stored);
    await rename(user, 'Mine');

    // The page is unloading: the beforeunload handler asks, not the dialog.
    expect(await navigate('https://example.com/', { willUnload: true })).toBe(false);
    expect(leaveDialog()).toBeNull();
    expect(unloadBlocked()).toBe(true);

    await user.click(button(t('meal.save')));
    await screen.findByText(t('meal.saved'));
    expect(unloadBlocked()).toBe(false);
  });

  it('doesn’t ask once the edits are saved', async () => {
    const { user, reply } = await setup({ mealId, meals: [saved()] });
    reply('PUT', stored);
    await rename(user, 'Mine');

    await user.click(button(t('meal.save')));
    await screen.findByText(t('meal.saved'));

    expect(await navigate()).toBe(false);
    expect(leaveDialog()).toBeNull();
  });

  it('doesn’t ask while a save is in flight, unless there are newer edits', async () => {
    const { user, reply } = await setup({ mealId, meals: [saved()] });
    reply('PUT', new Promise<Response>(() => undefined));
    await rename(user, 'Mine');

    await user.click(button(t('meal.save')));
    expect(await navigate()).toBe(false);
    expect(unloadBlocked()).toBe(false);

    await user.type(nameField(), '!');
    expect(await navigate()).toBe(true);
  });

  it('goes to a new meal’s own page once it’s created, without asking', async () => {
    const { user, reply, oncreated } = await setup({ date: '2027-01-01', slot: 'dinner' });
    reply('PUT', stored);
    await rename(user, 'Party');

    await user.click(button(t('meal.save')));
    await vi.waitFor(() => expect(oncreated).toHaveBeenCalled());

    const from = `/holidays/${holidayId}/meals/new?date=2027-01-01&slot=dinner`;
    const to = `/holidays/${holidayId}/meals/${String(oncreated.mock.calls[0]?.[0])}`;
    expect(await navigate(to, { from, type: 'goto' })).toBe(false);
  });

  it('takes the recipe detour without asking, and comes back to the draft', async () => {
    const env = await setup({ date: '2027-01-01', slot: 'dinner', oncreaterecipe: vi.fn() });
    await rename(env.user, 'Party');
    await env.user.click(screen.getByRole('combobox', { name: t('meal.findRecipe') }));
    await env.user.keyboard('Lasagne');
    await env.user.click(
      screen.getByRole('option', { name: t('recipePicker.create', { query: 'Lasagne' }) })
    );

    const from = `/holidays/${holidayId}/meals/new?date=2027-01-01&slot=dinner`;
    expect(await navigate('/recipes/new?name=Lasagne', { from, type: 'goto' })).toBe(false);
    expect(leaveDialog()).toBeNull();

    // Back with the recipe, which the page then drops from its own URL.
    env.remount({ recipe: curry.id, oncreaterecipe: vi.fn() });
    expect(nameField().value).toBe('Party');
    expect(await navigate(from, { from: `${from}&recipe=${curry.id}`, type: 'goto' })).toBe(false);
    // Leaving for somewhere else still asks.
    expect(await navigate(stockPath, { from })).toBe(true);
  });

  it('goes back to the plan after a delete, without asking', async () => {
    const { user, reply, ondeleted } = await setup({ mealId, meals: [saved()] });
    reply('DELETE', new Response(null, { status: 204 }));
    await rename(user, 'Mine');

    await user.click(button(t('meal.delete')));
    const dialog = screen.getByRole('dialog', { name: t('meal.deleteHeading', { name: 'Feast' }) });
    await user.click(within(dialog).getByRole('button', { name: t('meal.deleteConfirm') }));
    expect(ondeleted).toHaveBeenCalledOnce();

    expect(await navigate(`/holidays/${holidayId}/plan`, { type: 'goto' })).toBe(false);
    expect(leaveDialog()).toBeNull();
  });

  it('says “Unsaved changes” by Save while there are edits, clearing it on undo and on save', async () => {
    const { user, reply } = await setup({ mealId, meals: [saved()] });
    reply('PUT', stored);
    const unsavedLine = () => screen.queryByText(t('unsaved.status'));
    expect(unsavedLine()).toBeNull();

    await user.type(nameField(), '!');
    expect(unsavedLine()?.getAttribute('role')).toBe('status');
    await user.type(nameField(), '{Backspace}');
    expect(unsavedLine()).toBeNull();

    await user.type(nameField(), '!');
    expect(unsavedLine()).not.toBeNull();
    await user.click(button(t('meal.save')));
    expect((await screen.findByText(t('meal.saved'))).getAttribute('role')).toBe('status');
    expect(unsavedLine()).toBeNull();
  });
});

describe('MealEditor, away dates', () => {
  // Bob is away 27–28 Dec.
  const withBobAway = people.map((person) =>
    person.name === 'Bob'
      ? { ...person, awayDates: [{ from: '2026-12-27', to: '2026-12-28' }] }
      : person
  );
  const flags = () =>
    screen.queryByRole('list', { name: t('meal.away.label') })
      ? within(screen.getByRole('list', { name: t('meal.away.label') }))
          .getAllByRole('listitem')
          .map((item) => item.firstChild?.textContent?.trim())
      : [];

  it('leaves who’s away out of a new meal on that day', async () => {
    await setup({ date: '2026-12-27', slot: 'dinner', attendees: withBobAway });

    expect(checked()).toEqual(['Ann', 'Cat', 'Dan', 'Eve', 'Fay']);
    expect(flags()).toEqual([]);
  });

  it('flags someone ticked back in on a day they’re away', async () => {
    const { user } = await setup({ date: '2026-12-27', slot: 'dinner', attendees: withBobAway });

    await user.click(attendeeBox('Bob'));

    expect(flags()).toEqual([t('meal.away.flag', { name: 'Bob', day: 'Sun 27 Dec' })]);
  });

  it('leaves them out of the new days they’re away in several days', async () => {
    const { user } = await setup({ date: '2026-12-26', slot: 'lunch', attendees: withBobAway });
    await user.click(severalDays());
    await setTo('2026-12-29');

    expect(cell('Bob', 'Sat 26 Dec').checked).toBe(true);
    expect(cell('Bob', 'Sun 27 Dec').checked).toBe(false);
    expect(cell('Bob', 'Mon 28 Dec').checked).toBe(false);
    expect(cell('Bob', 'Tue 29 Dec').checked).toBe(true);
    expect(flags()).toEqual([]);
  });

  it('doesn’t change a saved meal, but flags who’s away, and takes them off', async () => {
    const { user, reply, writes } = await setup({
      mealId,
      meals: [saved()],
      attendees: withBobAway
    });

    expect(checked()).toEqual(['Ann', 'Bob']);
    expect(flags()).toEqual([t('meal.away.flag', { name: 'Bob', day: 'Sun 27 Dec' })]);

    await user.click(button(t('meal.away.takeOffLabel', { name: 'Bob', day: 'Sun 27 Dec' })));

    expect(checked()).toEqual(['Ann']);
    expect(flags()).toEqual([]);
    expect(document.activeElement).toBe(attendeeBox('Bob'));
    reply('PUT', stored);
    await user.click(button(t('meal.save')));
    expect(body(writes()[0]).mealtimes[0]?.attendeeIds).toEqual([everyone[0]]);
  });

  it('flags each day of a series someone is away', async () => {
    await setup({
      mealId,
      meals: [saved({ mealtimes: series(['2026-12-26', '2026-12-27', '2026-12-28']) })],
      attendees: withBobAway
    });

    expect(flags()).toEqual([
      t('meal.away.flag', { name: 'Bob', day: 'Sun 27 Dec' }),
      t('meal.away.flag', { name: 'Bob', day: 'Mon 28 Dec' })
    ]);
  });

  describe('cooks', () => {
    const bob = everyone[1] ?? '';
    const cookFlag = (day: string) => t('meal.away.cookFlag', { name: 'Bob', day });
    const eatFlag = (day: string) => t('meal.away.flag', { name: 'Bob', day });
    const awayList = () => screen.getByRole('list', { name: t('meal.away.label') });
    const oneDay = (attendeeIds: string[], cookIds: string[], helpYourself = false) =>
      saved({
        mealtimes: [{ id: mealtimeId, at: '2026-12-27T13:00', attendeeIds, cookIds, helpYourself }]
      });
    const cookingBob = () =>
      within(screen.getByRole('group', { name: t('meal.cooking') })).getByRole<HTMLInputElement>(
        'checkbox',
        { name: 'Bob' }
      );

    it('flags an away cook with “(cooking)”, with no Remove, below Who’s cooking', async () => {
      await setup({ mealId, meals: [oneDay([everyone[0] ?? ''], [bob])], attendees: withBobAway });

      expect(flags()).toEqual([cookFlag('Sun 27 Dec')]);
      expect(within(awayList()).queryByRole('button')).toBeNull();
      const cooking = screen.getByRole('group', { name: t('meal.cooking') });
      expect(
        cooking.compareDocumentPosition(awayList()) & Node.DOCUMENT_POSITION_FOLLOWING
      ).toBeTruthy();
      expect(cooking.contains(awayList())).toBe(false);
    });

    it('gives someone away who eats and cooks both lines, with Remove only on the eater’s', async () => {
      const { user } = await setup({
        mealId,
        meals: [oneDay(everyone.slice(0, 2), [bob])],
        attendees: withBobAway
      });

      expect(flags()).toEqual([eatFlag('Sun 27 Dec'), cookFlag('Sun 27 Dec')]);
      const buttons = within(awayList()).getAllByRole('button');
      expect(buttons.map((b) => b.getAttribute('aria-label'))).toEqual([
        t('meal.away.takeOffLabel', { name: 'Bob', day: 'Sun 27 Dec' })
      ]);

      await user.click(buttons[0] as HTMLElement);
      expect(flags()).toEqual([cookFlag('Sun 27 Dec')]);
      expect(cookingBob().checked).toBe(true);
    });

    it('clears the flag when the cook is unticked, and flags them ticked back in', async () => {
      const { user } = await setup({
        mealId,
        meals: [oneDay([everyone[0] ?? ''], [bob])],
        attendees: withBobAway
      });

      await user.click(cookingBob());
      expect(flags()).toEqual([]);
      await user.click(cookingBob());
      expect(flags()).toEqual([cookFlag('Sun 27 Dec')]);
    });

    it('flags each day of a series an away cook cooks', async () => {
      const mealtimes = series(['2026-12-26', '2026-12-27', '2026-12-28'], [everyone[0] ?? '']).map(
        (mealtime) => ({ ...mealtime, cookIds: [bob] })
      );
      await setup({ mealId, meals: [saved({ mealtimes })], attendees: withBobAway });

      expect(flags()).toEqual([cookFlag('Sun 27 Dec'), cookFlag('Mon 28 Dec')]);
      expect(within(awayList()).queryByRole('button')).toBeNull();
    });

    it('never flags Help yourself', async () => {
      await setup({
        mealId,
        meals: [oneDay([everyone[0] ?? ''], [], true)],
        attendees: people.map((person) => ({
          ...person,
          awayDates: [{ from: '2026-12-27', to: '2026-12-27' }]
        }))
      });

      expect(flags()).toEqual([t('meal.away.flag', { name: 'Ann', day: 'Sun 27 Dec' })]);
    });
  });
});

describe('MealEditor, diet notes', () => {
  // Ann is vegetarian; Bob is vegetarian and lactose intolerant.
  const withNeeds = people.map((person) =>
    person.name === 'Ann'
      ? { ...person, dietaryNeeds: ['vegetarian' as const] }
      : person.name === 'Bob'
        ? { ...person, dietaryNeeds: ['vegetarian' as const, 'lactose-intolerant' as const] }
        : person
  );
  const bobId = everyone[1] ?? '';
  const lasagne = recipe('Lasagne', {
    servings: 4,
    lines: [{ ingredientId: mince.id, quantity: 500 }],
    suitability: { vegetarian: 'unsuitable', 'lactose-intolerant': 'adaptable' }
  });
  const salad = recipe('Salad', {
    servings: 4,
    suitability: { vegetarian: 'suits', 'lactose-intolerant': 'suits' }
  });
  /** One mealtime with only Bob ticked: Ann has a note but isn't eating. */
  const bobOnly = (recipeId: string) =>
    saved({
      recipeId,
      mealtimes: [
        {
          id: mealtimeId,
          at: '2026-12-27T13:00',
          attendeeIds: [bobId],
          cookIds: [],
          helpYourself: false
        }
      ]
    });
  const notesList = () => screen.queryByRole('list', { name: t('dietNotes.label') });
  const eating = () => screen.getByRole('group', { name: t('meal.eating') });
  const badge = (element: Element) =>
    element.querySelector('.diet-badge')?.getAttribute('data-suitability');
  const hidden = (element: Element) =>
    element.querySelector('.visually-hidden')?.textContent?.trim();
  const annNote = 'Ann (vegetarian): Lasagne doesn’t suit';
  const bobNotes =
    'Bob (vegetarian): Lasagne doesn’t suit; Bob (lactose intolerant): Lasagne is adaptable, see notes';

  it('badges each attendee with a note, ticked or not, and names their checkbox with it', async () => {
    await setup({
      mealId,
      meals: [bobOnly(lasagne.id)],
      attendees: withNeeds,
      recipes: [lasagne, salad]
    });

    const ann = attendeeBox(`Ann. ${annNote}`);
    expect(ann.checked).toBe(false);
    const bob = attendeeBox(`Bob. ${bobNotes}`);
    expect(bob.checked).toBe(true);

    const annLabel = ann.closest('li')?.querySelector('label') as HTMLElement;
    const bobLabel = bob.closest('li')?.querySelector('label') as HTMLElement;
    expect(badge(annLabel)).toBe('unsuitable');
    expect(badge(bobLabel)).toBe('unsuitable');
    // The badge is inside the decorative icon; the notes are hidden text after the name.
    expect(annLabel.querySelector('[aria-hidden="true"] .diet-badge')).not.toBeNull();
    expect(hidden(annLabel)).toBe(t('dietNotes.afterName', { notes: annNote }).trim());

    // Cat has no needs: no badge, no hidden text, and her name alone.
    const cat = attendeeBox('Cat');
    const catLabel = cat.closest('li')?.querySelector('label') as HTMLElement;
    expect(badge(catLabel)).toBeUndefined();
    expect(hidden(catLabel)).toBeUndefined();
  });

  it('has no "Diet notes" list', async () => {
    await setup({
      mealId,
      meals: [bobOnly(lasagne.id)],
      attendees: withNeeds,
      recipes: [lasagne, salad]
    });

    expect(notesList()).toBeNull();
  });

  it('follows the draft’s recipe: one that suits everyone takes the badges off, and doesn’t stop a save', async () => {
    const { user, reply, writes } = await setup({
      mealId,
      meals: [bobOnly(lasagne.id)],
      attendees: withNeeds,
      recipes: [lasagne, salad]
    });
    expect(eating().querySelectorAll('.diet-badge')).toHaveLength(2);

    await user.click(button(t('meal.changeLabel')));
    await chooseRecipe(user, 'Sala');

    expect(eating().querySelectorAll('.diet-badge')).toHaveLength(0);
    expect(eating().querySelectorAll('.visually-hidden')).toHaveLength(0);
    expect(attendeeBox('Ann')).toBeTruthy();
    expect(attendeeBox('Bob')).toBeTruthy();

    reply('PUT', stored);
    await user.click(button(t('meal.save')));
    expect(writes()).toHaveLength(1);
  });

  it('has no badges when there’s no recipe', async () => {
    await setup({ mealId, meals: [saved({ recipeId: null })], attendees: withNeeds });
    expect(eating().querySelectorAll('.diet-badge')).toHaveLength(0);
    expect(attendeeBox('Ann')).toBeTruthy();
  });

  it('badges a series’ grid headers once per attendee, with no per-day list', async () => {
    await setup({
      mealId,
      meals: [
        saved({
          recipeId: lasagne.id,
          mealtimes: [
            ...series(['2026-12-26'], [everyone[2] ?? '']),
            ...series(['2026-12-27'], [everyone[2] ?? '']).map((m) => ({
              ...m,
              id: '0190a0b0-0000-7000-8000-000000000201'
            }))
          ]
        })
      ],
      attendees: withNeeds,
      recipes: [lasagne, salad]
    });

    const header = (name: string) => {
      const th = screen
        .getAllByRole('columnheader')
        .find((cell) => cell.querySelector('.name')?.firstChild?.textContent === name);
      if (!th) throw new Error(`no header for ${name}`);
      return th;
    };
    // Neither Ann nor Bob is eating on any day, but both are badged.
    expect(badge(header('Ann'))).toBe('unsuitable');
    expect(badge(header('Bob'))).toBe('unsuitable');
    expect(hidden(header('Ann'))).toBe(t('dietNotes.afterName', { notes: annNote }).trim());
    expect(badge(header('Cat'))).toBeUndefined();
    expect(notesList()).toBeNull();
    expect(eating().querySelectorAll('ul ul')).toHaveLength(0);
  });
});

describe('MealEditor, cook links', () => {
  const cookPath = (id: string) => `/holidays/${holidayId}/meals/${mealId}/cook/${id}`;
  const cookLinks = () =>
    screen
      .queryAllByRole('link')
      .filter((link) => link.getAttribute('href')?.includes('/cook/'))
      .map((link) => ({
        name: link.getAttribute('aria-label') ?? link.textContent?.trim(),
        href: link.getAttribute('href')
      }));
  /** At the top, with Delete meal: before the form's fields, not beside the date and time. */
  const expectAtTheTop = (element: HTMLElement) => {
    expect(
      element.compareDocumentPosition(nameField()) & Node.DOCUMENT_POSITION_FOLLOWING
    ).toBeTruthy();
    expect(screen.getByRole('group', { name: t('meal.when') }).contains(element)).toBe(false);
  };

  it('links a stored one-day meal’s mealtime to its cooking view, beside Delete meal', async () => {
    await setup({ mealId, meals: [saved()] });

    const link = screen.getByRole('link', { name: t('meal.cook') });
    expect(link.getAttribute('href')).toBe(cookPath(mealtimeId));
    expect(cookLinks()).toHaveLength(1);
    expectAtTheTop(link);
    // The primary action, a sibling of Delete meal.
    expect(link.parentElement).toBe(button(t('meal.delete')).parentElement);
    expect(link.classList.contains('primary')).toBe(true);
  });

  it('links each stored mealtime of a series, named by its day, in a labelled list at the top', async () => {
    const mealtimes = series(['2026-12-27', '2026-12-28', '2026-12-29']);
    await setup({ mealId, meals: [saved({ mealtimes })] });

    expect(cookLinks()).toEqual([
      { name: t('meal.cookLabel', { day: 'Sun 27 Dec' }), href: cookPath(mealtimes[0]!.id) },
      { name: t('meal.cookLabel', { day: 'Mon 28 Dec' }), href: cookPath(mealtimes[1]!.id) },
      { name: t('meal.cookLabel', { day: 'Tue 29 Dec' }), href: cookPath(mealtimes[2]!.id) }
    ]);
    const list = screen.getByRole('list', { name: t('meal.cook') });
    expectAtTheTop(list);
    expect(within(list).getAllByRole('link')).toHaveLength(3);
    const monday = within(list).getByRole('link', {
      name: t('meal.cookLabel', { day: 'Mon 28 Dec' })
    });
    expect(monday.textContent?.trim()).toBe('Mon 28 Dec');
    expect(monday.classList.contains('primary')).toBe(true);
  });

  it('leaves out a stored mealtime with no one eating', async () => {
    const [first, second] = series(['2026-12-27', '2026-12-28']);
    await setup({
      mealId,
      meals: [saved({ mealtimes: [first!, { ...second!, attendeeIds: [] }] })]
    });

    expect(cookLinks()).toEqual([
      { name: t('meal.cookLabel', { day: 'Sun 27 Dec' }), href: cookPath(first!.id) }
    ]);
  });

  it('counts only attendees who still exist', async () => {
    await setup({
      mealId,
      meals: [
        saved({
          mealtimes: [
            {
              id: mealtimeId,
              at: '2026-12-27T13:00',
              attendeeIds: ['0190a0b0-0000-7000-8000-0000000000ff'],
              cookIds: [],
              helpYourself: false
            }
          ]
        })
      ]
    });

    expect(cookLinks()).toEqual([]);
  });

  it('isn’t offered for a new meal', async () => {
    const { user } = await setup();
    await chooseRecipe(user, 'Bolog');

    expect(cookLinks()).toEqual([]);
  });

  it('isn’t offered for a stored meal with no recipe, even once the draft has one', async () => {
    const { user } = await setup({ mealId, meals: [saved({ recipeId: null })] });
    expect(cookLinks()).toEqual([]);

    await chooseRecipe(user, 'Bolog');
    expect(cookLinks()).toEqual([]);
  });

  it('follows the stored meal, not the draft', async () => {
    const { user } = await setup({ mealId, meals: [saved()] });

    // Removing the draft's recipe and everyone eating doesn't hide the stored mealtime's link.
    await user.click(button(t('meal.removeLabel')));
    await user.click(button(t('meal.noOne')));
    expect(cookLinks()).toEqual([{ name: t('meal.cook'), href: cookPath(mealtimeId) }]);
  });

  describe('today’s link', () => {
    const dayLink = (day: string) =>
      within(screen.getByRole('list', { name: t('meal.cook') })).getByRole('link', {
        name: t('meal.cookLabel', { day })
      });
    const days = ['Sun 27 Dec', 'Mon 28 Dec', 'Tue 29 Dec'];

    it('marks today’s link current and primary, and makes the other days secondary', async () => {
      const mealtimes = series(['2026-12-27', '2026-12-28', '2026-12-29']);
      await setup({ mealId, meals: [saved({ mealtimes })], now: '2026-12-28T08:00' });

      const [sunday, monday, tuesday] = days.map(dayLink);
      expect(monday!.getAttribute('aria-current')).toBe('date');
      expect(monday!.classList.contains('primary')).toBe(true);
      for (const other of [sunday!, tuesday!]) {
        expect(other.hasAttribute('aria-current')).toBe(false);
        // The plain outlined button, as Delete meal and the other secondary buttons.
        expect(other.classList.contains('button')).toBe(true);
        expect(other.classList.contains('primary')).toBe(false);
      }
    });

    it('leaves every link primary, and none current, when no day is today', async () => {
      const mealtimes = series(['2026-12-27', '2026-12-28', '2026-12-29']);
      await setup({ mealId, meals: [saved({ mealtimes })] });

      for (const link of days.map(dayLink)) {
        expect(link.classList.contains('primary')).toBe(true);
        expect(link.hasAttribute('aria-current')).toBe(false);
      }
    });

    it('never marks a single mealtime’s Cook link current', async () => {
      await setup({ mealId, meals: [saved()], now: '2026-12-27T08:00' });

      const link = screen.getByRole('link', { name: t('meal.cook') });
      expect(link.hasAttribute('aria-current')).toBe(false);
      expect(link.classList.contains('primary')).toBe(true);
    });
  });
});

describe('MealEditor, the recipe’s suitability', () => {
  const lasagne = recipe('Lasagne', {
    suitability: { vegetarian: 'unsuitable', 'lactose-intolerant': 'adaptable' }
  });
  const symbols = () =>
    [
      ...screen
        .getByRole('region', { name: t('meal.recipe') })
        .querySelectorAll<HTMLElement>('[data-suitability]')
    ].map((symbol) => symbol.title);

  it('shows the chosen recipe’s suitability as symbols, with their meaning as text', async () => {
    await setup({ mealId, meals: [saved({ recipeId: lasagne.id })], recipes: [lasagne, curry] });

    expect(symbols()).toEqual(['Vegetarian: doesn’t suit', 'Lactose intolerant: adaptable']);
    const region = screen.getByRole('region', { name: t('meal.recipe') });
    expect(within(region).getByText('Vegetarian: doesn’t suit')).toBeTruthy();
  });

  it('shows none when the recipe has no needs set', async () => {
    await setup({ mealId, meals: [saved()] });

    expect(symbols()).toEqual([]);
  });
});

describe('MealEditor, who’s cooking', () => {
  const cookingGroup = () => screen.getByRole('group', { name: t('meal.cooking') });
  const cookBox = (name: string) =>
    within(cookingGroup()).getByRole<HTMLInputElement>('checkbox', { name });
  const helpBox = () => cookBox(t('meal.helpYourself'));
  /** What's ticked in Who's cooking, one day: Help yourself first, then the cooks. */
  const cooking = () =>
    within(cookingGroup())
      .getAllByRole<HTMLInputElement>('checkbox')
      .filter((box) => box.checked)
      .map(labelText);
  const noOneCooking = () => button(t('meal.noOneCooking'));
  const cookCell = (name: string, day: string) =>
    screen.getByRole<HTMLInputElement>('checkbox', {
      name: t('meal.cookGrid.cell', { name, day })
    });
  const helpCell = (day: string) =>
    screen.getByRole<HTMLInputElement>('checkbox', {
      name: t('meal.cookGrid.helpYourself', { day })
    });
  const unsavedLine = () => screen.queryByText(t('unsaved.status'));
  /** Runs the editor's guard on a link to elsewhere, and says whether it was cancelled. */
  async function leaving() {
    const cancel = vi.fn();
    const at = (path: string) => ({
      url: new URL(path, 'http://localhost'),
      params: {},
      route: { id: null }
    });
    navigation.guards.at(-1)?.({
      type: 'link',
      from: at(`/holidays/${holidayId}/meals/${mealId}`),
      to: at(`/holidays/${holidayId}/plan`),
      willUnload: false,
      complete: Promise.resolve(),
      cancel
    } as unknown as BeforeNavigate); // Only what the guard reads.
    await tick();
    const asked = cancel.mock.calls.length > 0;
    const stay = screen.queryByRole('button', { name: t('unsaved.stay') });
    if (stay) await userEvent.click(stay);
    return asked;
  }

  it('is a labelled list below Who’s eating, Help yourself first, with no Everyone', async () => {
    await setup();

    const eating = screen.getByRole('group', { name: t('meal.eating') });
    const group = cookingGroup();
    expect(eating.compareDocumentPosition(group) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(within(group).getAllByRole<HTMLInputElement>('checkbox').map(labelText)).toEqual([
      t('meal.helpYourself'),
      'Ann',
      'Bob',
      'Cat',
      'Dan',
      'Eve',
      'Fay'
    ]);
    expect(cooking()).toEqual([]);
    expect(within(group).queryByRole('button', { name: /everyone/iu })).toBeNull();
    expect(noOneCooking().textContent?.trim()).toBe(t('meal.noOne'));
  });

  it('gives Help yourself a decorative icon that isn’t initials, and attendees their person icons', async () => {
    await setup();

    const icon = helpBox().labels?.[0]?.querySelector('[aria-hidden="true"]');
    expect(icon?.classList.contains('help-yourself-icon')).toBe(true);
    expect(icon?.textContent?.trim()).toBe('');
    expect(icon?.querySelector('svg')).not.toBeNull();
    expect(icon?.className).not.toMatch(/person-\d/u);
    const ann = cookBox('Ann').labels?.[0]?.querySelector('[aria-hidden="true"]');
    expect(ann?.className).toMatch(/person-1/u);
  });

  it('saves a ticked cook without changing the eaters or the servings', async () => {
    const { user, reply, writes } = await setup({ mealId, meals: [saved()] });
    reply('PUT', stored);

    await user.click(cookBox('Cat'));
    expect(cooking()).toEqual(['Cat']);
    expect(checked()).toEqual(['Ann', 'Bob']);
    expect(within(preview()).getByText('Serves 2 (recipe for 4, ×0.5)')).toBeTruthy();

    await user.click(button(t('meal.save')));
    const [sent] = body(writes()[0]).mealtimes;
    expect(sent?.cookIds).toEqual([everyone[2]]);
    expect(sent?.attendeeIds).toEqual(everyone.slice(0, 2));
    expect(sent?.helpYourself).toBe(false);
  });

  it('saves Help yourself alone, leaving the cooks, eaters and servings alone, and with a cook', async () => {
    const { user, reply, writes } = await setup({ mealId, meals: [saved()] });
    reply('PUT', stored, stored);

    await user.click(helpBox());
    expect(cooking()).toEqual([t('meal.helpYourself')]);
    expect(checked()).toEqual(['Ann', 'Bob']);
    expect(within(preview()).getByText('Serves 2 (recipe for 4, ×0.5)')).toBeTruthy();
    await user.click(button(t('meal.save')));
    expect(body(writes()[0]).mealtimes[0]).toMatchObject({
      attendeeIds: everyone.slice(0, 2),
      cookIds: [],
      helpYourself: true
    });

    await user.click(cookBox('Ann'));
    expect(cooking()).toEqual([t('meal.helpYourself'), 'Ann']);
    await user.click(button(t('meal.save')));
    expect(body(writes()[1]).mealtimes[0]).toMatchObject({
      cookIds: [everyone[0]],
      helpYourself: true
    });
  });

  it('clears the cooks and Help yourself with No one, leaving the eaters', async () => {
    const { user } = await setup({
      mealId,
      meals: [
        saved({
          mealtimes: [
            {
              id: mealtimeId,
              at: '2026-12-27T13:00',
              attendeeIds: everyone.slice(0, 2),
              cookIds: [everyone[1] ?? '', everyone[3] ?? ''],
              helpYourself: true
            }
          ]
        })
      ]
    });
    expect(cooking()).toEqual([t('meal.helpYourself'), 'Bob', 'Dan']);

    await user.click(noOneCooking());

    expect(cooking()).toEqual([]);
    expect(checked()).toEqual(['Ann', 'Bob']);
  });

  it('shows “Unsaved changes” and asks before leaving after changing only the cooks, but not once undone', async () => {
    const { user } = await setup({ mealId, meals: [saved()] });

    await user.click(cookBox('Bob'));
    expect(unsavedLine()).not.toBeNull();
    expect(await leaving()).toBe(true);

    await user.click(cookBox('Bob'));
    expect(unsavedLine()).toBeNull();
    expect(await leaving()).toBe(false);
  });

  it('shows “Unsaved changes” after changing only Help yourself', async () => {
    const { user } = await setup({ mealId, meals: [saved()] });

    await user.click(helpBox());
    expect(unsavedLine()).not.toBeNull();
    expect(await leaving()).toBe(true);
    await user.click(helpBox());
    expect(unsavedLine()).toBeNull();
  });

  it('drops a deleted attendee’s cook ID on save', async () => {
    const gone = '0190a0b0-0000-7000-8000-0000000000ff';
    const { user, reply, writes } = await setup({
      mealId,
      meals: [
        saved({
          mealtimes: [
            {
              id: mealtimeId,
              at: '2026-12-27T13:00',
              attendeeIds: everyone.slice(0, 2),
              cookIds: [gone, everyone[0] ?? ''],
              helpYourself: false
            }
          ]
        })
      ]
    });
    reply('PUT', stored);
    expect(cooking()).toEqual(['Ann']);

    await user.click(cookBox('Bob'));
    await user.click(button(t('meal.save')));

    expect(body(writes()[0]).mealtimes[0]?.cookIds).toEqual(everyone.slice(0, 2));
  });

  it('works from the keyboard', async () => {
    const { user } = await setup();

    helpBox().focus();
    await user.keyboard(' ');
    await user.tab();
    expect(document.activeElement).toBe(cookBox('Ann'));
    await user.keyboard(' ');
    expect(cooking()).toEqual([t('meal.helpYourself'), 'Ann']);
    await user.tab({ shift: true });
    await user.tab({ shift: true });
    expect(document.activeElement).toBe(noOneCooking());
    await user.keyboard('{Enter}');
    expect(cooking()).toEqual([]);
  });

  describe('several days', () => {
    const cookGrid = () => screen.getByRole('table', { name: t('meal.cookGrid.caption') });
    /** What's ticked each day in the cooks' grid: Help yourself first, then the cooks. */
    const cooksByDay = () =>
      within(cookGrid())
        .getAllByRole('row')
        .slice(1)
        .map((row) =>
          within(row)
            .getAllByRole<HTMLInputElement>('checkbox')
            .filter((box) => box.checked)
            .map((box) =>
              box
                .getAttribute('aria-label')
                ?.replace(/( cooking)?, [A-Z][a-z]{2} \d+ [A-Z][a-z]{2}$/u, '')
            )
        );

    async function threeDays() {
      const env = await setup({ date: '2027-01-01', slot: 'lunch' });
      await env.user.click(severalDays());
      await setTo('2027-01-03');
      return env;
    }

    it('edits the cooks in a labelled grid inside Who’s cooking, Help yourself first', async () => {
      await threeDays();

      expect(within(cookingGroup()).getByRole('table')).toBe(cookGrid());
      const first = within(cookGrid()).getAllByRole('row')[1] as HTMLElement;
      expect(within(first).getAllByRole('checkbox')[0]).toBe(helpCell('Fri 1 Jan'));
      expect(cooksByDay()).toEqual([[], [], []]);
      expect(within(cookingGroup()).queryByRole('button', { name: t('meal.everyone') })).toBeNull();
    });

    it('sets one day’s cook and a whole column, leaving the eaters', async () => {
      const { user, reply, writes } = await threeDays();
      reply('PUT', stored);

      await user.click(cookCell('Bob', 'Sat 2 Jan'));
      expect(cooksByDay()).toEqual([[], ['Bob'], []]);
      await user.click(button(t('meal.cookGrid.everyDayLabel', { name: 'Cat' })));
      expect(cooksByDay()).toEqual([['Cat'], ['Bob', 'Cat'], ['Cat']]);
      expect(grid().every((day) => day.length === 6)).toBe(true);

      await user.click(button(t('meal.save')));
      expect(body(writes()[0]).mealtimes.map((m) => m.cookIds)).toEqual([
        [everyone[2]],
        [everyone[1], everyone[2]],
        [everyone[2]]
      ]);
    });

    it('sets Help yourself per day and by whole column', async () => {
      const { user, reply, writes } = await threeDays();
      reply('PUT', stored);
      const helpYourself = t('meal.helpYourself');

      await user.click(helpCell('Sat 2 Jan'));
      expect(cooksByDay()).toEqual([[], [helpYourself], []]);
      await user.click(button(t('meal.cookGrid.helpYourselfEveryDay')));
      expect(cooksByDay()).toEqual([[helpYourself], [helpYourself], [helpYourself]]);

      await user.click(button(t('meal.save')));
      expect(body(writes()[0]).mealtimes.map((m) => [m.helpYourself, m.cookIds])).toEqual([
        [true, []],
        [true, []],
        [true, []]
      ]);
    });

    it('starts a new day with no cooks, copying its eaters and Help yourself', async () => {
      const { user } = await threeDays();
      await user.click(cell('Bob', 'Sun 3 Jan'));
      await user.click(cookCell('Ann', 'Sun 3 Jan'));
      await user.click(helpCell('Sun 3 Jan'));

      await setTo('2027-01-04');

      expect(cooksByDay()).toEqual([
        [],
        [],
        [t('meal.helpYourself'), 'Ann'],
        [t('meal.helpYourself')]
      ]);
      expect(grid()[3]).toEqual(['Ann', 'Cat', 'Dan', 'Eve', 'Fay']);
    });

    it('clears every day’s cooks and Help yourself with No one, leaving the eaters', async () => {
      const { user } = await threeDays();
      await user.click(button(t('meal.cookGrid.everyDayLabel', { name: 'Ann' })));
      await user.click(button(t('meal.cookGrid.helpYourselfEveryDay')));

      await user.click(noOneCooking());

      expect(cooksByDay()).toEqual([[], [], []]);
      expect(grid().every((day) => day.length === 6)).toBe(true);
    });

    it('works from the keyboard', async () => {
      await threeDays();
      const user = userEvent.setup();

      helpCell('Fri 1 Jan').focus();
      await user.keyboard(' ');
      await user.tab();
      expect(document.activeElement).toBe(cookCell('Ann', 'Fri 1 Jan'));
      await user.keyboard(' ');
      button(t('meal.cookGrid.everyDayLabel', { name: 'Bob' })).focus();
      await user.keyboard('{Enter}');

      expect(cooksByDay()).toEqual([[t('meal.helpYourself'), 'Ann', 'Bob'], ['Bob'], ['Bob']]);
    });
  });
});
