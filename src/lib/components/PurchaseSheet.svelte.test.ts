import '#lib/test/dialog.js';
import type { BeforeNavigate } from '$app/navigation';
import { render, screen, within } from '@testing-library/svelte';
import userEvent from '@testing-library/user-event';
import { onDestroy, tick } from 'svelte';
import { describe, expect, it, vi } from 'vitest';
import type { Schemas } from '#lib/api/client.js';
import { formatDay } from '#lib/format/dates.js';
import { t } from '#lib/i18n/en.js';
import { Users } from '#lib/stores/users.svelte.js';
import {
  apiError,
  ingredient,
  loadedCatalogue,
  recipe,
  stored,
  uuidV7
} from '#lib/test/catalogue.js';
import { facts, holidayId, loadedHoliday, meta } from '#lib/test/holiday.js';
import type { PurchaseRequest } from './purchase-draft.js';
import PurchaseSheet from './PurchaseSheet.svelte';

/** The navigation hooks of the leave guards rendered now. */
const navigation = vi.hoisted(() => ({
  guards: new Set<(navigation: BeforeNavigate) => void>()
}));
vi.mock('$app/navigation', () => ({
  beforeNavigate: (guard: (navigation: BeforeNavigate) => void) => {
    navigation.guards.add(guard);
    onDestroy(() => navigation.guards.delete(guard));
  },
  goto: vi.fn(() => Promise.resolve())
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
      from: at('/holidays/h1/shopping'),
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
const milk = ingredient('Milk', 'l', { shopSection: 'dairy' });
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

async function setup(
  request: PurchaseRequest | null,
  stockChanges: Schemas['StockChange'][] = [purchase],
  onwrite?: (ingredientId: string, write: Promise<unknown>) => void
) {
  const holiday = await loadedHoliday(facts({ trips: [trip], stockChanges }));
  const catalogue = await loadedCatalogue({ ingredients: [beans, milk] });
  const users = new Users({
    get: () =>
      Promise.resolve({
        users: [
          { sub: 'sub-me', name: 'Ann' },
          { sub: 'sub-bo', name: 'Bo' }
        ]
      })
  });
  await users.load();
  const opener = document.createElement('button');
  opener.textContent = 'Opener';
  document.body.append(opener);
  opener.focus();
  render(PurchaseSheet, {
    request,
    store: holiday.store,
    catalogue: catalogue.store,
    users,
    onwrite
  });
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

describe('PurchaseSheet, something else', () => {
  const somethingElse = { mode: 'new', tripId, ingredientId: null } as const;
  const picker = () => screen.getByRole('combobox', { name: t('purchase.sheet.ingredient') });

  it('opens on the ingredient picker, focused, with no quantity yet', async () => {
    await setup(somethingElse);

    expect(
      screen.getByRole('dialog', { name: t('purchase.sheet.somethingElseTitle') })
    ).toBeTruthy();
    await expect.poll(() => document.activeElement).toBe(picker());
    expect(screen.queryByLabelText(t('purchase.sheet.quantity'))).toBeNull();
  });

  it('picks with the keyboard, then asks for the quantity, prefilled with 1', async () => {
    const { user, reply, writes } = await setup(somethingElse);
    reply('PUT', stored);

    await expect.poll(() => document.activeElement).toBe(picker());
    await user.keyboard('milk');
    await user.keyboard('{ArrowDown}{Enter}');

    expect(
      screen.getByRole('dialog', { name: t('purchase.sheet.title', { ingredient: 'Milk' }) })
    ).toBeTruthy();
    expect(quantity().value).toBe('1');
    await expect.poll(() => document.activeElement).toBe(quantity());

    await user.keyboard('{Enter}');

    await expect.poll(writes).toHaveLength(1);
    expect(writes()[0]?.body).toEqual({
      kind: 'purchase',
      tripId,
      ingredientId: milk.id,
      quantity: 1,
      version: 0
    });
  });

  it('closes the picker’s list on Escape, keeping the sheet open', async () => {
    const { user } = await setup(somethingElse);

    await expect.poll(() => document.activeElement).toBe(picker());
    await user.keyboard('milk');
    expect(picker().getAttribute('aria-expanded')).toBe('true');
    await user.keyboard('{Escape}');

    expect(picker().getAttribute('aria-expanded')).toBe('false');
    expect(screen.getByRole('dialog')).toBeTruthy();
  });

  it('goes back to the picker on Change ingredient', async () => {
    const { user } = await setup(somethingElse);

    await expect.poll(() => document.activeElement).toBe(picker());
    await user.keyboard('milk{ArrowDown}{Enter}');
    await user.click(button(t('purchase.sheet.changeIngredient')));

    await expect.poll(() => document.activeElement).toBe(picker());
    expect(screen.queryByLabelText(t('purchase.sheet.quantity'))).toBeNull();
  });
});

describe('PurchaseSheet, a recorded line', () => {
  const second: Schemas['Purchase'] = {
    ...purchase,
    id: '0190a0b0-0000-7000-8000-0000000000f2',
    quantity: 1,
    version: 1,
    updatedBy: 'sub-bo'
  };
  const line = {
    mode: 'line',
    tripId,
    ingredientId: beans.id,
    line: { listQuantity: 4, recordedQuantity: 3 }
  } as const;
  const purchases = () =>
    within(screen.getByRole('list', { name: t('purchase.sheet.purchases') }))
      .getAllByRole('listitem')
      .map((item) => item.textContent?.replace(/\s+/g, ' ').trim());

  it('lists each of the line’s purchases, with its quantity and who recorded it', async () => {
    await setup(line, [purchase, second]);

    expect(
      screen.getByRole('dialog', { name: t('purchase.sheet.lineTitle', { ingredient: 'Beans' }) })
    ).toBeTruthy();
    expect(purchases()).toEqual([
      expect.stringMatching(/^2 can · Ann\b/),
      expect.stringMatching(/^1 can · Bo\b/)
    ]);
  });

  it('edits one purchase, sending the version it was opened at', async () => {
    const { user, reply, writes } = await setup(line, [purchase, second]);
    reply('PUT', stored);

    await user.click(
      button(t('purchase.sheet.editPurchase', { quantity: '1', unit: 'can', name: 'Bo' }))
    );
    expect(
      screen.getByRole('dialog', { name: t('purchase.sheet.editTitle', { ingredient: 'Beans' }) })
    ).toBeTruthy();
    expect(quantity().value).toBe('1');
    await user.click(button(t('purchase.sheet.more')));
    await user.click(button(t('purchase.sheet.save')));

    await expect.poll(writes).toHaveLength(1);
    expect(writes()[0]).toEqual({
      method: 'PUT',
      path: `/holidays/${holidayId}/stock-changes/${second.id}`,
      body: { kind: 'purchase', tripId, ingredientId: beans.id, quantity: 2, version: 1 }
    });
  });

  it('removes one purchase, keeping the sheet open on the rest', async () => {
    const { user, reply, writes } = await setup(line, [purchase, second]);
    reply('DELETE', new Response(null, { status: 204 }));

    await user.click(
      button(t('purchase.sheet.removePurchase', { quantity: '2', unit: 'can', name: 'Ann' }))
    );

    await expect.poll(writes).toHaveLength(1);
    expect(writes()[0]).toMatchObject({
      method: 'DELETE',
      path: `/holidays/${holidayId}/stock-changes/${purchase.id}`
    });
    expect(purchases()).toEqual([expect.stringMatching(/^1 can · Bo\b/)]);
  });

  it('moves focus to the next purchase’s Remove once one is removed, or the one before for the last row', async () => {
    const third: Schemas['Purchase'] = {
      ...second,
      id: '0190a0b0-0000-7000-8000-0000000000f3',
      quantity: 3
    };
    const { user, reply } = await setup(line, [purchase, second, third]);
    reply('DELETE', new Response(null, { status: 204 }), new Response(null, { status: 204 }));
    const remove = (quantity: string, name: string) =>
      button(t('purchase.sheet.removePurchase', { quantity, unit: 'can', name }));

    remove('2', 'Ann').focus();
    await user.keyboard('{Enter}');
    await expect.poll(() => document.activeElement).toBe(remove('1', 'Bo'));

    remove('3', 'Bo').focus();
    await user.keyboard('{Enter}');
    await expect.poll(() => document.activeElement).toBe(remove('1', 'Bo'));
    expect(purchases()).toEqual([expect.stringMatching(/^1 can · Bo\b/)]);
  });

  it('records more with Got more, prefilled with what’s left', async () => {
    const { user, reply, writes } = await setup(line, [purchase, second]);
    reply('PUT', stored);

    await user.click(button(t('purchase.sheet.gotMore')));
    expect(
      screen.getByRole('dialog', { name: t('purchase.sheet.title', { ingredient: 'Beans' }) })
    ).toBeTruthy();
    expect(quantity().value).toBe('1');
    await user.click(button(t('purchase.sheet.save')));

    await expect.poll(writes).toHaveLength(1);
    expect(writes()[0]?.path.split('/').at(-1)).toMatch(uuidV7);
    expect(writes()[0]?.body).toMatchObject({ ingredientId: beans.id, quantity: 1, version: 0 });
  });

  it('prefills Got more from the purchases left after one is removed', async () => {
    const { user, reply } = await setup(line, [purchase, second]);
    reply('DELETE', new Response(null, { status: 204 }));

    await user.click(
      button(t('purchase.sheet.removePurchase', { quantity: '2', unit: 'can', name: 'Ann' }))
    );
    await expect.poll(purchases).toEqual([expect.stringMatching(/^1 can · Bo\b/)]);
    await user.click(button(t('purchase.sheet.gotMore')));

    expect(quantity().value).toBe('3');
  });

  it('reports each write to onwrite, by ingredient', async () => {
    const onwrite = vi.fn();
    const { user, reply } = await setup(gotBeans, [purchase], onwrite);
    reply('PUT', stored);

    await user.click(button(t('purchase.sheet.save')));

    expect(onwrite).toHaveBeenCalledWith(beans.id, expect.any(Promise));
  });
});

describe('PurchaseSheet with unsaved edits', () => {
  const editPurchase = { mode: 'edit', purchaseId: purchase.id } as const;
  const line = {
    mode: 'line',
    tripId,
    ingredientId: beans.id,
    line: { listQuantity: 4, recordedQuantity: 2 }
  } as const;

  it('asks before a link after an edit', async () => {
    const { user } = await setup(editPurchase);

    await user.click(button(t('purchase.sheet.more')));

    expect(await navigate()).toBe(true);
    const dialog = leaveDialog() as HTMLElement;
    expect(dialog).not.toBeNull();
    expect(within(dialog).getByText(t('purchase.sheet.leaveMessage'))).toBeTruthy();
  });

  it('doesn’t ask before a link with no edit', async () => {
    await setup(editPurchase);

    expect(await navigate()).toBe(false);
    expect(leaveDialog()).toBeNull();
  });

  it('doesn’t ask once an edit is undone', async () => {
    const { user } = await setup(editPurchase);

    await user.click(button(t('purchase.sheet.more')));
    await user.click(button(t('purchase.sheet.less')));

    expect(await navigate()).toBe(false);
  });

  it('doesn’t ask for a new purchase’s prefill alone', async () => {
    const { user } = await setup({ ...gotBeans, line: { listQuantity: 4, recordedQuantity: 1 } });

    expect(await navigate()).toBe(false);
    await user.clear(quantity());
    await user.type(quantity(), '5');
    expect(await navigate()).toBe(true);
  });

  it('asks once something else is picked, and not after going back to the picker', async () => {
    const { user } = await setup({ mode: 'new', tripId, ingredientId: null });

    await expect.poll(() => document.activeElement).toBe(screen.getByRole('combobox'));
    expect(await navigate()).toBe(false);
    await user.keyboard('milk{ArrowDown}{Enter}');
    expect(await navigate()).toBe(true);
    await user.click(screen.getByRole('button', { name: t('unsaved.stay') }));
    await user.click(button(t('purchase.sheet.changeIngredient')));
    expect(await navigate()).toBe(false);
  });

  it('doesn’t ask on a recorded line’s list, or Got more’s prefill', async () => {
    const { user } = await setup(line);

    expect(await navigate()).toBe(false);
    await user.click(button(t('purchase.sheet.gotMore')));
    expect(await navigate()).toBe(false);
    await user.click(button(t('purchase.sheet.more')));
    expect(await navigate()).toBe(true);
  });

  it('closes on Escape after an edit without asking', async () => {
    const { user } = await setup(editPurchase);
    await user.click(button(t('purchase.sheet.more')));
    quantity().focus();

    await user.keyboard('{Escape}');

    expect(leaveDialog()).toBeNull();
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(await navigate()).toBe(false);
  });

  it('closes on Cancel after an edit without asking', async () => {
    const { user } = await setup(editPurchase);
    await user.click(button(t('purchase.sheet.more')));

    await user.click(button(t('purchase.sheet.cancel')));

    expect(leaveDialog()).toBeNull();
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(await navigate()).toBe(false);
  });

  it('doesn’t ask before a link after Save', async () => {
    const { user, reply } = await setup(editPurchase);
    reply('PUT', stored);
    await user.click(button(t('purchase.sheet.more')));

    await user.click(button(t('purchase.sheet.save')));

    expect(screen.queryByRole('dialog')).toBeNull();
    expect(await navigate()).toBe(false);
  });
});

describe('PurchaseSheet, buying ahead', () => {
  const ann = {
    id: '0190a0b0-0000-7000-8000-0000000000a1',
    name: 'Ann',
    awayDates: [],
    dietaryNeeds: [],
    note: '',
    version: 1,
    ...meta
  };
  const drink = recipe('Drink', {
    servings: 1,
    lines: [{ ingredientId: milk.id, quantity: 2 }]
  });
  const drinks: Schemas['Meal'] = {
    id: '0190a0b0-0000-7000-8000-0000000000c1',
    name: 'Drinks',
    slot: 'snacks',
    recipeId: drink.id,
    mealtimes: ['2027-01-02T08:00', '2027-01-06T08:00', '2027-01-12T08:00'].map((at, index) => ({
      id: `0190a0b0-0000-7000-8000-0000000000d${index + 1}`,
      at,
      attendeeIds: [ann.id],
      cookIds: [],
      helpYourself: false
    })),
    version: 1,
    ...meta
  };
  const shopTrip = (id: string, name: string, at: string): Schemas['ShoppingTrip'] => ({
    id,
    name,
    at,
    sections: ['dairy'],
    status: 'planned',
    version: 1,
    ...meta
  });
  const big = shopTrip(tripId, 'Big shop', '2027-01-01T10:00');
  const tuesday = shopTrip('0190a0b0-0000-7000-8000-0000000000b2', 'Top-up', '2027-01-05T10:00');
  const far = shopTrip('0190a0b0-0000-7000-8000-0000000000b3', 'Last shop', '2027-01-11T10:00');
  const later = [
    { trip: tuesday, quantity: 2 },
    { trip: far, quantity: 2 }
  ];
  const gotMilk: PurchaseRequest = {
    mode: 'new',
    tripId,
    ingredientId: milk.id,
    line: { listQuantity: 2, recordedQuantity: 0 },
    later
  };

  async function setupLater(request: PurchaseRequest) {
    const holiday = await loadedHoliday(
      facts({ attendees: [ann], meals: [drinks], trips: [big, tuesday, far] })
    );
    const catalogue = await loadedCatalogue({ recipes: [drink], ingredients: [beans, milk] });
    const users = new Users({ get: () => Promise.resolve({ users: [] }) });
    render(PurchaseSheet, {
      request,
      store: holiday.store,
      catalogue: catalogue.store,
      users,
      now: { current: '2026-12-27T12:00' }
    });
    return { user: userEvent.setup() };
  }

  const radio = (name: string) => screen.getByRole<HTMLInputElement>('radio', { name });
  const thisTripOnly = () => radio(t('purchase.sheet.thisTripOnly', { quantity: '2 l' }));
  const alsoTuesday = () => radio(t('purchase.sheet.alsoFor', { quantity: '4 l', day: 'Tue' }));
  const alsoFar = () =>
    radio(
      `${t('purchase.sheet.alsoFor', { quantity: '6 l', day: 'Mon\u00a011\u00a0Jan' })} in\u00a010\u00a0days`
    );
  const other = () => radio(t('purchase.sheet.otherAmount'));
  const stillNeed = (trip: string, day: string, quantity: string, distance = '') =>
    `${t('purchase.sheet.stillNeedTrip', { trip, day })}${distance}${t('purchase.sheet.stillNeed', { quantity })}`;
  const dialogText = () =>
    screen.getByRole('dialog').textContent?.replace(/\s+/g, ' ').trim() ?? '';
  const farDistance = t('later.distance', { distance: 'in 10 days' });

  it('offers this trip only, then running totals for each later trip, then Other amount', async () => {
    await setupLater(gotMilk);

    const group = screen.getByRole('group', { name: t('purchase.sheet.howMuch') });
    expect(within(group).getAllByRole('radio')).toEqual([
      thisTripOnly(),
      alsoTuesday(),
      alsoFar(),
      other()
    ]);
    expect(thisTripOnly().checked).toBe(true);
    expect(quantity().value).toBe('2');
  });

  it('shows what each later trip will still need', async () => {
    await setupLater(gotMilk);

    expect(dialogText()).toContain(stillNeed('Top-up', 'Tue', '2 l'));
    expect(dialogText()).toContain(stillNeed('Last shop', 'Mon 11 Jan', '2 l', farDistance));
  });

  it('sets the quantity from a picked total, and the later trips’ needs follow', async () => {
    const { user } = await setupLater(gotMilk);

    await user.click(alsoTuesday());

    expect(quantity().value).toBe('4');
    expect(alsoTuesday().checked).toBe(true);
    expect(dialogText()).toContain(stillNeed('Top-up', 'Tue', '0 l'));
    expect(dialogText()).toContain(stillNeed('Last shop', 'Mon 11 Jan', '2 l', farDistance));
  });

  it('selects Other amount for a typed quantity no pick matches, and a pick for one that does', async () => {
    const { user } = await setupLater(gotMilk);

    await user.clear(quantity());
    await user.type(quantity(), '5');

    expect(other().checked).toBe(true);
    expect(dialogText()).toContain(stillNeed('Top-up', 'Tue', '0 l'));
    expect(dialogText()).toContain(stillNeed('Last shop', 'Mon 11 Jan', '1 l', farDistance));

    await user.click(button(t('purchase.sheet.more')));
    expect(alsoFar().checked).toBe(true);
  });

  it('keeps the quantity when Other amount is picked', async () => {
    const { user } = await setupLater(gotMilk);

    await user.click(other());

    expect(other().checked).toBe(true);
    expect(quantity().value).toBe('2');
  });

  it('shows the current plan’s figures while the quantity is empty', async () => {
    const { user } = await setupLater(gotMilk);

    await user.click(alsoFar());
    await user.clear(quantity());

    expect(dialogText()).toContain(stillNeed('Top-up', 'Tue', '2 l'));
  });

  it('titles Buy now, and starts at the first later trip’s quantity', async () => {
    await setupLater({ mode: 'new', tripId, ingredientId: milk.id, later, buyNow: true });

    expect(
      screen.getByRole('dialog', { name: t('purchase.sheet.buyNowTitle', { ingredient: 'Milk' }) })
    ).toBeTruthy();
    expect(radio(t('purchase.sheet.alsoFor', { quantity: '2 l', day: 'Tue' })).checked).toBe(true);
    expect(quantity().value).toBe('2');
  });

  it('offers no picks without later needs', async () => {
    await setupLater({ ...gotMilk, later: [] });

    expect(screen.queryByRole('group', { name: t('purchase.sheet.howMuch') })).toBeNull();
    expect(screen.queryByRole('radio')).toBeNull();
  });
});

describe('PurchaseSheet, food that would go off', () => {
  const freshMilk = ingredient('Fresh milk', 'l', { shopSection: 'dairy', keepsDays: 4 });
  const cereal = recipe('Cereal', {
    servings: 1,
    lines: [{ ingredientId: freshMilk.id, quantity: 1 }]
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
  /** Sun 27 Dec to Sat 2 Jan, 1 l each. */
  const breakfasts: Schemas['Meal'] = {
    id: '0190a0b0-0000-7000-8000-0000000000c1',
    name: '',
    slot: 'breakfast',
    recipeId: cereal.id,
    mealtimes: [27, 28, 29, 30, 31, 32, 33].map((day, index) => ({
      id: `0190a0b0-0000-7000-8000-0000000000d${String(index)}`,
      at: day <= 31 ? `2026-12-${String(day)}T08:00` : `2027-01-0${String(day - 31)}T08:00`,
      attendeeIds: [ann.id],
      cookIds: [],
      helpYourself: false
    })),
    version: 1,
    ...meta
  };
  const shopTrip = (id: string, name: string, at: string): Schemas['ShoppingTrip'] => ({
    id,
    name,
    at,
    sections: ['dairy'],
    status: 'planned',
    version: 1,
    ...meta
  });
  /** Sat 26 Dec: milk bought then is good through Wed 30. */
  const big = shopTrip(tripId, 'Big shop', '2026-12-26T10:00');
  const corner = shopTrip(
    '0190a0b0-0000-7000-8000-0000000000b2',
    'Corner dairy',
    '2026-12-30T10:00'
  );
  const gotMilk: PurchaseRequest = {
    mode: 'new',
    tripId,
    ingredientId: freshMilk.id,
    line: { listQuantity: 4, recordedQuantity: 0 },
    later: [{ trip: corner, quantity: 3 }]
  };

  async function setupOff(request: PurchaseRequest, trips = [big, corner]) {
    const holiday = await loadedHoliday(facts({ attendees: [ann], meals: [breakfasts], trips }));
    const catalogue = await loadedCatalogue({ recipes: [cereal], ingredients: [freshMilk] });
    const users = new Users({ get: () => Promise.resolve({ users: [] }) });
    render(PurchaseSheet, {
      request,
      store: holiday.store,
      catalogue: catalogue.store,
      users,
      now: { current: '2026-12-20T12:00' }
    });
    return { user: userEvent.setup() };
  }

  const radio = (name: string) => screen.getByRole<HTMLInputElement>('radio', { name });
  const offText = (quantity: string, day: string) =>
    t('freshness.staleBy', { quantity, past: 'past its 4 days', day });
  /** The quantity's description that says what would go off, if any. */
  const underQuantity = () =>
    (quantity().getAttribute('aria-describedby') ?? '')
      .split(' ')
      .map((id) => document.getElementById(id)?.textContent?.trim() ?? '')
      .find((text) => text.includes('past its')) ?? null;

  it('gives a pick within the keep time no warning', async () => {
    await setupOff(gotMilk);

    const pick = radio(t('purchase.sheet.thisTripOnly', { quantity: '4 l' }));
    expect(pick.checked).toBe(true);
    expect(pick.closest('label')?.textContent).not.toContain('past its');
  });

  it('says how much of a pick past the keep time would go off, and by when', async () => {
    await setupOff(gotMilk);

    expect(
      radio(
        `${t('purchase.sheet.alsoFor', { quantity: '7 l', day: 'Wed' })} ${offText('3 l', 'Thu')}`
      )
    ).toBeTruthy();
    expect(offText('3 l', 'Thu')).toBe('3 l would be past its 4 days by Thu');
  });

  it('says under the quantity what of a typed amount would go off', async () => {
    const { user } = await setupOff(gotMilk);

    expect(underQuantity()).toBeNull();

    await user.clear(quantity());
    await user.type(quantity(), '5');
    expect(underQuantity()).toBe(offText('1 l', 'Thu'));

    await user.click(button(t('purchase.sheet.more')));
    expect(underQuantity()).toBe(offText('2 l', 'Thu'));

    await user.clear(quantity());
    await user.type(quantity(), '4');
    expect(underQuantity()).toBeNull();
  });

  it('warns of a typed amount under the list only for what it would leave stale', async () => {
    const { user } = await setupOff(
      {
        mode: 'new',
        tripId,
        ingredientId: freshMilk.id,
        line: { listQuantity: 7, recordedQuantity: 0 }
      },
      [big]
    );

    expect(underQuantity()).toBe(offText('3 l', 'Thu'));

    await user.clear(quantity());
    await user.type(quantity(), '1');
    expect(underQuantity()).toBeNull();

    await user.clear(quantity());
    await user.type(quantity(), '6');
    expect(underQuantity()).toBe(offText('2 l', 'Thu'));
  });
});

describe('PurchaseSheet, not getting', () => {
  const ann = {
    id: '0190a0b0-0000-7000-8000-0000000000a1',
    name: 'Ann',
    awayDates: [],
    dietaryNeeds: [],
    note: '',
    version: 1,
    ...meta
  };
  const stew = recipe('Stew', { servings: 1, lines: [{ ingredientId: beans.id, quantity: 2 }] });
  const dinner = (id: string, at: string): Schemas['Meal'] => ({
    id: `0190a0b0-0000-7000-8000-0000000000c${id}`,
    name: 'Dinner',
    slot: 'dinner',
    recipeId: stew.id,
    mealtimes: [
      {
        id: `0190a0b0-0000-7000-8000-0000000000d${id}`,
        at,
        attendeeIds: [ann.id],
        cookIds: [],
        helpYourself: false
      }
    ],
    version: 1,
    ...meta
  });
  const sunday = dinner('1', '2026-12-27T18:00');
  const monday = dinner('2', '2026-12-28T18:00');
  const mark = (
    id: string,
    overrides: Partial<Schemas['NotGetting']> = {}
  ): Schemas['NotGetting'] => ({
    id: `0190a0b0-0000-7000-8000-000000000a0${id}`,
    kind: 'notGetting',
    tripId,
    ingredientId: beans.id,
    version: 1,
    ...meta,
    ...overrides
  });
  const unrecorded = {
    mode: 'new',
    tripId,
    ingredientId: beans.id,
    line: { listQuantity: 2, recordedQuantity: 0 }
  } as const;

  async function setupMarks(
    request: PurchaseRequest,
    options: {
      meals?: Schemas['Meal'][];
      stockChanges?: Schemas['StockChange'][];
      onwrite?: (ingredientId: string, write: Promise<unknown>) => void;
    } = {}
  ) {
    const holiday = await loadedHoliday(
      facts({
        attendees: [ann],
        meals: options.meals ?? [sunday],
        trips: [trip],
        stockChanges: options.stockChanges ?? []
      })
    );
    const catalogue = await loadedCatalogue({ recipes: [stew], ingredients: [beans, milk] });
    const users = new Users({ get: () => Promise.resolve({ users: [] }) });
    const opener = document.createElement('button');
    opener.textContent = 'Opener';
    document.body.append(opener);
    opener.focus();
    render(PurchaseSheet, {
      request,
      store: holiday.store,
      catalogue: catalogue.store,
      users,
      now: { current: '2026-12-20T12:00' },
      onwrite: options.onwrite
    });
    const writes = () => holiday.requests.filter((r) => r.method !== 'GET');
    return { ...holiday, user: userEvent.setup(), opener, writes };
  }

  const notGetting = () => screen.queryByRole('button', { name: t('purchase.sheet.notGetting') });
  const meal = (day: string) => t('notGettingCost.meal', { meal: 'Dinner', day: formatDay(day) });
  const description = (element: HTMLElement) =>
    (element.getAttribute('aria-describedby') ?? '')
      .split(' ')
      .map((id) => document.getElementById(id)?.textContent?.trim());

  it('offers Not getting it on an unrecorded line, saying which meal will be short', async () => {
    await setupMarks(unrecorded);

    const target = notGetting();
    expect(target).toBeTruthy();
    expect(description(target as HTMLElement)).toEqual([
      t('notGettingCost.one', { meal: meal('2026-12-27') })
    ]);
  });

  it('offers Not getting the rest on a part-got line, naming every meal it leaves short', async () => {
    await setupMarks(
      { ...unrecorded, line: { listQuantity: 4, recordedQuantity: 1 } },
      { meals: [sunday, monday], stockChanges: [{ ...purchase, quantity: 1 }] }
    );

    expect(notGetting()).toBeNull();
    const target = button(t('purchase.sheet.notGettingRest'));
    expect(description(target)).toEqual([
      t('notGettingCost.several', {
        count: 2,
        meals: [meal('2026-12-27'), meal('2026-12-28')].join(', ')
      })
    ]);
  });

  it('says nothing will be short when no meal needs it', async () => {
    await setupMarks(unrecorded, { meals: [] });

    expect(description(notGetting() as HTMLElement)).toEqual([t('notGettingCost.none')]);
  });

  it('offers it only for a line with some left to get', async () => {
    await setupMarks({ mode: 'new', tripId, ingredientId: beans.id });
    expect(notGetting()).toBeNull();
  });

  it('isn’t offered for something else', async () => {
    await setupMarks({ mode: 'new', tripId, ingredientId: null });

    expect(notGetting()).toBeNull();
  });

  it('isn’t offered from Buy now', async () => {
    await setupMarks({
      mode: 'new',
      tripId,
      ingredientId: beans.id,
      buyNow: true,
      later: [{ trip, quantity: 1 }]
    });

    expect(notGetting()).toBeNull();
  });

  it('isn’t offered when editing a purchase', async () => {
    await setupMarks({ mode: 'edit', purchaseId: purchase.id }, { stockChanges: [purchase] });

    expect(notGetting()).toBeNull();
  });

  it('writes one not getting change at version 0, and closes', async () => {
    const onwrite = vi.fn();
    const { user, reply, writes, opener } = await setupMarks(unrecorded, { onwrite });
    reply('PUT', stored);

    await user.click(notGetting() as HTMLElement);

    expect(screen.queryByRole('dialog')).toBeNull();
    expect(document.activeElement).toBe(opener);
    await expect.poll(writes).toHaveLength(1);
    const [put] = writes();
    expect(put?.method).toBe('PUT');
    expect(put?.path).toMatch(new RegExp(`^/holidays/${holidayId}/stock-changes/`));
    expect(put?.path.split('/').at(-1)).toMatch(uuidV7);
    expect(put?.body).toEqual({ kind: 'notGetting', tripId, ingredientId: beans.id, version: 0 });
    expect(onwrite).toHaveBeenCalledWith(beans.id, expect.any(Promise));
  });

  describe('a line marked not getting', () => {
    const marked = {
      mode: 'notGetting',
      tripId,
      ingredientId: beans.id,
      line: { listQuantity: 2, recordedQuantity: 0 }
    } as const;

    it('says it isn’t being got on this trip, with Get it after all', async () => {
      await setupMarks(marked, { stockChanges: [mark('1')] });

      const dialog = screen.getByRole('dialog', {
        name: t('purchase.sheet.notGettingTitle', { ingredient: 'Beans' })
      });
      expect(within(dialog).getByText(t('purchase.sheet.notGettingIt'))).toBeTruthy();
      expect(button(t('purchase.sheet.getAfterAll'))).toBeTruthy();
      expect(notGetting()).toBeNull();
    });

    it('says what was got when the rest isn’t being got', async () => {
      await setupMarks(
        { ...marked, line: { listQuantity: 2, recordedQuantity: 1 } },
        { stockChanges: [{ ...purchase, quantity: 1 }, mark('1')] }
      );

      expect(
        screen.getByText(
          t('purchase.sheet.notGettingTheRest', { recorded: '1', quantity: '2', unit: 'can' })
        )
      ).toBeTruthy();
    });

    it('deletes every mark for the trip and ingredient on Get it after all, and closes', async () => {
      const onwrite = vi.fn();
      const { user, reply, writes, opener } = await setupMarks(marked, {
        onwrite,
        stockChanges: [
          mark('1'),
          mark('2'),
          mark('3', { ingredientId: milk.id }),
          mark('4', { tripId: '0190a0b0-0000-7000-8000-0000000000b9' })
        ]
      });
      reply('DELETE', new Response(null, { status: 204 }), new Response(null, { status: 204 }));

      await user.click(button(t('purchase.sheet.getAfterAll')));

      expect(screen.queryByRole('dialog')).toBeNull();
      expect(document.activeElement).toBe(opener);
      await expect.poll(writes).toHaveLength(2);
      expect(writes().map((write) => [write.method, write.path])).toEqual([
        ['DELETE', `/holidays/${holidayId}/stock-changes/${mark('1').id}`],
        ['DELETE', `/holidays/${holidayId}/stock-changes/${mark('2').id}`]
      ]);
      expect(onwrite).toHaveBeenCalledWith(beans.id, expect.any(Promise));
    });

    it('closes on Close, sending nothing', async () => {
      const { user, writes, opener } = await setupMarks(marked, { stockChanges: [mark('1')] });

      await user.click(button(t('purchase.sheet.close')));

      expect(screen.queryByRole('dialog')).toBeNull();
      expect(document.activeElement).toBe(opener);
      expect(writes()).toEqual([]);
    });
  });
});
