import '#lib/test/dialog.js';
import type { BeforeNavigate } from '$app/navigation';
import { fireEvent, render, screen, within } from '@testing-library/svelte';
import userEvent from '@testing-library/user-event';
import { onDestroy, tick } from 'svelte';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { t } from '#lib/i18n/en.js';
import type { Ingredient } from '#lib/stores/catalogue.svelte.js';
import { ingredient, loadedCatalogue, stored } from '#lib/test/catalogue.js';
import type { IngredientFields } from './ingredient-fields.js';
import IngredientForm from './IngredientForm.svelte';
import IngredientList from './IngredientList.svelte';
import IngredientPicker from './IngredientPicker.svelte';

/** The navigation hooks of the leave guards rendered now, and where a guard sends the user. */
const navigation = vi.hoisted(() => ({
  guards: new Set<(navigation: BeforeNavigate) => void>(),
  goto: vi.fn(() => Promise.resolve())
}));
vi.mock('$app/navigation', () => ({
  beforeNavigate: (guard: (navigation: BeforeNavigate) => void) => {
    navigation.guards.add(guard);
    onDestroy(() => navigation.guards.delete(guard));
  },
  goto: navigation.goto
}));
beforeEach(() => {
  navigation.goto.mockClear();
});

/** Follows a link to another page, as SvelteKit would, and says whether a guard cancelled it. */
async function navigate() {
  const cancel = vi.fn();
  const at = (pathname: string) => ({
    url: new URL(pathname, 'http://localhost'),
    params: {},
    route: { id: null }
  });
  for (const guard of navigation.guards)
    guard({
      type: 'link',
      from: at('/ingredients'),
      to: at('/recipes'),
      willUnload: false,
      complete: Promise.resolve(),
      cancel
    } as unknown as BeforeNavigate); // Only what the guard reads.
  await tick();
  return cancel.mock.calls.length > 0;
}
const leaveDialog = () => screen.queryByRole('dialog', { name: t('unsaved.heading') });

const sugar = ingredient('Sugar', 'g', { shopSection: 'pantry' });
const nameField = () => screen.getByLabelText<HTMLInputElement>(t('ingredientForm.name'));
const unitField = () => screen.getByLabelText<HTMLInputElement>(t('ingredientForm.unit'));
const sectionField = () =>
  screen.getByLabelText<HTMLSelectElement>(t('ingredientForm.shopSection'));

async function setup(
  props: { initial?: IngredientFields; purpose?: 'pick' | 'add' | 'edit'; another?: boolean } = {}
) {
  const env = await loadedCatalogue({ ingredients: [sugar] });
  const onsave = vi.fn<(fields: IngredientFields) => Promise<void>>(() => Promise.resolve());
  const onsaveandadd = vi.fn<(fields: IngredientFields) => Promise<void>>(() => Promise.resolve());
  const oncancel = vi.fn();
  render(IngredientForm, {
    store: env.store,
    purpose: props.purpose ?? 'edit',
    label: 'Ingredient',
    initial: props.initial ?? { name: 'Sugar', unit: 'g', shopSection: 'pantry' },
    exceptId: sugar.id,
    onsave,
    onsaveandadd: props.another ? onsaveandadd : undefined,
    oncancel
  });
  return { ...env, onsave, onsaveandadd, oncancel, user: userEvent.setup() };
}

describe('IngredientForm, leaving with unsaved changes', () => {
  it('asks before a link takes an edited name away', async () => {
    const { user } = await setup();

    await user.type(nameField(), ' syrup');

    expect(await navigate()).toBe(true);
    expect(leaveDialog()?.textContent).toContain(t('ingredientForm.leaveMessage'));
  });

  it('asks for an edited unit or shop section too', async () => {
    const { user } = await setup();

    await user.type(unitField(), 'g');
    expect(await navigate()).toBe(true);

    await user.click(screen.getByRole('button', { name: t('unsaved.stay') }));
    await user.type(unitField(), '{Backspace}');
    await user.selectOptions(sectionField(), t('shopSections.dairy'));
    expect(await navigate()).toBe(true);
  });

  it('doesn’t ask unchanged, changed back, or with only spaces added', async () => {
    const { user } = await setup();

    expect(await navigate()).toBe(false);

    await user.type(nameField(), 'y{Backspace}  ');
    await user.selectOptions(sectionField(), t('shopSections.dairy'));
    await user.selectOptions(sectionField(), t('shopSections.pantry'));
    expect(await navigate()).toBe(false);
    expect(leaveDialog()).toBeNull();
  });

  it('takes a new ingredient’s prefilled name as where it started', async () => {
    const { user } = await setup({
      purpose: 'pick',
      initial: { name: 'Zaatar', unit: '', shopSection: 'other' }
    });

    expect(await navigate()).toBe(false);

    await user.type(unitField(), 'g');
    expect(await navigate()).toBe(true);
  });

  it('cancels with Escape or Cancel without asking', async () => {
    const { user, oncancel } = await setup();

    await user.type(nameField(), ' syrup{Escape}');
    expect(oncancel).toHaveBeenCalledTimes(1);
    expect(leaveDialog()).toBeNull();

    await user.click(screen.getByRole('button', { name: t('ingredientForm.cancel') }));
    expect(oncancel).toHaveBeenCalledTimes(2);
    expect(leaveDialog()).toBeNull();
  });

  it('doesn’t cancel the form on an Escape in the question', async () => {
    const { user, oncancel } = await setup();
    await user.type(nameField(), ' syrup');
    expect(await navigate()).toBe(true);
    const dialog = leaveDialog();
    if (!dialog) throw new Error('no question');

    const outer = vi.fn();
    document.body.addEventListener('keydown', outer);
    await fireEvent.keyDown(within(dialog).getByRole('button', { name: t('unsaved.stay') }), {
      key: 'Escape'
    });
    document.body.removeEventListener('keydown', outer);

    expect(oncancel).not.toHaveBeenCalled();
    // Nor does it reach a sheet the form is in.
    expect(outer).not.toHaveBeenCalled();
  });

  it('doesn’t ask after saving and adding another, with the unit and section kept', async () => {
    const { user, onsaveandadd } = await setup({
      purpose: 'add',
      another: true,
      initial: { name: '', unit: '', shopSection: 'other' }
    });

    await user.type(nameField(), 'Flour');
    await user.type(unitField(), 'kg');
    await user.selectOptions(sectionField(), t('shopSections.pantry'));
    await user.click(screen.getByRole('button', { name: t('ingredientForm.saveAndAdd') }));

    expect(onsaveandadd).toHaveBeenCalledTimes(1);
    expect(await navigate()).toBe(false);

    await user.type(nameField(), 'Rice');
    expect(await navigate()).toBe(true);
  });
});

describe('IngredientForm in the ingredients list', () => {
  async function setupList() {
    const env = await loadedCatalogue({ ingredients: [sugar] });
    render(IngredientList, { store: env.store, common: [] });
    return { ...env, user: userEvent.setup() };
  }
  const button = (name: string) => screen.getByRole('button', { name });

  it('asks while the add form has a name typed, and not once it’s saved', async () => {
    const { user, reply } = await setupList();
    reply('PUT', stored);

    await user.click(button(t('ingredients.add')));
    expect(await navigate()).toBe(false);
    await user.type(nameField(), 'Flour');
    await user.type(unitField(), 'kg');
    expect(await navigate()).toBe(true);

    await user.click(button(t('unsaved.stay')));
    await user.click(button(t('ingredientForm.save')));
    expect(screen.queryByRole('form')).toBeNull();
    expect(await navigate()).toBe(false);
  });

  it('asks while the edit form has edits, and not once it’s cancelled or saved', async () => {
    const { user, reply } = await setupList();
    reply('PUT', stored);
    const edit = () => button(t('ingredients.editLabel', { name: 'Sugar', unit: 'g' }));

    await user.click(edit());
    expect(await navigate()).toBe(false);
    await user.type(unitField(), 'g{Escape}');
    expect(leaveDialog()).toBeNull();
    expect(await navigate()).toBe(false);

    await user.click(edit());
    await user.type(nameField(), ' syrup');
    expect(await navigate()).toBe(true);
    await user.click(button(t('unsaved.stay')));
    await user.click(button(t('ingredientForm.cancel')));
    expect(await navigate()).toBe(false);

    await user.click(edit());
    await user.type(nameField(), ' syrup{Enter}');
    expect(screen.queryByRole('form')).toBeNull();
    expect(await navigate()).toBe(false);
  });
});

describe('IngredientForm in the ingredient picker', () => {
  it('asks only once the new ingredient is changed from the name typed, and not once created', async () => {
    const env = await loadedCatalogue({ ingredients: [sugar] });
    const onselect = vi.fn<(ingredient: Ingredient) => void>();
    render(IngredientPicker, { store: env.store, common: [], label: 'Ingredient', onselect });
    env.reply('PUT', stored);
    const user = userEvent.setup();

    await user.type(screen.getByRole('combobox', { name: 'Ingredient' }), 'Zaatar');
    await user.click(screen.getByRole('option', { name: t('picker.create', { query: 'Zaatar' }) }));
    expect(nameField().value).toBe('Zaatar');
    expect(await navigate()).toBe(false);

    await user.type(unitField(), 'g');
    expect(await navigate()).toBe(true);

    await user.click(screen.getByRole('button', { name: t('unsaved.stay') }));
    await user.type(unitField(), '{Enter}');
    expect(onselect).toHaveBeenCalledTimes(1);
    expect(await navigate()).toBe(false);
  });
});

describe('IngredientForm’s keep time', () => {
  const keepsField = () => screen.getByLabelText<HTMLInputElement>(t('ingredientForm.keepsDays'));
  const save = () => screen.getByRole('button', { name: t('ingredientForm.save') });
  const milk = { name: 'Milk', unit: 'l', shopSection: 'chilled' } as const;

  it('describes the number field with its unit and hint', async () => {
    await setup({ purpose: 'add', initial: milk });
    const field = keepsField();
    expect(field.type).toBe('number');
    const described = (field.getAttribute('aria-describedby') ?? '')
      .split(' ')
      .map((id) => document.getElementById(id)?.textContent?.trim());
    expect(described).toEqual([
      t('ingredientForm.keepsDaysUnit'),
      t('ingredientForm.keepsDaysHint')
    ]);
  });

  it('saves a blank keep time as none', async () => {
    const { user, onsave } = await setup({ purpose: 'add', initial: milk });
    await user.click(save());
    expect(onsave).toHaveBeenCalledWith(milk);
    expect(onsave.mock.calls[0]?.[0]).not.toHaveProperty('keepsDays');
  });

  it.each([0, 3])('saves a keep time of %i days', async (days) => {
    const { user, onsave } = await setup({ purpose: 'add', initial: milk });
    await user.type(keepsField(), String(days));
    await user.click(save());
    expect(onsave).toHaveBeenCalledWith({ ...milk, keepsDays: days });
  });

  it.each([
    ['1.5', 'keepsDaysWhole'],
    ['-1', 'keepsDaysRange'],
    ['366', 'keepsDaysRange']
  ] as const)('refuses %s days with a message', async (typed, error) => {
    const { user, onsave } = await setup({ purpose: 'add', initial: milk });
    await user.type(keepsField(), typed);
    await user.click(save());

    expect(onsave).not.toHaveBeenCalled();
    const message = screen.getByText(t(`ingredientForm.errors.${error}`));
    expect(keepsField().getAttribute('aria-invalid')).toBe('true');
    expect(keepsField().getAttribute('aria-describedby')?.split(' ')).toContain(message.id);
    expect(document.activeElement).toBe(keepsField());
  });

  it.each(['abc', '1e'])(
    'refuses junk such as %s, which the field reads as blank',
    async (typed) => {
      const { user, onsave } = await setup({ purpose: 'add', initial: milk });
      // jsdom can't produce bad input, so the field says it has some, as a browser would.
      Object.defineProperty(keepsField(), 'validity', {
        configurable: true,
        get: () => ({ badInput: true })
      });
      await user.type(keepsField(), typed);
      // Nor does user-event send an input event for letters there, as a browser does.
      await fireEvent.input(keepsField());
      expect(await navigate()).toBe(true);
      await user.click(screen.getByRole('button', { name: t('unsaved.stay') }));
      await user.click(save());

      expect(onsave).not.toHaveBeenCalled();
      expect(screen.getByText(t('ingredientForm.errors.keepsDaysWhole'))).toBeTruthy();
      expect(keepsField().getAttribute('aria-invalid')).toBe('true');
      expect(document.activeElement).toBe(keepsField());
    }
  );

  it('prefills an existing keep time and keeps it when saving other changes', async () => {
    const { user, onsave } = await setup({ initial: { ...milk, keepsDays: 4 } });
    expect(keepsField().value).toBe('4');
    await user.type(nameField(), ' (full cream)');
    await user.click(save());
    expect(onsave).toHaveBeenCalledWith({ ...milk, name: 'Milk (full cream)', keepsDays: 4 });
  });

  it('clears an existing keep time when emptied', async () => {
    const { user, onsave } = await setup({ initial: { ...milk, keepsDays: 4 } });
    await user.clear(keepsField());
    await user.click(save());
    expect(onsave.mock.calls[0]?.[0]).toEqual(milk);
    expect(onsave.mock.calls[0]?.[0]).not.toHaveProperty('keepsDays');
  });

  it('asks before leaving with a changed keep time, and not when changed back', async () => {
    const { user } = await setup({ initial: { ...milk, keepsDays: 4 } });
    expect(await navigate()).toBe(false);

    await user.clear(keepsField());
    expect(await navigate()).toBe(true);

    await user.click(screen.getByRole('button', { name: t('unsaved.stay') }));
    await user.type(keepsField(), '4');
    expect(await navigate()).toBe(false);

    await user.type(keepsField(), '0');
    expect(await navigate()).toBe(true);
  });

  it('keeps an edited ingredient’s keep time in the ingredients list’s PUT, and sends a change', async () => {
    const yoghurt = ingredient('Yoghurt', 'g', { shopSection: 'chilled', keepsDays: 5 });
    const env = await loadedCatalogue({ ingredients: [yoghurt] });
    render(IngredientList, { store: env.store, common: [] });
    env.reply('PUT', stored);
    env.reply('PUT', stored);
    const user = userEvent.setup();
    const edit = () =>
      screen.getByRole('button', {
        name: t('ingredients.editLabel', { name: yoghurt.name, unit: yoghurt.unit })
      });

    await user.click(edit());
    expect(keepsField().value).toBe('5');
    await user.type(unitField(), '{Backspace}kg{Enter}');
    expect(env.writes()[0]?.body).toMatchObject({ unit: 'kg', keepsDays: 5 });

    await user.click(
      screen.getByRole('button', {
        name: t('ingredients.editLabel', { name: yoghurt.name, unit: 'kg' })
      })
    );
    await user.clear(keepsField());
    await user.type(keepsField(), '7{Enter}');
    expect(env.writes()[1]?.body).toMatchObject({ unit: 'kg', keepsDays: 7 });
  });
});
