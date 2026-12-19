import '#lib/test/dialog.js';
import { render, screen, within } from '@testing-library/svelte';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import type { Schemas } from '#lib/api/client.js';
import { t } from '#lib/i18n/en.js';
import { PlanStore } from '#lib/stores/plan.svelte.js';
import { ingredient, loadedCatalogue, recipe } from '#lib/test/catalogue.js';
import { facts, holidayId, loadedHoliday, meta } from '#lib/test/holiday.js';
import StockHistory from './StockHistory.svelte';

const beans = ingredient('Beans', 'can');
const salt = ingredient('Salt', 'g');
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
const meal = (id: string, name: string, at: string): Schemas['Meal'] => ({
  id,
  name,
  slot: 'dinner',
  recipeId: beanStew.id,
  mealtimes: [
    {
      id: `${id.slice(0, -2)}d${id.slice(-1)}`,
      at,
      attendeeIds: [ann.id],
      cookIds: [],
      helpYourself: false
    }
  ],
  version: 1,
  ...meta
});
const firstDinner = meal(
  '0190a0b0-0000-7000-8000-0000000000c1',
  'First dinner',
  '2026-12-26T18:30'
);
const laterDinner = meal(
  '0190a0b0-0000-7000-8000-0000000000c2',
  'Later dinner',
  '2026-12-28T18:30'
);
const brought: Schemas['StockChange'] = {
  id: '0190a0b0-0000-7000-8000-0000000000e1',
  kind: 'add',
  ingredientId: beans.id,
  quantity: 5,
  at: '2026-12-26T08:00',
  note: 'Brought from home',
  version: 2,
  ...meta
};
const spilt: Schemas['StockChange'] = {
  ...brought,
  id: '0190a0b0-0000-7000-8000-0000000000e2',
  kind: 'remove',
  quantity: 1,
  at: '2026-12-27T09:15',
  note: undefined
};
const bigShop: Schemas['ShoppingTrip'] = {
  id: '0190a0b0-0000-7000-8000-0000000000f1',
  name: 'Big shop',
  at: '2026-12-28T10:00',
  sections: ['pantry'],
  status: 'planned',
  version: 1,
  ...meta
};

async function setup(
  options: {
    stockChanges?: Schemas['StockChange'][];
    trips?: Schemas['ShoppingTrip'][];
    change?: string | null;
    id?: string;
    meals?: Schemas['Meal'][];
  } = {}
) {
  const holiday = await loadedHoliday(
    facts({
      attendees: [ann],
      meals: options.meals ?? [firstDinner, laterDinner],
      stockChanges: options.stockChanges ?? [brought, spilt],
      trips: options.trips ?? []
    })
  );
  const catalogue = await loadedCatalogue({ recipes: [beanStew], ingredients: [beans, salt] });
  const now = { current: '2026-12-27T12:00' };
  const plan = new PlanStore({ holiday: holiday.store, catalogue: catalogue.store, now });
  const onchangeshown = vi.fn();
  render(StockHistory, {
    ingredientId: options.id ?? beans.id,
    store: holiday.store,
    catalogue: catalogue.store,
    plan,
    now,
    change: options.change ?? null,
    onchangeshown
  });
  return { ...holiday, onchangeshown, user: userEvent.setup() };
}

const items = () =>
  within(screen.getByRole('list', { name: t('stock.history.caption') })).getAllByRole('listitem');
const text = (element: HTMLElement) => element.textContent?.replace(/\s+/g, ' ').trim() ?? '';

describe('StockHistory', () => {
  it('names the ingredient, its stock now, and links back', async () => {
    await setup();

    expect(
      screen.getByRole('heading', {
        level: 1,
        name: t('stock.history.heading', { ingredient: 'Beans' })
      })
    ).toBeTruthy();
    // 5 brought, 3 eaten, 1 spilt.
    expect(
      screen.getByText(t('stock.history.nowBalance', { quantity: '1', unit: 'can' }))
    ).toBeTruthy();
    expect(screen.getByRole('link', { name: t('stock.history.back') }).getAttribute('href')).toBe(
      `/holidays/${holidayId}/stock`
    );
  });

  it('lists every entry in order, with the Now marker between past and upcoming', async () => {
    await setup();

    const rows = items().map(text);
    expect(rows).toHaveLength(5);
    expect(rows[0]).toContain(t('stock.at', { day: 'Sat 26 Dec', time: '08:00' }));
    expect(rows[0]).toContain(t('stock.history.added'));
    expect(rows[0]).toContain('+5 can');
    expect(rows[0]).toContain(t('stock.history.balance', { quantity: '5', unit: 'can' }));
    expect(rows[0]).toContain('Brought from home');
    expect(rows[1]).toContain('First dinner');
    expect(rows[1]).toContain('−3 can');
    expect(rows[1]).toContain(t('stock.history.balance', { quantity: '2', unit: 'can' }));
    expect(rows[2]).toContain(t('stock.history.removed'));
    expect(rows[2]).toContain('−1 can');
    expect(rows[2]).toContain(t('stock.history.balance', { quantity: '1', unit: 'can' }));
    expect(rows[3]).toBe(t('stock.history.now'));
    // Short: it takes the 1 left, so the change is −1 and the balance 0.
    expect(rows[4]).toContain('Later dinner');
    expect(rows[4]).toContain('−1 can');
    expect(rows[4]).toContain(t('stock.history.balance', { quantity: '0', unit: 'can' }));
  });

  it('formats a change’s markdown note, with display-only tick-boxes', async () => {
    await setup({
      stockChanges: [
        { ...brought, note: 'From home:\n\n- *dried* beans\n- [x] checked tins\n- [ ] labelled' }
      ]
    });

    const note = screen.getByText('dried').closest<HTMLElement>('.note');
    expect(note).not.toBeNull();
    const inNote = within(note as HTMLElement);
    expect(screen.getByText('dried').tagName).toBe('EM');
    expect(inNote.getByRole('list')).toBeTruthy();
    expect(inNote.getAllByRole('listitem')).toHaveLength(3);
    const checked = inNote.getByRole<HTMLInputElement>('checkbox', { name: 'checked tins' });
    const labelled = inNote.getByRole<HTMLInputElement>('checkbox', { name: 'labelled' });
    expect(checked.disabled).toBe(true);
    expect(checked.checked).toBe(true);
    expect(labelled.disabled).toBe(true);
    expect(labelled.checked).toBe(false);
  });

  it('shows HTML in a change’s note as text', async () => {
    await setup({ stockChanges: [{ ...brought, note: 'Hi <img src=x onerror=alert(1)>' }] });

    const note = screen.getByText(/onerror/).closest<HTMLElement>('.note');
    expect(note?.querySelector('img')).toBeNull();
    expect(note?.textContent).toContain('<img src=x onerror=alert(1)>');
    expect(document.querySelector('img')).toBeNull();
  });

  it('links a meal’s entry to its editor', async () => {
    await setup();

    expect(screen.getByRole('link', { name: 'First dinner' }).getAttribute('href')).toBe(
      `/holidays/${holidayId}/meals/${firstDinner.id}`
    );
  });

  it('opens a manual entry in the edit sheet', async () => {
    const { user } = await setup();

    await user.click(within(items()[2] as HTMLElement).getByRole('button'));

    expect(screen.getByRole('dialog', { name: t('stock.sheet.editRemoveTitle') })).toBeTruthy();
    expect(screen.getByLabelText<HTMLInputElement>(t('stock.sheet.quantity')).value).toBe('1');
  });

  it('prefills Add and Remove with the ingredient', async () => {
    const { user } = await setup();

    await user.click(screen.getByRole('button', { name: t('stock.removeLabel') }));

    const sheet = screen.getByRole('dialog', { name: t('stock.sheet.removeTitle') });
    expect(within(sheet).getByText('Beans')).toBeTruthy();
    expect(screen.getByText(t('stock.sheet.inStock', { quantity: '1', unit: 'can' }))).toBeTruthy();
  });

  it('opens the change named in the query', async () => {
    const { onchangeshown } = await setup({ change: brought.id });

    expect(screen.getByRole('dialog', { name: t('stock.sheet.editAddTitle') })).toBeTruthy();
    expect(onchangeshown).toHaveBeenCalledOnce();
  });

  it('ignores an unknown change in the query', async () => {
    const { onchangeshown } = await setup({ change: '0190a0b0-0000-7000-8000-0000000000ee' });

    expect(screen.queryByRole('dialog')).toBeNull();
    expect(onchangeshown).toHaveBeenCalledOnce();
  });

  it('leaves a not getting change out, and ignores it in the query', async () => {
    const mark: Schemas['StockChange'] = {
      id: '0190a0b0-0000-7000-8000-000000000a01',
      kind: 'notGetting',
      tripId: bigShop.id,
      ingredientId: beans.id,
      version: 1,
      ...meta
    };
    const { onchangeshown } = await setup({
      stockChanges: [brought, spilt, mark],
      change: mark.id
    });

    expect(items()).toHaveLength(5);
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(onchangeshown).toHaveBeenCalledOnce();
  });

  it('ignores a purchase in the query, and clears it', async () => {
    const bought: Schemas['StockChange'] = {
      id: '0190a0b0-0000-7000-8000-0000000000e3',
      kind: 'purchase',
      tripId: bigShop.id,
      ingredientId: beans.id,
      quantity: 2,
      version: 1,
      ...meta
    };
    const { onchangeshown } = await setup({
      stockChanges: [brought, bought],
      trips: [bigShop],
      change: bought.id
    });

    expect(screen.queryByRole('dialog')).toBeNull();
    expect(onchangeshown).toHaveBeenCalledOnce();
  });

  it('names a planned trip’s entry, links it to the trip page, with its change and balance', async () => {
    await setup({ trips: [bigShop] });

    const rows = items().map(text);
    // 1 left after the spill; Big shop buys the 2 more that Later dinner needs.
    expect(rows[4]).toContain(t('stock.at', { day: 'Mon 28 Dec', time: '10:00' }));
    expect(rows[4]).toContain(t('stock.history.plannedTrip', { trip: 'Big shop' }));
    expect(rows[4]).toContain('+2 can');
    expect(rows[4]).toContain(t('stock.history.balance', { quantity: '3', unit: 'can' }));
    expect(rows[5]).toContain('Later dinner');
    expect(rows[5]).toContain('−3 can');
    expect(screen.getByRole('link', { name: 'Big shop (planned)' }).getAttribute('href')).toBe(
      `/holidays/${holidayId}/trips/${bigShop.id}`
    );
  });

  it('says when nothing has touched the ingredient', async () => {
    await setup({ id: salt.id });

    expect(screen.getByText(t('stock.history.empty'))).toBeTruthy();
    expect(screen.queryByRole('list', { name: t('stock.history.caption') })).toBeNull();
  });

  it('says when the ingredient doesn’t exist', async () => {
    await setup({ id: '0190a0b0-0000-7000-8000-00000000ffff' });

    expect(screen.getByText(t('stock.history.notFound'))).toBeTruthy();
  });
});

describe('StockHistory, nameless meals', () => {
  it('names a nameless meal’s entry by its recipe, linking to its editor', async () => {
    await setup({ meals: [{ ...firstDinner, name: '' }, laterDinner] });

    expect(screen.getByRole('link', { name: 'Bean stew' }).getAttribute('href')).toBe(
      `/holidays/${holidayId}/meals/${firstDinner.id}`
    );
    expect(screen.getByRole('link', { name: 'Later dinner' })).toBeTruthy();
  });
});
