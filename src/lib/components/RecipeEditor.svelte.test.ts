import '#lib/test/dialog.js';
import type { BeforeNavigate } from '$app/navigation';
import { render, screen, within } from '@testing-library/svelte';
import { tick } from 'svelte';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { t } from '#lib/i18n/en.js';
import type { Ingredient, Recipe } from '#lib/stores/catalogue.svelte.js';
import type { HolidayStore } from '#lib/stores/holiday.svelte.js';
import {
  apiError,
  ingredient,
  json,
  loadedCatalogue,
  recipe,
  stored,
  uuidV7
} from '#lib/test/catalogue.js';
import { facts, holidayId, loadedHoliday, meta } from '#lib/test/holiday.js';
import RecipeEditor from './RecipeEditor.svelte';

/** The editor's navigation guards, newest last. */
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

const flour = ingredient('Flour', 'g', { shopSection: 'pantry' });
const eggs = ingredient('Eggs', 'each', { shopSection: 'dairy' });
const milk = ingredient('Milk', 'ml', { shopSection: 'dairy' });
const lard = ingredient('Lard', 'g', { shopSection: 'dairy', deleted: true });
const pancakes = recipe('Pancakes', {
  servings: 4,
  notes: 'Whisk.',
  suitability: { vegetarian: 'suits' },
  tags: ['Breakfast'],
  lines: [
    { ingredientId: flour.id, quantity: 200 },
    { ingredientId: eggs.id, quantity: 2 }
  ]
});
const noContent = () => new Response(null, { status: 204 });

async function setup(
  recipeId: string,
  recipes: Recipe[] = [pancakes],
  more: { name?: string | null; back?: string | null; holiday?: HolidayStore } = {}
) {
  const ingredients: Ingredient[] = [flour, eggs, milk, lard];
  const env = await loadedCatalogue({ recipes, ingredients });
  const oncreated = vi.fn();
  render(RecipeEditor, { store: env.store, recipeId, common: [], oncreated, ...more });
  return { ...env, oncreated, user: userEvent.setup() };
}

const picker = (n: number) =>
  screen.getByRole('combobox', { name: t('recipe.ingredientLabel', { n }) });
const quantity = (n: number) => screen.getByLabelText(t('recipe.quantityLabel', { n }));
const button = (name: string) => screen.getByRole('button', { name });
const lines = () =>
  within(screen.getByRole('list', { name: t('recipe.lines') })).getAllByRole('listitem');

describe('RecipeEditor', () => {
  it('builds a new recipe with the keyboard: pick, quantity, Enter for the next line', async () => {
    const { user, reply, writes, oncreated } = await setup('new');
    reply('PUT', stored);

    await user.type(screen.getByLabelText(t('recipe.name')), 'Crepes');
    await user.clear(screen.getByLabelText(t('recipe.servings')));
    await user.type(screen.getByLabelText(t('recipe.servings')), '2');
    await user.click(picker(1));
    await user.keyboard('flour{ArrowDown}{Enter}');
    expect(document.activeElement).toBe(quantity(1));
    expect(within(lines()[0] as HTMLElement).getByText('g')).toBeTruthy();
    await user.keyboard('150{Enter}');

    expect(document.activeElement).toBe(picker(2));
    await user.keyboard('milk{ArrowDown}{Enter}300{Enter}');
    expect(lines()).toHaveLength(3);

    await user.type(screen.getByLabelText(t('recipe.notes')), 'Thin.');
    await user.click(button(t('recipe.save')));

    expect(writes()).toHaveLength(1);
    const [put] = writes();
    expect(put?.method).toBe('PUT');
    const id = put?.path.split('/').at(-1) ?? '';
    expect(put?.path).toBe(`/catalogue/recipes/${id}`);
    expect(id).toMatch(uuidV7);
    expect(put?.body).toEqual({
      name: 'Crepes',
      servings: 2,
      notes: 'Thin.',
      lines: [
        { ingredientId: flour.id, quantity: 150 },
        { ingredientId: milk.id, quantity: 300 }
      ],
      suitability: {},
      tags: [],
      deleted: false,
      version: 0
    });
    expect(oncreated).toHaveBeenCalledWith(id);
  });

  it('creates a new ingredient from a line, keeping the draft, then goes to its quantity', async () => {
    const { user, reply, writes, store } = await setup(pancakes.id);
    reply('PUT', stored, stored);

    await user.clear(screen.getByLabelText(t('recipe.name')));
    await user.type(screen.getByLabelText(t('recipe.name')), 'Savoury pancakes');
    await user.click(button(t('recipe.addLine')));
    expect(document.activeElement).toBe(picker(3));
    await user.keyboard('zaatar');
    await user.click(screen.getByRole('option', { name: t('picker.create', { query: 'zaatar' }) }));

    const form = screen.getByRole('form', { name: t('picker.newIngredient') });
    expect(within(form).getByLabelText<HTMLInputElement>(t('ingredientForm.name')).value).toBe(
      'zaatar'
    );
    expect(document.activeElement).toBe(within(form).getByLabelText(t('ingredientForm.unit')));
    await user.keyboard('g{Enter}');

    const zaatar = store.ingredients.find((item) => item.name === 'zaatar');
    expect(zaatar?.version).toBe(1);
    expect(screen.queryByRole('form', { name: t('picker.newIngredient') })).toBeNull();
    expect(document.activeElement).toBe(quantity(3));
    expect(within(lines()[2] as HTMLElement).getByText('g')).toBeTruthy();
    expect(screen.getByLabelText<HTMLInputElement>(t('recipe.name')).value).toBe(
      'Savoury pancakes'
    );
    await user.keyboard('5');
    await user.click(button(t('recipe.save')));

    expect(writes().map((write) => write.path)).toEqual([
      `/catalogue/ingredients/${zaatar?.id}`,
      `/catalogue/recipes/${pancakes.id}`
    ]);
    expect((writes()[1]?.body as Recipe).lines).toEqual([
      { ingredientId: flour.id, quantity: 200 },
      { ingredientId: eggs.id, quantity: 2 },
      { ingredientId: zaatar?.id, quantity: 5 }
    ]);
  });

  it('uses the existing ingredient when a new one would duplicate it', async () => {
    const { user, writes } = await setup('new');

    await user.click(picker(1));
    await user.keyboard('Milk');
    await user.click(screen.getByRole('option', { name: t('picker.create', { query: 'Milk' }) }));
    await user.keyboard('ML{Enter}');
    expect(screen.getByRole('alert').textContent).toContain(
      t('ingredientForm.duplicate', { name: 'Milk', unit: 'ml' })
    );
    await user.click(button(t('ingredientForm.useExisting')));

    expect(writes()).toHaveLength(0);
    expect(document.activeElement).toBe(quantity(1));
    expect(within(lines()[0] as HTMLElement).getByText('ml')).toBeTruthy();
  });

  it('cancels a new ingredient back to the line’s picker', async () => {
    const { user, writes } = await setup('new');

    await user.click(picker(1));
    await user.keyboard('{ArrowDown}{Enter}');
    const form = screen.getByRole('form', { name: t('picker.newIngredient') });
    expect(document.activeElement).toBe(within(form).getByLabelText(t('ingredientForm.name')));
    await user.keyboard('{Escape}');

    expect(screen.queryByRole('form', { name: t('picker.newIngredient') })).toBeNull();
    expect(document.activeElement).toBe(picker(1));
    expect(writes()).toHaveLength(0);
  });

  it('edits an existing recipe and saves it with one PUT at its version', async () => {
    const { user, reply, writes, oncreated } = await setup(pancakes.id);
    reply(`PUT /catalogue/recipes/${pancakes.id}`, stored);

    expect(screen.getByLabelText<HTMLInputElement>(t('recipe.name')).value).toBe('Pancakes');
    expect((quantity(1) as HTMLInputElement).value).toBe('200');
    expect(
      screen.getByText(
        t('picker.option', { name: 'Eggs', unit: 'each', section: t('shopSections.dairy') })
      )
    ).toBeTruthy();
    await user.clear(quantity(2));
    await user.type(quantity(2), '3');
    await user.click(button(t('recipe.save')));

    expect(writes()).toEqual([
      {
        method: 'PUT',
        path: `/catalogue/recipes/${pancakes.id}`,
        body: {
          name: 'Pancakes',
          servings: 4,
          notes: 'Whisk.',
          lines: [
            { ingredientId: flour.id, quantity: 200 },
            { ingredientId: eggs.id, quantity: 3 }
          ],
          suitability: { vegetarian: 'suits' },
          tags: ['Breakfast'],
          deleted: false,
          version: 1
        }
      }
    ]);
    expect(oncreated).not.toHaveBeenCalled();
    expect(await screen.findByText(t('recipe.saved'))).toBeTruthy();
  });

  it('removes a line', async () => {
    const { user, reply, writes } = await setup(pancakes.id);
    reply('PUT', stored);

    await user.click(button(t('recipe.removeLabel', { n: 1 })));

    expect(lines()).toHaveLength(1);
    expect(screen.queryByText(/^Flour/)).toBeNull();
    await user.click(button(t('recipe.save')));
    expect((writes()[0]?.body as Recipe).lines).toEqual([{ ingredientId: eggs.id, quantity: 2 }]);
  });

  it('changes a line’s ingredient', async () => {
    const { user } = await setup(pancakes.id);

    await user.click(button(t('recipe.changeLabel', { n: 2 })));
    expect(document.activeElement).toBe(picker(2));
    await user.keyboard('milk{ArrowDown}{Enter}');

    expect(within(lines()[1] as HTMLElement).getByText('ml')).toBeTruthy();
  });

  it('allows each ingredient on one line only', async () => {
    const { user, reply, writes } = await setup(pancakes.id);
    reply('PUT', stored);

    await user.click(button(t('recipe.addLine')));
    expect(document.activeElement).toBe(picker(3));
    await user.keyboard('eggs{ArrowDown}{Enter}');

    expect(screen.getByRole('alert').textContent).toBe(
      t('recipe.alreadyUsed', { name: 'Eggs', unit: 'each', n: 2 })
    );
    expect(picker(3)).toBeTruthy();
    expect(document.activeElement).toBe(picker(3));

    await user.click(button(t('recipe.save')));
    expect((writes()[0]?.body as Recipe).lines).toHaveLength(2);
  });

  it('shows a hidden ingredient already on a line, marked hidden', async () => {
    await setup('x', [
      recipe('Pastry', { id: 'x', lines: [{ ingredientId: lard.id, quantity: 50 }] })
    ]);

    expect(within(lines()[0] as HTMLElement).getByText(t('recipe.hiddenIngredient'))).toBeTruthy();
    expect(within(lines()[0] as HTMLElement).getByText(/^Lard/)).toBeTruthy();
  });

  it('describes the notes text box with what they’re for and the markdown help', async () => {
    await setup(pancakes.id);

    const notes = screen.getByLabelText(t('recipe.notes'));
    const ids = (notes.getAttribute('aria-describedby') ?? '').split(' ');
    const described = ids
      .map((id) => document.getElementById(id)?.textContent ?? '')
      .join(' ')
      .replace(/\s+/g, ' ')
      .trim();
    expect(described).toBe(`${t('recipe.notesHelp')} ${t('notes.markdownHelp')}`);
  });

  it('checks the fields before saving, inline', async () => {
    const { user, writes } = await setup('new');

    await user.clear(screen.getByLabelText(t('recipe.servings')));
    await user.type(screen.getByLabelText(t('recipe.servings')), '0');
    await user.click(picker(1));
    await user.keyboard('flour{ArrowDown}{Enter}');
    await user.click(button(t('recipe.save')));

    expect(writes()).toHaveLength(0);
    const name = screen.getByLabelText(t('recipe.name'));
    expect(document.activeElement).toBe(name);
    const described = (field: HTMLElement) =>
      (field.getAttribute('aria-describedby') ?? '')
        .split(' ')
        .map((id) => document.getElementById(id)?.textContent ?? '')
        .join(' ')
        .trim();
    expect(name.getAttribute('aria-invalid')).toBe('true');
    expect(described(name)).toBe(t('recipe.errors.nameRequired'));
    expect(described(screen.getByLabelText(t('recipe.servings')))).toBe(
      t('recipe.errors.servingsRequired')
    );
    expect(quantity(1).getAttribute('aria-invalid')).toBe('true');
    expect(described(quantity(1))).toContain(t('recipe.errors.quantityRequired'));
  });

  it('hides a recipe, and shows it again', async () => {
    const { user, reply, writes } = await setup(pancakes.id);
    reply(`DELETE /catalogue/recipes/${pancakes.id}`, noContent());
    reply(
      'GET /catalogue',
      json(200, { recipes: [{ ...pancakes, deleted: true, version: 2 }], ingredients: [] })
    );
    reply(`PUT /catalogue/recipes/${pancakes.id}`, stored);

    await user.click(button(t('recipe.hide')));
    expect(screen.getByText(t('recipe.hiddenNote'))).toBeTruthy();
    await user.click(button(t('recipe.showAgain')));

    expect(writes().map((w) => w.method)).toEqual(['DELETE', 'PUT']);
    expect(writes()[1]?.body).toMatchObject({ deleted: false, version: 2 });
    expect(screen.queryByText(t('recipe.hiddenNote'))).toBeNull();
    expect(screen.queryByText(t('recipe.changedElsewhere'))).toBeNull();
    expect(document.activeElement).toBe(button(t('recipe.hide')));
  });

  it('blocks Save and Hide while a hide is pending, then saves the old base and conflicts', async () => {
    const { store, user, reply, writes, toasts } = await setup(pancakes.id);
    const theirs = { ...pancakes, notes: 'Theirs.', deleted: true, version: 3 };
    let answer: (response: Response) => void = () => undefined;
    reply(
      `DELETE /catalogue/recipes/${pancakes.id}`,
      new Promise<Response>((resolve) => (answer = resolve))
    );
    reply('GET /catalogue', json(200, { recipes: [theirs], ingredients: [] }));

    await user.type(screen.getByLabelText(t('recipe.notes')), ' Mine.');
    await user.click(button(t('recipe.hide')));
    const save = button(t('recipe.save'));
    const visibility = button(t('recipe.showAgain'));
    expect(save.getAttribute('aria-disabled')).toBe('true');
    expect(visibility.getAttribute('aria-disabled')).toBe('true');
    await user.click(save);
    await user.click(visibility);
    expect(writes().map((w) => w.method)).toEqual(['DELETE']);

    answer(noContent());
    expect(await screen.findByText(t('recipe.changedElsewhere'))).toBeTruthy();
    expect(button(t('recipe.save')).getAttribute('aria-disabled')).toBe('false');

    reply(
      `PUT /catalogue/recipes/${pancakes.id}`,
      apiError(409, 'version-conflict', 'conflict', theirs)
    );
    await user.click(button(t('recipe.save')));
    expect(writes()[1]?.body).toMatchObject({ notes: 'Whisk. Mine.', version: 1 });
    expect(toasts.items[0]?.message).toBe(t('mutate.conflict', { item: 'Pancakes' }));
    expect(store.recipes[0]).toEqual(theirs);
  });

  it('saves an edited draft after hiding, at the version the hide left', async () => {
    const { user, reply, writes, toasts } = await setup(pancakes.id);
    reply(`DELETE /catalogue/recipes/${pancakes.id}`, noContent());
    reply(
      'GET /catalogue',
      json(200, { recipes: [{ ...pancakes, deleted: true, version: 2 }], ingredients: [] })
    );
    reply(`PUT /catalogue/recipes/${pancakes.id}`, stored);

    await user.type(screen.getByLabelText(t('recipe.notes')), ' Mine.');
    await user.click(button(t('recipe.hide')));
    expect(await screen.findByText(t('recipe.hiddenNote'))).toBeTruthy();
    expect(screen.queryByText(t('recipe.changedElsewhere'))).toBeNull();
    await user.click(button(t('recipe.save')));

    expect(writes()[1]?.body).toMatchObject({ notes: 'Whisk. Mine.', deleted: true, version: 2 });
    expect(await screen.findByText(t('recipe.saved'))).toBeTruthy();
    expect(toasts.items).toHaveLength(0);
  });

  it('doesn’t take on someone else’s change that a hide brings back into an edited draft', async () => {
    const { store, user, reply, writes, toasts } = await setup(pancakes.id);
    const theirs = { ...pancakes, servings: 8, notes: 'Theirs.', deleted: true, version: 3 };
    reply(`DELETE /catalogue/recipes/${pancakes.id}`, noContent());
    reply('GET /catalogue', json(200, { recipes: [theirs], ingredients: [] }));

    await user.type(screen.getByLabelText(t('recipe.notes')), ' Mine.');
    await user.click(button(t('recipe.hide')));
    expect(await screen.findByText(t('recipe.changedElsewhere'))).toBeTruthy();
    expect(screen.getByLabelText<HTMLTextAreaElement>(t('recipe.notes')).value).toBe(
      'Whisk. Mine.'
    );

    reply(
      `PUT /catalogue/recipes/${pancakes.id}`,
      apiError(409, 'version-conflict', 'conflict', theirs)
    );
    await user.click(button(t('recipe.save')));
    expect(writes()[1]?.body).toMatchObject({ notes: 'Whisk. Mine.', version: 1 });
    expect(toasts.items[0]?.message).toBe(t('mutate.conflict', { item: 'Pancakes' }));
    expect(store.recipes[0]).toEqual(theirs);
  });

  it('takes on someone else’s change that a hide brings back into an untouched draft', async () => {
    const { user, reply } = await setup(pancakes.id);
    const theirs = { ...pancakes, servings: 8, notes: 'Theirs.', deleted: true, version: 3 };
    reply(`DELETE /catalogue/recipes/${pancakes.id}`, noContent());
    reply('GET /catalogue', json(200, { recipes: [theirs], ingredients: [] }));

    await user.click(button(t('recipe.hide')));

    await vi.waitFor(() =>
      expect(screen.getByLabelText<HTMLTextAreaElement>(t('recipe.notes')).value).toBe('Theirs.')
    );
    expect(screen.getByLabelText<HTMLInputElement>(t('recipe.servings')).value).toBe('8');
    expect(screen.queryByText(t('recipe.changedElsewhere'))).toBeNull();
  });

  it('keeps a stale draft from overwriting someone else’s change, and loads the latest', async () => {
    const { store, user, reply, writes, toasts } = await setup(pancakes.id);
    const theirs = { ...pancakes, servings: 8, notes: 'Their notes.', version: 2 };
    await user.type(screen.getByLabelText(t('recipe.notes')), ' Mine.');

    // A focus refetch brings someone else's edit.
    reply('GET /catalogue', json(200, { recipes: [theirs], ingredients: [flour, eggs] }));
    await store.refresh();
    expect(await screen.findByText(t('recipe.changedElsewhere'))).toBeTruthy();
    expect(screen.getByLabelText<HTMLTextAreaElement>(t('recipe.notes')).value).toBe(
      'Whisk. Mine.'
    );

    reply(
      `PUT /catalogue/recipes/${pancakes.id}`,
      apiError(409, 'version-conflict', 'conflict', theirs)
    );
    await user.click(button(t('recipe.save')));
    expect(writes()[0]?.body).toMatchObject({ notes: 'Whisk. Mine.', version: 1 });
    expect(toasts.items[0]?.message).toBe(t('mutate.conflict', { item: 'Pancakes' }));
    expect(screen.queryByText(t('recipe.saved'))).toBeNull();
    expect(store.recipes[0]).toEqual(theirs);

    await user.click(button(t('recipe.loadLatest')));
    expect(screen.queryByText(t('recipe.changedElsewhere'))).toBeNull();
    expect(screen.getByLabelText<HTMLInputElement>(t('recipe.servings')).value).toBe('8');
    expect(screen.getByLabelText<HTMLTextAreaElement>(t('recipe.notes')).value).toBe(
      'Their notes.'
    );
    expect(document.activeElement).toBe(screen.getByLabelText(t('recipe.name')));

    reply(`PUT /catalogue/recipes/${pancakes.id}`, stored);
    await user.type(screen.getByLabelText(t('recipe.notes')), ' Mine.');
    await user.click(button(t('recipe.save')));
    expect(writes()[1]?.body).toMatchObject({
      servings: 8,
      notes: 'Their notes. Mine.',
      version: 2
    });
    expect(await screen.findByText(t('recipe.saved'))).toBeTruthy();
  });

  it('loads someone else’s change at once when the draft is untouched', async () => {
    const { store, reply } = await setup(pancakes.id);
    const theirs = { ...pancakes, servings: 8, version: 2 };

    reply('GET /catalogue', json(200, { recipes: [theirs], ingredients: [flour, eggs] }));
    await store.refresh();

    await vi.waitFor(() =>
      expect(screen.getByLabelText<HTMLInputElement>(t('recipe.servings')).value).toBe('8')
    );
    expect(screen.queryByText(t('recipe.changedElsewhere'))).toBeNull();
  });

  it('saves twice in a row without conflicting with itself', async () => {
    const { user, reply, writes, toasts } = await setup(pancakes.id);
    reply(`PUT /catalogue/recipes/${pancakes.id}`, stored, stored);

    await user.type(screen.getByLabelText(t('recipe.notes')), ' Once.');
    await user.click(button(t('recipe.save')));
    expect(await screen.findByText(t('recipe.saved'))).toBeTruthy();
    await user.type(screen.getByLabelText(t('recipe.notes')), ' Twice.');
    await user.click(button(t('recipe.save')));

    expect(writes().map((w) => (w.body as { version: number }).version)).toEqual([1, 2]);
    expect(await screen.findByText(t('recipe.saved'))).toBeTruthy();
    expect(toasts.items).toHaveLength(0);
    expect(screen.queryByText(t('recipe.changedElsewhere'))).toBeNull();
  });

  it('says when the recipe doesn’t exist', async () => {
    await setup('0190a0b0-0000-7000-8000-00000000dead');

    expect(screen.getByRole('heading', { name: t('recipe.notFound.heading') })).toBeTruthy();
    expect(screen.getByRole('link', { name: t('recipe.back') }).getAttribute('href')).toBe(
      '/recipes'
    );
  });

  it('starts a new recipe with the name it was given', async () => {
    await setup('new', [pancakes], { name: 'Lasagne' });

    expect(screen.getByLabelText<HTMLInputElement>(t('recipe.name')).value).toBe('Lasagne');
  });

  it('goes back to the meal it was opened from', async () => {
    const meal = '/holidays/h/meals/new?date=2027-01-01';
    await setup('new', [pancakes], { back: meal });

    expect(screen.getByRole('link', { name: t('recipe.backToMeal') }).getAttribute('href')).toBe(
      meal
    );
    expect(screen.queryByRole('link', { name: t('recipe.back') })).toBeNull();
  });

  it('lists the loaded holiday’s meals that use the recipe', async () => {
    const roast = {
      id: '0190a0b0-0000-7000-8000-0000000000c1',
      name: 'Boxing Day pancakes',
      slot: 'breakfast' as const,
      recipeId: pancakes.id,
      mealtimes: [
        {
          id: '0190a0b0-0000-7000-8000-0000000000d1',
          at: '2026-12-26T08:00',
          attendeeIds: [],
          cookIds: [],
          helpYourself: false
        }
      ],
      version: 1,
      ...meta
    };
    const { store: holiday } = await loadedHoliday(facts({ meals: [roast] }));
    await setup(pancakes.id, [pancakes], { holiday });

    const list = screen.getByRole('list', { name: t('recipe.usedIn') });
    expect(
      within(list).getByRole('link', { name: 'Boxing Day pancakes' }).getAttribute('href')
    ).toBe(`/holidays/${holidayId}/meals/${roast.id}`);
  });

  it('has no usage list on a new recipe', async () => {
    const { store: holiday } = await loadedHoliday(facts());
    await setup('new', [pancakes], { holiday });

    expect(screen.queryByRole('heading', { name: t('recipe.usedIn') })).toBeNull();
  });
});

describe('RecipeEditor, suitability', () => {
  const select = (need: 'vegetarian' | 'lactose-intolerant') =>
    within(
      screen.getByRole('group', { name: t('recipe.suitability.legend') })
    ).getByRole<HTMLSelectElement>('combobox', { name: t(`dietaryNeeds.${need}`) });

  it('shows a select per need, from the stored recipe', async () => {
    await setup(pancakes.id);

    expect(select('vegetarian').value).toBe('suits');
    expect(select('lactose-intolerant').value).toBe('');
    expect(
      Array.from(select('vegetarian').options).map((option) => option.textContent?.trim())
    ).toEqual([
      t('recipe.suitability.notSet'),
      t('recipe.suitability.suits'),
      t('recipe.suitability.adaptable'),
      t('recipe.suitability.unsuitable')
    ]);
  });

  it('saves the chosen suitability, leaving out a need that’s not set', async () => {
    const { user, reply, writes } = await setup(pancakes.id);
    reply('PUT', stored);

    await user.selectOptions(select('lactose-intolerant'), 'unsuitable');
    await user.selectOptions(select('vegetarian'), '');
    await user.click(button(t('recipe.save')));

    expect((writes()[0]?.body as Recipe).suitability).toEqual({
      'lactose-intolerant': 'unsuitable'
    });
    expect(await screen.findByText(t('recipe.saved'))).toBeTruthy();
  });

  it('sets a new recipe’s suitability', async () => {
    const { user, reply, writes } = await setup('new');
    reply('PUT', stored);

    await user.type(screen.getByLabelText(t('recipe.name')), 'Toast');
    await user.click(picker(1));
    await user.keyboard('flour{ArrowDown}{Enter}100');
    await user.selectOptions(select('vegetarian'), 'adaptable');
    await user.click(button(t('recipe.save')));

    expect((writes()[0]?.body as Recipe).suitability).toEqual({ vegetarian: 'adaptable' });
  });
});

describe('RecipeEditor, tags', () => {
  const tagInput = () =>
    screen.getByRole<HTMLInputElement>('combobox', { name: t('recipe.tags.input') });
  const chips = () =>
    within(screen.getByRole('list', { name: t('recipe.tags.heading') }))
      .getAllByRole('listitem')
      .map((item) => item.firstChild?.textContent?.trim());
  const suggestions = () => {
    const list = document.getElementById(tagInput().getAttribute('list') ?? '');
    return Array.from(list?.querySelectorAll('option') ?? []).map((option) => option.value);
  };

  it('shows a stored recipe’s tags as chips, each with a remove button', async () => {
    await setup(pancakes.id);

    expect(chips()).toEqual(['Breakfast']);
    expect(button(t('recipe.tags.remove', { tag: 'Breakfast' }))).toBeTruthy();
  });

  it('has no chips list on a recipe without tags', async () => {
    await setup('new');

    expect(screen.queryByRole('list', { name: t('recipe.tags.heading') })).toBeNull();
    expect(tagInput()).toBeTruthy();
  });

  it('adds a tag with Enter, keeping focus in the input', async () => {
    const { user } = await setup(pancakes.id);

    await user.type(tagInput(), '  Quick {Enter}');

    expect(chips()).toEqual(['Breakfast', 'Quick']);
    expect(tagInput().value).toBe('');
    expect(document.activeElement).toBe(tagInput());
  });

  it('adds a tag with the button', async () => {
    const { user } = await setup(pancakes.id);

    await user.type(tagInput(), 'Sweet');
    await user.click(button(t('recipe.tags.add')));

    expect(chips()).toEqual(['Breakfast', 'Sweet']);
  });

  it('removes a tag with the keyboard, then goes back to the input', async () => {
    const { user } = await setup(pancakes.id);

    button(t('recipe.tags.remove', { tag: 'Breakfast' })).focus();
    await user.keyboard('{Enter}');

    expect(screen.queryByRole('list', { name: t('recipe.tags.heading') })).toBeNull();
    expect(document.activeElement).toBe(tagInput());
  });

  it('refuses a repeat ignoring case, saying why', async () => {
    const { user } = await setup(pancakes.id);

    await user.type(tagInput(), 'breakfast{Enter}');

    expect(chips()).toEqual(['Breakfast']);
    expect(screen.getByRole('alert').textContent).toBe(t('recipe.errors.tagAlreadyThere'));
    expect(tagInput().getAttribute('aria-invalid')).toBe('true');
    expect(tagInput().value).toBe('breakfast');
  });

  it('suggests the tags in use, hidden recipes’ too, leaving out the recipe’s own', async () => {
    const toast = recipe('Toast', { tags: ['breakfast', 'Quick'] });
    const ribs = recipe('Ribs', { tags: ['BBQ'], deleted: true });
    await setup(pancakes.id, [pancakes, toast, ribs]);

    expect(suggestions()).toEqual(['BBQ', 'Quick']);
  });

  it('saves the tags, in an in-use spelling', async () => {
    const ribs = recipe('Ribs', { tags: ['BBQ'], deleted: true });
    const { user, reply, writes } = await setup(pancakes.id, [pancakes, ribs]);
    reply('PUT', stored);

    await user.type(tagInput(), 'bbq{Enter}');
    expect(chips()).toEqual(['Breakfast', 'BBQ']);
    await user.click(button(t('recipe.save')));

    expect((writes()[0]?.body as Recipe).tags).toEqual(['Breakfast', 'BBQ']);
    expect(await screen.findByText(t('recipe.saved'))).toBeTruthy();
  });

  it('saves [] for a recipe stored before tags, which reads back with []', async () => {
    const old = recipe('Toast', { tags: [] });
    const { user, reply, writes } = await setup(old.id, [old]);
    reply('PUT', stored);

    await user.type(screen.getByLabelText(t('recipe.notes')), 'Butter.');
    await user.click(button(t('recipe.save')));

    expect((writes()[0]?.body as Recipe).tags).toEqual([]);
  });

  it('disables the input at 10 tags', async () => {
    const tags = Array.from({ length: 9 }, (_, i) => `Tag ${i + 1}`);
    const full = recipe('Feast', { tags });
    const { user } = await setup(full.id, [full]);

    await user.type(tagInput(), 'Tag 10{Enter}');

    expect(chips()).toHaveLength(10);
    expect(tagInput().disabled).toBe(true);
    expect(button(t('recipe.tags.add'))).toHaveProperty('disabled', true);
    expect(screen.getByText(t('recipe.tags.full'))).toBeTruthy();
    expect(document.activeElement).toBe(button(t('recipe.tags.remove', { tag: 'Tag 10' })));
  });
});

describe('RecipeEditor, leaving with unsaved changes', () => {
  const origin = 'http://localhost';
  const recipePath = `/recipes/${pancakes.id}`;
  const elsewhere = '/recipes';
  const leaveDialog = () => screen.queryByRole('dialog', { name: t('unsaved.heading') });
  const nameField = () => screen.getByLabelText<HTMLInputElement>(t('recipe.name'));

  /** Runs the editor's guard on a navigation, as SvelteKit would, and says whether it was cancelled. */
  async function navigate(
    to = elsewhere,
    { from = recipePath, ...more }: { from?: string; type?: BeforeNavigate['type'] } = {}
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

  /** A save whose reply waits until `land` is called. */
  function heldSave(reply: (key: string, ...replies: Promise<Response>[]) => void) {
    let resolve: (response: Response) => void = () => undefined;
    reply(
      'PUT',
      new Promise<Response>((done) => {
        resolve = done;
      })
    );
    return resolve;
  }

  it('lets an untouched recipe go without asking', async () => {
    await setup(pancakes.id);

    expect(await navigate()).toBe(false);
    expect(leaveDialog()).toBeNull();
  });

  it('asks before following a link from an edited recipe, naming it', async () => {
    const { user } = await setup(pancakes.id);
    await user.type(nameField(), '!');

    expect(await navigate()).toBe(true);
    const dialog = leaveDialog() as HTMLElement;
    expect(within(dialog).getByText(t('recipe.leaveMessage'))).toBeTruthy();
    await user.click(within(dialog).getByRole('button', { name: t('unsaved.stay') }));
    expect(nameField().value).toBe('Pancakes!');
  });

  it('doesn’t ask once an edit is undone', async () => {
    const { user } = await setup(pancakes.id);
    await user.type(nameField(), '!');
    await user.type(nameField(), '{Backspace}');

    expect(await navigate()).toBe(false);
  });

  it('doesn’t ask once the edits are saved', async () => {
    const { user, reply } = await setup(pancakes.id);
    reply('PUT', stored);
    await user.type(nameField(), '!');

    await user.click(button(t('recipe.save')));
    await screen.findByText(t('recipe.saved'));

    expect(await navigate()).toBe(false);
  });

  it('doesn’t ask while a save is in flight, unless there are newer edits', async () => {
    const { user, reply } = await setup(pancakes.id);
    heldSave(reply);
    await user.type(nameField(), '!');

    await user.click(button(t('recipe.save')));
    expect(await navigate()).toBe(false);

    await user.type(nameField(), '?');
    expect(await navigate()).toBe(true);
  });

  it('doesn’t ask when a new recipe goes to its own page, even with edits typed during the save', async () => {
    const { user, reply, writes, oncreated } = await setup('new');
    const land = heldSave(reply);
    await user.type(nameField(), 'Crepes');
    await user.click(picker(1));
    await user.keyboard('flour{ArrowDown}{Enter}150');

    await user.click(button(t('recipe.save')));
    await user.type(screen.getByLabelText(t('recipe.notes')), 'Thin.');
    land(stored(writes()[0] as Parameters<typeof stored>[0]));
    await vi.waitFor(() => expect(oncreated).toHaveBeenCalled());

    const to = `/recipes/${String(oncreated.mock.calls[0]?.[0])}`;
    expect(await navigate(to, { from: '/recipes/new', type: 'goto' })).toBe(false);
  });

  it('doesn’t ask when a new recipe goes back to the meal it was made for', async () => {
    const meal = `/holidays/${holidayId}/meals/new?date=2027-01-01`;
    const { user, reply, writes, oncreated } = await setup('new', [pancakes], {
      name: 'Lasagne',
      back: meal
    });
    const land = heldSave(reply);
    await user.click(picker(1));
    await user.keyboard('flour{ArrowDown}{Enter}150');

    await user.click(button(t('recipe.save')));
    await user.type(nameField(), '!');
    land(stored(writes()[0] as Parameters<typeof stored>[0]));
    await vi.waitFor(() => expect(oncreated).toHaveBeenCalled());

    const from = `/recipes/new?name=Lasagne&return=${encodeURIComponent(meal)}`;
    expect(await navigate(`${meal}&recipe=x`, { from, type: 'goto' })).toBe(false);
  });

  it('lets a new recipe with only its starting name go back to the meal without asking', async () => {
    const meal = `/holidays/${holidayId}/meals/new?date=2027-01-01`;
    await setup('new', [pancakes], { name: 'Lasagne', back: meal });

    expect(await navigate(meal, { from: '/recipes/new?name=Lasagne' })).toBe(false);
  });

  it('says “Unsaved changes” by Save while there are edits, clearing it on undo and on save', async () => {
    const { user, reply } = await setup(pancakes.id);
    reply('PUT', stored);
    const unsavedLine = () => screen.queryByText(t('unsaved.status'));
    expect(unsavedLine()).toBeNull();

    await user.type(nameField(), '!');
    expect(unsavedLine()?.getAttribute('role')).toBe('status');
    await user.type(nameField(), '{Backspace}');
    expect(unsavedLine()).toBeNull();

    await user.type(nameField(), '!');
    expect(unsavedLine()).not.toBeNull();
    await user.click(button(t('recipe.save')));
    expect((await screen.findByText(t('recipe.saved'))).getAttribute('role')).toBe('status');
    expect(unsavedLine()).toBeNull();
  });
});
