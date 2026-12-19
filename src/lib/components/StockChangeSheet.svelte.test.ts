import '#lib/test/dialog.js';
import type { BeforeNavigate } from '$app/navigation';
import { render, screen, within } from '@testing-library/svelte';
import userEvent from '@testing-library/user-event';
import { onDestroy, tick } from 'svelte';
import { describe, expect, it, vi } from 'vitest';
import type { Schemas } from '#lib/api/client.js';
import { t } from '#lib/i18n/en.js';
import { ingredient, loadedCatalogue, recipe, stored, uuidV7 } from '#lib/test/catalogue.js';
import {
  apiError,
  facts,
  holidayId,
  loadedHoliday,
  meta,
  type SentRequest
} from '#lib/test/holiday.js';
import type { SheetRequest } from './stock-change-draft.js';
import StockChangeSheet from './StockChangeSheet.svelte';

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

/** Follows a link, as SvelteKit would, and says whether a guard cancelled it. */
async function navigate() {
  const cancel = vi.fn();
  const at = (path: string) => ({
    url: new URL(path, 'http://localhost'),
    params: {},
    route: { id: null }
  });
  for (const guard of navigation.guards)
    guard({
      type: 'link',
      from: at('/holidays/h1/stock'),
      to: at('/holidays/h1/plan'),
      willUnload: false,
      complete: Promise.resolve(),
      cancel
    } as unknown as BeforeNavigate); // Only what the guard reads.
  await tick();
  return cancel.mock.calls.length > 0;
}

const leaveDialog = () => screen.queryByRole('dialog', { name: t('unsaved.heading') });

const beans = ingredient('Beans', 'can');
const rice = ingredient('Rice', 'g');
const now = '2026-12-26T09:41';
const beanStew = recipe('Bean stew', {
  servings: 1,
  lines: [{ ingredientId: beans.id, quantity: 3 }]
});
const ann = {
  id: '0190a0b0-0000-7000-8000-0000000000a1',
  name: 'Ann',
  awayDates: [],
  dietaryNeeds: [],
  note: '',
  version: 1,
  ...meta
};
// Consumes 3 cans of beans at 18:00 on the first day.
const dinner: Schemas['Meal'] = {
  id: '0190a0b0-0000-7000-8000-0000000000c1',
  name: '26 Dec Dinner',
  slot: 'dinner',
  recipeId: beanStew.id,
  mealtimes: [
    {
      id: '0190a0b0-0000-7000-8000-0000000000d1',
      at: '2026-12-26T18:00',
      attendeeIds: [ann.id],
      cookIds: [],
      helpYourself: false
    }
  ],
  version: 1,
  ...meta
};

const change = (
  overrides: Partial<Schemas['ManualStockChange']> = {}
): Schemas['ManualStockChange'] => ({
  id: '0190a0b0-0000-7000-8000-0000000000e1',
  kind: 'add',
  ingredientId: beans.id,
  quantity: 3,
  at: '2026-12-26T08:00',
  version: 4,
  ...meta,
  ...overrides
});

async function setup(
  request: SheetRequest | null,
  stockChanges: Schemas['StockChange'][] = [],
  meals: Schemas['Meal'][] = []
) {
  const holiday = await loadedHoliday(facts({ attendees: [ann], meals, stockChanges }));
  const catalogue = await loadedCatalogue({ recipes: [beanStew], ingredients: [beans, rice] });
  // Something on the page that opened the sheet, to take focus back.
  const opener = document.createElement('button');
  opener.textContent = 'Opener';
  document.body.append(opener);
  opener.focus();
  const view = render(StockChangeSheet, {
    request,
    store: holiday.store,
    catalogue: catalogue.store,
    now: { current: now }
  });
  const user = userEvent.setup();
  const writes = () => holiday.requests.filter((r) => r.method !== 'GET');
  const sheet = () => screen.getByRole('dialog');
  return { ...holiday, catalogue, view, user, opener, writes, sheet };
}

const field = (name: string) => screen.getByLabelText<HTMLInputElement>(name);
const ingredientBox = () => screen.getByRole('combobox', { name: t('stock.sheet.ingredient') });

describe('StockChangeSheet', () => {
  it('is closed without a request', async () => {
    await setup(null);

    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('opens Add at now, starting on the ingredient', async () => {
    const { sheet } = await setup({ mode: 'add' });

    expect(sheet().getAttribute('aria-labelledby')).toBeTruthy();
    expect(screen.getByRole('dialog', { name: t('stock.sheet.addTitle') })).toBeTruthy();
    expect(field(t('stock.sheet.date')).value).toBe('2026-12-26');
    expect(field(t('stock.sheet.time')).value).toBe('09:41');
    await expect.poll(() => document.activeElement).toBe(ingredientBox());
  });

  it('closes on Escape and gives focus back to the opener', async () => {
    const { user, opener } = await setup({ mode: 'add' });
    await expect.poll(() => document.activeElement).toBe(ingredientBox());

    await user.keyboard('{Escape}');

    expect(screen.queryByRole('dialog')).toBeNull();
    expect(document.activeElement).toBe(opener);
  });

  it('closes on Cancel and gives focus back to the opener', async () => {
    const { user, opener } = await setup({ mode: 'remove' });

    await user.click(screen.getByRole('button', { name: t('stock.sheet.cancel') }));

    expect(screen.queryByRole('dialog')).toBeNull();
    expect(document.activeElement).toBe(opener);
  });

  it('opens prefilled with a quantity and note, as unchanged', async () => {
    const { user } = await setup({
      mode: 'remove',
      ingredientId: beans.id,
      quantity: 1.5,
      note: 'Thrown out'
    });

    expect(field(t('stock.sheet.quantity')).value).toBe('1.5');
    expect(field(t('stock.sheet.note')).value).toBe('Thrown out');
    // Nothing typed yet, so Cancel closes without asking.
    await user.click(screen.getByRole('button', { name: t('stock.sheet.cancel') }));
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('shows the unit beside the quantity, and starts there when prefilled', async () => {
    await setup({ mode: 'add', ingredientId: beans.id });

    const quantity = field(t('stock.sheet.quantity'));
    const described = (quantity.getAttribute('aria-describedby') ?? '').split(' ');
    expect(described.map((id) => document.getElementById(id)?.textContent)).toContain('can');
    await expect.poll(() => document.activeElement).toBe(quantity);
  });

  it('adds a change through mutate() and closes', async () => {
    const { user, reply, writes } = await setup({ mode: 'add' });
    reply('PUT', stored);

    await user.type(ingredientBox(), 'Bea');
    await user.click(screen.getByRole('option', { name: /^Beans · can/ }));
    await user.type(field(t('stock.sheet.quantity')), '2');
    await user.type(field(t('stock.sheet.note')), 'Brought from home');
    await user.click(screen.getByRole('button', { name: t('stock.sheet.save') }));

    expect(screen.queryByRole('dialog')).toBeNull();
    await expect.poll(writes).toHaveLength(1);
    const [put] = writes();
    expect(put?.method).toBe('PUT');
    expect(put?.path).toMatch(new RegExp(`^/holidays/${holidayId}/stock-changes/`));
    expect(put?.path.split('/').at(-1)).toMatch(uuidV7);
    expect(put?.body).toEqual({
      kind: 'add',
      ingredientId: beans.id,
      quantity: 2,
      at: now,
      note: 'Brought from home',
      version: 0
    });
  });

  it('doesn’t save without a quantity', async () => {
    const { user, writes } = await setup({ mode: 'add', ingredientId: beans.id });

    await user.click(screen.getByRole('button', { name: t('stock.sheet.save') }));

    expect(screen.getByRole('dialog')).toBeTruthy();
    expect(screen.getByText(t('stock.sheet.errors.quantityRequired'))).toBeTruthy();
    expect(field(t('stock.sheet.quantity')).getAttribute('aria-invalid')).toBe('true');
    expect(writes()).toEqual([]);
  });

  it('shows what’s in stock at the time on Remove, without blocking a bigger removal', async () => {
    const { user, reply, writes } = await setup({ mode: 'remove', ingredientId: beans.id }, [
      change()
    ]);
    reply('PUT', stored);

    expect(screen.getByText(t('stock.sheet.inStock', { quantity: '3', unit: 'can' }))).toBeTruthy();
    expect(screen.queryByText(t('stock.sheet.moreThanStock'))).toBeNull();

    await user.type(field(t('stock.sheet.quantity')), '5');
    expect(screen.getByText(t('stock.sheet.moreThanStock'))).toBeTruthy();

    // Before the add, there was none.
    await user.clear(field(t('stock.sheet.time')));
    await user.type(field(t('stock.sheet.time')), '07:00');
    expect(screen.getByText(t('stock.sheet.inStock', { quantity: '0', unit: 'can' }))).toBeTruthy();

    await user.click(screen.getByRole('button', { name: t('stock.sheet.save') }));
    await expect.poll(writes).toHaveLength(1);
    expect(writes()[0]?.body).toMatchObject({
      kind: 'remove',
      quantity: 5,
      at: '2026-12-26T07:00'
    });
  });

  it('counts a removal before a mealtime at the same time, as the plan does', async () => {
    const { user } = await setup(
      { mode: 'remove', ingredientId: beans.id },
      [change({ quantity: 5 })],
      [dinner]
    );

    await user.clear(field(t('stock.sheet.time')));
    await user.type(field(t('stock.sheet.time')), '18:00');
    await user.type(field(t('stock.sheet.quantity')), '4');

    expect(screen.getByText(t('stock.sheet.inStock', { quantity: '5', unit: 'can' }))).toBeTruthy();
    expect(screen.queryByText(t('stock.sheet.moreThanStock'))).toBeNull();

    // After the meal, 2 are left.
    await user.clear(field(t('stock.sheet.time')));
    await user.type(field(t('stock.sheet.time')), '18:01');
    expect(screen.getByText(t('stock.sheet.inStock', { quantity: '2', unit: 'can' }))).toBeTruthy();
    expect(screen.getByText(t('stock.sheet.moreThanStock'))).toBeTruthy();
  });

  it('creates a new ingredient from Change without saving the change', async () => {
    const { user, reply, writes, catalogue } = await setup(
      { mode: 'edit', changeId: change().id },
      [change()]
    );
    catalogue.reply('PUT', stored);
    reply('PUT', stored);

    await user.click(screen.getByRole('button', { name: t('stock.sheet.changeLabel') }));
    await user.type(ingredientBox(), 'Lentils');
    await user.click(
      screen.getByRole('option', { name: t('picker.create', { query: 'Lentils' }) })
    );
    const form = screen.getByRole('form', { name: t('picker.newIngredient') });
    // Enter in the new ingredient's fields submits only that form.
    await user.type(within(form).getByLabelText(t('ingredientForm.unit')), 'bag{Enter}');

    await expect.poll(() => catalogue.writes()).toHaveLength(1);
    const lentils = catalogue.store.ingredients.find((item) => item.name === 'Lentils');
    expect(lentils).toBeTruthy();
    expect(screen.getByRole('dialog', { name: t('stock.sheet.editAddTitle') })).toBeTruthy();
    expect(writes()).toEqual([]);
    await expect.poll(() => screen.queryByText('Lentils')).toBeTruthy();
    expect(screen.queryByRole('form', { name: t('picker.newIngredient') })).toBeNull();

    await user.click(screen.getByRole('button', { name: t('stock.sheet.save') }));
    await expect.poll(writes).toHaveLength(1);
    expect(writes()[0]?.body).toMatchObject({ ingredientId: lentils?.id, quantity: 3 });
  });

  it('edits a change, keeping its kind and sending the version it was opened at', async () => {
    const removal = change({ kind: 'remove', quantity: 1, at: '2026-12-27T12:30', note: 'Spilt' });
    const { user, reply, writes } = await setup({ mode: 'edit', changeId: removal.id }, [
      change({ id: '0190a0b0-0000-7000-8000-0000000000e0' }),
      removal
    ]);
    reply('PUT', stored);

    expect(screen.getByRole('dialog', { name: t('stock.sheet.editRemoveTitle') })).toBeTruthy();
    expect(field(t('stock.sheet.quantity')).value).toBe('1');
    expect(field(t('stock.sheet.date')).value).toBe('2026-12-27');
    expect(field(t('stock.sheet.time')).value).toBe('12:30');
    expect(field(t('stock.sheet.note')).value).toBe('Spilt');
    // The removal's own amount doesn't count against the stock it's shown.
    expect(screen.getByText(t('stock.sheet.inStock', { quantity: '3', unit: 'can' }))).toBeTruthy();

    await user.clear(field(t('stock.sheet.quantity')));
    await user.type(field(t('stock.sheet.quantity')), '2');
    await user.clear(field(t('stock.sheet.note')));
    await user.click(screen.getByRole('button', { name: t('stock.sheet.save') }));

    await expect.poll(writes).toHaveLength(1);
    expect(writes()[0]).toEqual({
      method: 'PUT',
      path: `/holidays/${holidayId}/stock-changes/${removal.id}`,
      body: {
        kind: 'remove',
        ingredientId: beans.id,
        quantity: 2,
        at: '2026-12-27T12:30',
        note: '',
        version: 4
      }
    });
  });

  it('clears a change’s note at once, before the save comes back', async () => {
    const spilt = change({ note: 'Spilt' });
    const { user, store, reply, writes } = await setup({ mode: 'edit', changeId: spilt.id }, [
      spilt
    ]);
    // The PUT stays in flight.
    reply('PUT', new Promise<Response>(() => undefined));

    await user.clear(field(t('stock.sheet.note')));
    await user.click(screen.getByRole('button', { name: t('stock.sheet.save') }));

    await expect.poll(writes).toHaveLength(1);
    const saved = store.facts?.stockChanges.find((c) => c.id === spilt.id);
    expect(saved?.kind === 'add' || saved?.kind === 'remove' ? saved.note : undefined).toBe('');
  });

  it('describes the note text box with the markdown help', async () => {
    await setup({ mode: 'add' });

    const ids = (field(t('stock.sheet.note')).getAttribute('aria-describedby') ?? '').split(' ');
    expect(ids.map((id) => document.getElementById(id)?.textContent?.trim())).toEqual([
      t('notes.markdownHelp')
    ]);
  });

  it('titles an added change’s edit', async () => {
    await setup({ mode: 'edit', changeId: change().id }, [change()]);

    expect(screen.getByRole('dialog', { name: t('stock.sheet.editAddTitle') })).toBeTruthy();
  });

  it('confirms before deleting a change', async () => {
    const { user, reply, writes } = await setup({ mode: 'edit', changeId: change().id }, [
      change()
    ]);
    reply('DELETE', new Response(null, { status: 204 }));
    const deleteButton = () =>
      within(screen.getByRole('dialog', { name: t('stock.sheet.editAddTitle') })).getByRole(
        'button',
        { name: t('stock.sheet.delete') }
      );

    await user.click(deleteButton());
    const confirm = screen.getByRole('dialog', { name: t('stock.sheet.deleteHeading') });
    await user.click(within(confirm).getByRole('button', { name: t('confirm.cancel') }));
    expect(writes()).toEqual([]);
    expect(screen.getByRole('dialog', { name: t('stock.sheet.editAddTitle') })).toBeTruthy();

    await user.click(deleteButton());
    await user.click(screen.getByRole('button', { name: t('stock.sheet.deleteConfirm') }));

    expect(screen.queryByRole('dialog')).toBeNull();
    await expect.poll(writes).toHaveLength(1);
    expect(writes()[0]).toMatchObject({
      method: 'DELETE',
      path: `/holidays/${holidayId}/stock-changes/${change().id}`
    });
  });

  it('stays closed for a change that doesn’t exist', async () => {
    await setup({ mode: 'edit', changeId: '0190a0b0-0000-7000-8000-0000000000ee' });

    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('has no Delete when adding', async () => {
    await setup({ mode: 'add' });

    expect(screen.queryByRole('button', { name: t('stock.sheet.delete') })).toBeNull();
  });

  describe('reopened while its save is in flight', () => {
    /** Adds 2 cans of beans with the PUT held, then reopens and saves the change as 5. */
    async function addThenEdit(second: (request: SentRequest) => Response) {
      const env = await setup({ mode: 'add', ingredientId: beans.id });
      let respond: (response: Response) => void = () => undefined;
      env.reply('PUT', new Promise<Response>((resolve) => (respond = resolve)), second);
      await env.user.type(field(t('stock.sheet.quantity')), '2');
      await env.user.click(screen.getByRole('button', { name: t('stock.sheet.save') }));
      await expect.poll(env.writes).toHaveLength(1);
      const id = env.store.facts?.stockChanges[0]?.id ?? '';

      await env.view.rerender({ request: { mode: 'edit', changeId: id } });
      await env.user.clear(field(t('stock.sheet.quantity')));
      await env.user.type(field(t('stock.sheet.quantity')), '5');
      await env.user.click(screen.getByRole('button', { name: t('stock.sheet.save') }));
      const [created] = env.writes();
      respond(stored(created as SentRequest));
      await expect.poll(env.writes).toHaveLength(2);
      return { ...env, id };
    }

    it('saves the edit at the version its create left, with no conflict', async () => {
      const { store, toasts, writes, id } = await addThenEdit(stored);

      expect(writes()[1]?.body).toMatchObject({ quantity: 5, version: 1 });
      await expect
        .poll(() => store.facts?.stockChanges.find((c) => c.id === id))
        .toMatchObject({ quantity: 5, version: 2 });
      expect(toasts.items).toEqual([]);
    });

    it('still conflicts when someone else changed it meanwhile', async () => {
      const { store, toasts, writes, id } = await addThenEdit((request) =>
        apiError(
          409,
          'version-conflict',
          'x',
          change({
            id: request.path.split('/').at(-1),
            quantity: 9,
            at: now,
            version: 2,
            updatedBy: 'sub-2'
          })
        )
      );

      expect(writes()[1]?.body).toMatchObject({ quantity: 5, version: 1 });
      await expect
        .poll(() => toasts.items[0]?.message)
        .toBe(t('mutate.conflict', { item: 'Beans' }));
      expect(store.facts?.stockChanges.find((c) => c.id === id)).toMatchObject({ quantity: 9 });
    });
  });

  describe('with unsaved edits', () => {
    const editChange = { mode: 'edit', changeId: change().id } as const;
    const quantity = () => field(t('stock.sheet.quantity'));

    it('asks before a link after an edit', async () => {
      const { user } = await setup(editChange, [change()]);

      await user.type(field(t('stock.sheet.note')), 'From home');

      expect(await navigate()).toBe(true);
      const dialog = leaveDialog() as HTMLElement;
      expect(dialog).not.toBeNull();
      expect(within(dialog).getByText(t('stock.sheet.leaveMessage'))).toBeTruthy();
    });

    it('asks once with an unsaved new ingredient inside, and Leave goes on', async () => {
      const { user } = await setup(editChange, [change()]);
      await user.type(field(t('stock.sheet.note')), 'From home');
      await user.click(screen.getByRole('button', { name: t('stock.sheet.changeLabel') }));
      await user.type(ingredientBox(), 'Lentils');
      await user.click(
        screen.getByRole('option', { name: t('picker.create', { query: 'Lentils' }) })
      );
      const form = screen.getByRole('form', { name: t('picker.newIngredient') });
      await user.type(within(form).getByLabelText(t('ingredientForm.unit')), 'bag');

      expect(await navigate()).toBe(true);
      const dialogs = screen.getAllByRole('dialog', { name: t('unsaved.heading') });
      expect(dialogs).toHaveLength(1);
      await user.click(
        within(dialogs[0] as HTMLElement).getByRole('button', { name: t('unsaved.confirm') })
      );

      expect(navigation.goto).toHaveBeenCalledOnce();
      expect(await navigate()).toBe(false);
      expect(leaveDialog()).toBeNull();
    });

    it('doesn’t ask before a link with no edit', async () => {
      await setup(editChange, [change()]);

      expect(await navigate()).toBe(false);
      expect(leaveDialog()).toBeNull();
    });

    it('doesn’t ask once an edit is undone', async () => {
      const { user } = await setup(editChange, [change()]);

      await user.clear(quantity());
      await user.type(quantity(), '3');
      // Only spaces in the note, which a save doesn't send.
      await user.type(field(t('stock.sheet.note')), '  ');

      expect(await navigate()).toBe(false);
    });

    it('doesn’t ask for a new change’s defaults alone', async () => {
      const { user } = await setup({ mode: 'add', ingredientId: beans.id });

      expect(await navigate()).toBe(false);
      await user.type(quantity(), '2');
      expect(await navigate()).toBe(true);
    });

    it('asks once an ingredient is picked for a new change', async () => {
      const { user } = await setup({ mode: 'remove' });

      expect(await navigate()).toBe(false);
      await user.type(ingredientBox(), 'Bea');
      await user.click(screen.getByRole('option', { name: /^Beans · can/ }));
      expect(await navigate()).toBe(true);
    });

    it('closes on Escape after an edit without asking', async () => {
      const { user } = await setup(editChange, [change()]);
      await user.type(field(t('stock.sheet.note')), 'From home');

      await user.keyboard('{Escape}');

      expect(leaveDialog()).toBeNull();
      expect(screen.queryByRole('dialog')).toBeNull();
      expect(await navigate()).toBe(false);
    });

    it('closes on Cancel after an edit without asking', async () => {
      const { user } = await setup(editChange, [change()]);
      await user.type(field(t('stock.sheet.note')), 'From home');

      await user.click(screen.getByRole('button', { name: t('stock.sheet.cancel') }));

      expect(leaveDialog()).toBeNull();
      expect(screen.queryByRole('dialog')).toBeNull();
      expect(await navigate()).toBe(false);
    });

    it('doesn’t ask before a link after Save', async () => {
      const { user, reply } = await setup(editChange, [change()]);
      reply('PUT', stored);
      await user.type(field(t('stock.sheet.note')), 'From home');

      await user.click(screen.getByRole('button', { name: t('stock.sheet.save') }));

      expect(screen.queryByRole('dialog')).toBeNull();
      expect(await navigate()).toBe(false);
    });

    describe('on Android’s Back, with a new ingredient inside', () => {
      /** The browser's close watcher: Android's Back gesture, with no Escape before it. */
      async function back() {
        const event = new Event('cancel', { cancelable: true });
        screen.getByRole('dialog', { name: t('stock.sheet.editAddTitle') }).dispatchEvent(event);
        await tick();
        return event;
      }
      const newIngredient = () => screen.queryByRole('form', { name: t('picker.newIngredient') });
      const unitField = () =>
        within(newIngredient() as HTMLElement).getByLabelText<HTMLInputElement>(
          t('ingredientForm.unit')
        );

      /** Opens a new ingredient's form, typing its unit when `typed`. */
      async function setupForm({ note = false, typed = true } = {}) {
        const view = await setup(editChange, [change()]);
        if (note) await view.user.type(field(t('stock.sheet.note')), 'From home');
        await view.user.click(screen.getByRole('button', { name: t('stock.sheet.changeLabel') }));
        await view.user.type(ingredientBox(), 'Lentils');
        await view.user.click(
          screen.getByRole('option', { name: t('picker.create', { query: 'Lentils' }) })
        );
        if (typed) await view.user.type(unitField(), 'bag');
        return view;
      }

      it('asks once for the form’s edits alone, and Stay keeps them', async () => {
        const { user } = await setupForm();

        const cancel = await back();

        expect(cancel.defaultPrevented).toBe(true);
        const dialogs = screen.getAllByRole('dialog', { name: t('unsaved.heading') });
        expect(dialogs).toHaveLength(1);
        const dialog = dialogs[0] as HTMLElement;
        expect(within(dialog).getByText(t('ingredientForm.leaveMessage'))).toBeTruthy();
        await user.click(within(dialog).getByRole('button', { name: t('unsaved.stay') }));

        expect(leaveDialog()).toBeNull();
        expect(screen.getByRole('dialog', { name: t('stock.sheet.editAddTitle') })).toBeTruthy();
        expect(unitField().value).toBe('bag');
      });

      it('closes after Leave for the form’s edits', async () => {
        const { user } = await setupForm();

        await back();
        await user.click(
          within(leaveDialog() as HTMLElement).getByRole('button', { name: t('unsaved.confirm') })
        );

        expect(leaveDialog()).toBeNull();
        expect(screen.queryByRole('dialog')).toBeNull();
        expect(navigation.goto).not.toHaveBeenCalled();
      });

      it('asks once, about the change, with both unsaved, and Stay keeps both', async () => {
        const { user } = await setupForm({ note: true });

        await back();

        const dialogs = screen.getAllByRole('dialog', { name: t('unsaved.heading') });
        expect(dialogs).toHaveLength(1);
        const dialog = dialogs[0] as HTMLElement;
        expect(within(dialog).getByText(t('stock.sheet.leaveMessage'))).toBeTruthy();
        await user.click(within(dialog).getByRole('button', { name: t('unsaved.stay') }));

        expect(leaveDialog()).toBeNull();
        expect(field(t('stock.sheet.note')).value).toBe('From home');
        expect(unitField().value).toBe('bag');
      });

      it('closes after Leave with both unsaved', async () => {
        const { user } = await setupForm({ note: true });

        await back();
        await user.click(
          within(leaveDialog() as HTMLElement).getByRole('button', { name: t('unsaved.confirm') })
        );

        expect(leaveDialog()).toBeNull();
        expect(screen.queryByRole('dialog')).toBeNull();
      });

      it('closes at once with neither unsaved', async () => {
        await setupForm({ typed: false });

        await back();

        expect(leaveDialog()).toBeNull();
        expect(screen.queryByRole('dialog')).toBeNull();
      });

      it('keeps an Escape in the form’s question from closing the sheet', async () => {
        const { user } = await setupForm();

        await back();
        within(leaveDialog() as HTMLElement)
          .getByRole('button', { name: t('unsaved.stay') })
          .focus();
        await user.keyboard('{Escape}');

        expect(screen.getByRole('dialog', { name: t('stock.sheet.editAddTitle') })).toBeTruthy();
        expect(unitField().value).toBe('bag');
      });

      it.each([
        ['the form’s edits', { note: false }],
        ['both unsaved', { note: true }]
      ])('closes on Escape at once with %s', async (_, options) => {
        const { user } = await setupForm(options);
        field(t('stock.sheet.note')).focus();

        await user.keyboard('{Escape}');

        expect(leaveDialog()).toBeNull();
        expect(screen.queryByRole('dialog')).toBeNull();
      });
    });
  });
});
