import '#lib/test/dialog.js';
import { render, screen, within } from '@testing-library/svelte';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import type { Schemas } from '#lib/api/client.js';
import { t } from '#lib/i18n/en.js';
import { PlanStore } from '#lib/stores/plan.svelte.js';
import { ingredient, loadedCatalogue, recipe } from '#lib/test/catalogue.js';
import { facts, holidayId, loadedHoliday, meta } from '#lib/test/holiday.js';
import StockNow from './StockNow.svelte';

const beans = ingredient('Beans', 'can', { shopSection: 'pantry' });
const milk = ingredient('Milk', 'l', { shopSection: 'dairy' });
const beanStew = recipe('Bean stew', {
  servings: 1,
  lines: [{ ingredientId: beans.id, quantity: 3 }]
});
const cerealBox = ingredient('Cereal', 'box', { shopSection: 'pantry' });
const cerealKg = ingredient('Cereal', 'kg', { shopSection: 'pantry' });
const mixedCereal = recipe('Mixed cereal', {
  servings: 1,
  lines: [
    { ingredientId: cerealBox.id, quantity: 1 },
    { ingredientId: cerealKg.id, quantity: 0.5 }
  ]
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
const dinner: Schemas['Meal'] = {
  id: '0190a0b0-0000-7000-8000-0000000000c1',
  name: '3 Jan Dinner',
  slot: 'dinner',
  recipeId: beanStew.id,
  mealtimes: [
    {
      id: '0190a0b0-0000-7000-8000-0000000000d1',
      at: '2027-01-03T18:30',
      attendeeIds: [ann.id],
      cookIds: [],
      helpYourself: false
    }
  ],
  version: 1,
  ...meta
};
const breakfast: Schemas['Meal'] = {
  id: '0190a0b0-0000-7000-8000-0000000000c2',
  name: '3 Jan Breakfast',
  slot: 'breakfast',
  recipeId: mixedCereal.id,
  mealtimes: [
    {
      id: '0190a0b0-0000-7000-8000-0000000000d2',
      at: '2027-01-03T08:00',
      attendeeIds: [ann.id],
      cookIds: [],
      helpYourself: false
    }
  ],
  version: 1,
  ...meta
};
const add = (
  ingredientId: string,
  quantity: number,
  id = '0190a0b0-0000-7000-8000-0000000000e1'
): Schemas['StockChange'] => ({
  id,
  kind: 'add',
  ingredientId,
  quantity,
  at: '2026-12-26T08:00',
  version: 1,
  ...meta
});

async function setup(
  stockChanges: Schemas['StockChange'][],
  meals: Schemas['Meal'][] = [],
  change: string | null = null
) {
  const holiday = await loadedHoliday(facts({ attendees: [ann], meals, stockChanges }));
  const catalogue = await loadedCatalogue({
    recipes: [beanStew, mixedCereal],
    ingredients: [beans, milk, cerealBox, cerealKg]
  });
  const now = { current: '2026-12-27T12:00' };
  const plan = new PlanStore({ holiday: holiday.store, catalogue: catalogue.store, now });
  const onchangeshown = vi.fn();
  render(StockNow, {
    store: holiday.store,
    catalogue: catalogue.store,
    plan,
    now,
    change,
    onchangeshown
  });
  return { ...holiday, onchangeshown, user: userEvent.setup() };
}

describe('StockNow', () => {
  it('says when there’s nothing to show', async () => {
    await setup([]);

    expect(screen.getByText(t('stock.empty'))).toBeTruthy();
  });

  it('lists stock by section, each row linking to its history', async () => {
    await setup([add(beans.id, 2), add(milk.id, 1.5, '0190a0b0-0000-7000-8000-0000000000e2')]);

    const sections = screen.getAllByRole('region');
    expect(sections.map((section) => within(section).getByRole('heading').textContent)).toEqual([
      t('shopSections.dairy'),
      t('shopSections.pantry')
    ]);
    const beansLink = within(sections[1] as HTMLElement).getByRole('link');
    expect(beansLink.getAttribute('href')).toBe(`/holidays/${holidayId}/stock/${beans.id}`);
    expect(beansLink.textContent).toContain('Beans');
    expect(beansLink.textContent).toContain(t('stock.quantity', { quantity: '2', unit: 'can' }));
    expect(within(sections[0] as HTMLElement).getByRole('link').textContent).toContain(
      t('stock.quantity', { quantity: '1.5', unit: 'l' })
    );
  });

  it('shows a row’s first upcoming shortfall', async () => {
    await setup([add(beans.id, 1)], [dinner]);

    const link = screen.getByRole('link');
    expect(link.textContent).toContain(t('stock.quantity', { quantity: '1', unit: 'can' }));
    expect(link.textContent).toContain(
      t('stock.shortBy', { missing: '2', unit: 'can', day: 'Sun 3 Jan' })
    );
  });

  it('marks a row with nothing in stock as out, keeping its quantity and unit', async () => {
    await setup([], [dinner]);

    const link = screen.getByRole('link');
    expect(link.textContent).toContain(t('stock.out'));
    expect(link.textContent).toContain(t('stock.quantity', { quantity: '0', unit: 'can' }));
    expect(link.textContent).toContain(
      t('stock.shortBy', { missing: '3', unit: 'can', day: 'Sun 3 Jan' })
    );
  });

  it('puts the out pill and the shortfall together, after the quantity', async () => {
    await setup([], [dinner]);

    const link = screen.getByRole('link');
    const quantity = within(link).getByText(t('stock.quantity', { quantity: '0', unit: 'can' }));
    const out = within(link).getByText(t('stock.out'));
    const short = within(link).getByText(
      t('stock.shortBy', { missing: '3', unit: 'can', day: 'Sun 3 Jan' })
    );
    // One status line, read as quantity, then out, then short.
    expect(out.parentElement).toBe(short.parentElement);
    expect(quantity.contains(out)).toBe(false);
    expect(quantity.compareDocumentPosition(out) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(out.compareDocumentPosition(short) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('keeps same-named ingredients apart by unit when both are out', async () => {
    await setup([], [breakfast]);

    const links = screen.getAllByRole('link', { name: /^Cereal/ });
    expect(links.map((link) => link.getAttribute('href'))).toEqual([
      `/holidays/${holidayId}/stock/${cerealBox.id}`,
      `/holidays/${holidayId}/stock/${cerealKg.id}`
    ]);
    const [box, kg] = links;
    expect(box?.textContent).toContain(t('stock.quantity', { quantity: '0', unit: 'box' }));
    expect(kg?.textContent).toContain(t('stock.quantity', { quantity: '0', unit: 'kg' }));
    for (const link of links) expect(link.textContent).toContain(t('stock.out'));
  });

  it('opens Add and Remove', async () => {
    const { user } = await setup([]);

    await user.click(screen.getByRole('button', { name: t('stock.addLabel') }));
    expect(screen.getByRole('dialog', { name: t('stock.sheet.addTitle') })).toBeTruthy();
    await user.keyboard('{Escape}');

    await user.click(screen.getByRole('button', { name: t('stock.removeLabel') }));
    expect(screen.getByRole('dialog', { name: t('stock.sheet.removeTitle') })).toBeTruthy();
  });

  it('opens the change named in the query', async () => {
    const { onchangeshown } = await setup([add(beans.id, 2)], [], add(beans.id, 2).id);

    expect(screen.getByRole('dialog', { name: t('stock.sheet.editAddTitle') })).toBeTruthy();
    expect(onchangeshown).toHaveBeenCalledOnce();
  });

  it('ignores an unknown change in the query', async () => {
    const { onchangeshown } = await setup([], [], '0190a0b0-0000-7000-8000-0000000000ee');

    expect(screen.queryByRole('dialog')).toBeNull();
    expect(onchangeshown).toHaveBeenCalledOnce();
  });

  it('ignores a purchase in the query, and clears it', async () => {
    const bought: Schemas['StockChange'] = {
      id: '0190a0b0-0000-7000-8000-0000000000e3',
      kind: 'purchase',
      tripId: '0190a0b0-0000-7000-8000-0000000000f1',
      ingredientId: beans.id,
      quantity: 2,
      version: 1,
      ...meta
    };
    const { onchangeshown } = await setup([add(beans.id, 2), bought], [], bought.id);

    expect(screen.queryByRole('dialog')).toBeNull();
    expect(onchangeshown).toHaveBeenCalledOnce();
  });
});
