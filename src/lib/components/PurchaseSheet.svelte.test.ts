import '#lib/test/dialog.js';
import { render, screen } from '@testing-library/svelte';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import type { Schemas } from '#lib/api/client.js';
import { t } from '#lib/i18n/en.js';
import { apiError, ingredient, loadedCatalogue, stored, uuidV7 } from '#lib/test/catalogue.js';
import { facts, holidayId, loadedHoliday, meta } from '#lib/test/holiday.js';
import type { PurchaseRequest } from './purchase-draft.js';
import PurchaseSheet from './PurchaseSheet.svelte';

const beans = ingredient('Beans', 'can');
const tripId = '0190a0b0-0000-7000-8000-0000000000b1';
const trip: Schemas['ShoppingTrip'] = {
  id: tripId,
  name: 'Big shop',
  at: '2026-12-26T10:00',
  sections: ['pantry'],
  status: 'planned',
  version: 1,
  ...meta
};
const purchase: Schemas['Purchase'] = {
  id: '0190a0b0-0000-7000-8000-0000000000f1',
  kind: 'purchase',
  tripId,
  ingredientId: beans.id,
  quantity: 2,
  version: 3,
  ...meta
};

async function setup(request: PurchaseRequest | null) {
  const holiday = await loadedHoliday(facts({ trips: [trip], stockChanges: [purchase] }));
  const catalogue = await loadedCatalogue({ ingredients: [beans] });
  const opener = document.createElement('button');
  opener.textContent = 'Opener';
  document.body.append(opener);
  opener.focus();
  render(PurchaseSheet, { request, store: holiday.store, catalogue: catalogue.store });
  const user = userEvent.setup();
  const writes = () => holiday.requests.filter((r) => r.method !== 'GET');
  return { ...holiday, user, opener, writes };
}

const quantity = () => screen.getByLabelText<HTMLInputElement>(t('purchase.sheet.quantity'));
const button = (name: string) => screen.getByRole<HTMLButtonElement>('button', { name });
const gotBeans = { mode: 'new', tripId, ingredientId: beans.id } as const;

describe('PurchaseSheet', () => {
  it('is closed without a request', async () => {
    await setup(null);

    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('opens prefilled with what’s left on the line, with the unit beside it', async () => {
    await setup({ ...gotBeans, line: { listQuantity: 4, recordedQuantity: 1 } });

    expect(
      screen.getByRole('dialog', { name: t('purchase.sheet.title', { ingredient: 'Beans' }) })
    ).toBeTruthy();
    expect(quantity().value).toBe('3');
    const described = (quantity().getAttribute('aria-describedby') ?? '').split(' ');
    expect(described.map((id) => document.getElementById(id)?.textContent)).toContain('can');
    await expect.poll(() => document.activeElement).toBe(quantity());
  });

  it('steps with − and +, with − disabled at 1', async () => {
    const { user } = await setup({ ...gotBeans, line: { listQuantity: 2, recordedQuantity: 0 } });

    await user.click(button(t('purchase.sheet.more')));
    expect(quantity().value).toBe('3');
    await user.click(button(t('purchase.sheet.less')));
    await user.click(button(t('purchase.sheet.less')));
    expect(quantity().value).toBe('1');
    expect(button(t('purchase.sheet.less')).disabled).toBe(true);
  });

  it('saves a new purchase on the trip at version 0, and closes', async () => {
    const { user, reply, writes, opener } = await setup({
      ...gotBeans,
      line: { listQuantity: 4, recordedQuantity: 0 }
    });
    reply('PUT', stored);

    await user.click(button(t('purchase.sheet.less')));
    await user.click(button(t('purchase.sheet.save')));

    expect(screen.queryByRole('dialog')).toBeNull();
    expect(document.activeElement).toBe(opener);
    await expect.poll(writes).toHaveLength(1);
    const [put] = writes();
    expect(put?.method).toBe('PUT');
    expect(put?.path).toMatch(new RegExp(`^/holidays/${holidayId}/stock-changes/`));
    expect(put?.path.split('/').at(-1)).toMatch(uuidV7);
    expect(put?.body).toEqual({
      kind: 'purchase',
      tripId,
      ingredientId: beans.id,
      quantity: 3,
      version: 0
    });
  });

  it('doesn’t save a zero or empty quantity', async () => {
    const { user, writes } = await setup(gotBeans);

    await user.clear(quantity());
    await user.click(button(t('purchase.sheet.save')));
    expect(screen.getByText(t('purchase.sheet.errors.quantityRequired'))).toBeTruthy();
    expect(quantity().getAttribute('aria-invalid')).toBe('true');
    expect(document.activeElement).toBe(quantity());

    await user.type(quantity(), '0');
    expect(screen.getByText(t('purchase.sheet.errors.quantityPositive'))).toBeTruthy();
    await user.click(button(t('purchase.sheet.save')));

    expect(screen.getByRole('dialog')).toBeTruthy();
    expect(writes()).toEqual([]);
  });

  it('names the ingredient in a failed save’s toast', async () => {
    const { user, reply, toasts } = await setup(gotBeans);
    reply('PUT', apiError(400, 'validation', 'quantity must be over 0'));

    await user.click(button(t('purchase.sheet.save')));

    await expect.poll(() => toasts.items[0]?.message).toContain('Beans');
  });

  it('edits a purchase, sending the version it was opened at', async () => {
    const { user, reply, writes } = await setup({ mode: 'edit', purchaseId: purchase.id });
    reply('PUT', stored);

    expect(
      screen.getByRole('dialog', { name: t('purchase.sheet.editTitle', { ingredient: 'Beans' }) })
    ).toBeTruthy();
    expect(quantity().value).toBe('2');

    await user.clear(quantity());
    await user.type(quantity(), '1.5');
    await user.click(button(t('purchase.sheet.save')));

    await expect.poll(writes).toHaveLength(1);
    expect(writes()[0]).toEqual({
      method: 'PUT',
      path: `/holidays/${holidayId}/stock-changes/${purchase.id}`,
      body: { kind: 'purchase', tripId, ingredientId: beans.id, quantity: 1.5, version: 3 }
    });
  });

  it('removes a purchase at once, without a confirm', async () => {
    const { user, reply, writes } = await setup({ mode: 'edit', purchaseId: purchase.id });
    reply('DELETE', new Response(null, { status: 204 }));

    await user.click(button(t('purchase.sheet.remove')));

    expect(screen.queryByRole('dialog')).toBeNull();
    await expect.poll(writes).toHaveLength(1);
    expect(writes()[0]).toMatchObject({
      method: 'DELETE',
      path: `/holidays/${holidayId}/stock-changes/${purchase.id}`
    });
  });

  it('has no Remove for a new purchase', async () => {
    await setup(gotBeans);

    expect(screen.queryByRole('button', { name: t('purchase.sheet.remove') })).toBeNull();
  });

  it('closes on Cancel, sending nothing', async () => {
    const { user, writes, opener } = await setup(gotBeans);

    await user.click(button(t('purchase.sheet.cancel')));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(document.activeElement).toBe(opener);
    expect(writes()).toEqual([]);
  });

  it('stays closed for a purchase that doesn’t exist', async () => {
    await setup({ mode: 'edit', purchaseId: '0190a0b0-0000-7000-8000-0000000000ee' });

    expect(screen.queryByRole('dialog')).toBeNull();
  });
});
