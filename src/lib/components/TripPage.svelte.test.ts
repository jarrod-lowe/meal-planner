import '#lib/test/dialog.js';
import { fireEvent, render, screen, within } from '@testing-library/svelte';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import type { Schemas } from '#lib/api/client.js';
import { t } from '#lib/i18n/en.js';
import { SHOP_SECTIONS } from '#lib/model/sections.js';
import { shoppingListGroups, shoppingListText } from '#lib/plan/shopping-list.js';
import type { NavigatorLike } from './share-list.js';
import { PlanStore } from '#lib/stores/plan.svelte.js';
import { TripViewStore } from '#lib/stores/trip-view.svelte.js';
import type { TripView, TripViewStorage } from '#lib/trip-view.js';
import { Users } from '#lib/stores/users.svelte.js';
import {
  apiError,
  ingredient,
  json,
  loadedCatalogue,
  recipe,
  stored
} from '#lib/test/catalogue.js';
import { facts, holidayId, loadedHoliday, meta } from '#lib/test/holiday.js';
import TripPage from './TripPage.svelte';

const cerealBox = ingredient('Cereal', 'box');
const cerealKg = ingredient('Cereal', 'kg');
const beans = ingredient('Beans', 'can');
const milk = ingredient('Milk', 'l', { shopSection: 'dairy' });
const flour = ingredient('Flour', 'kg', { shopSection: 'bakery' });
const breakfast = recipe('Breakfast', {
  servings: 1,
  lines: [
    { ingredientId: cerealKg.id, quantity: 0.1 },
    { ingredientId: cerealBox.id, quantity: 1 },
    { ingredientId: beans.id, quantity: 2 },
    { ingredientId: milk.id, quantity: 0.5 },
    { ingredientId: flour.id, quantity: 1 / 3 }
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
const meal: Schemas['Meal'] = {
  id: '0190a0b0-0000-7000-8000-0000000000c1',
  name: 'Breakfast',
  slot: 'breakfast',
  recipeId: breakfast.id,
  mealtimes: [
    {
      id: '0190a0b0-0000-7000-8000-0000000000d1',
      at: '2027-01-02T08:00',
      attendeeIds: [ann.id],
      cookIds: [],
      helpYourself: false
    }
  ],
  version: 1,
  ...meta
};
const trip = (overrides: Partial<Schemas['ShoppingTrip']> = {}): Schemas['ShoppingTrip'] => ({
  id: '0190a0b0-0000-7000-8000-0000000000f1',
  name: 'Big shop',
  at: '2027-01-01T10:00',
  sections: [...SHOP_SECTIONS],
  status: 'planned',
  version: 1,
  ...meta,
  ...overrides
});

async function setup(
  options: {
    trips?: Schemas['ShoppingTrip'][];
    tripId?: string;
    stockChanges?: Schemas['StockChange'][];
    extraIngredients?: Schemas['Ingredient'][];
    extraRecipes?: Schemas['Recipe'][];
    meals?: Schemas['Meal'][];
    /** The view to start from; the default is **To get** and **Sections**. */
    view?: Partial<TripView>;
    /** Where the view is kept; none by default. */
    storage?: TripViewStorage;
  } = {}
) {
  const writeText = vi.fn<(text: string) => Promise<void>>(async () => {});
  const nav: NavigatorLike = { clipboard: { writeText } };
  const holiday = await loadedHoliday(
    facts({
      attendees: [ann],
      meals: options.meals ?? [meal],
      trips: options.trips ?? [trip()],
      stockChanges: options.stockChanges ?? []
    })
  );
  const catalogue = await loadedCatalogue({
    recipes: [breakfast, ...(options.extraRecipes ?? [])],
    ingredients: [cerealBox, cerealKg, beans, milk, flour, ...(options.extraIngredients ?? [])]
  });
  const now = { current: '2026-12-27T12:00' };
  const plan = new PlanStore({ holiday: holiday.store, catalogue: catalogue.store, now });
  const users = new Users({ get: () => Promise.resolve({ users: [] }) });
  const tripView = new TripViewStore(options.storage);
  if (options.view?.showGot !== undefined) tripView.showGot = options.view.showGot;
  if (options.view?.bySection !== undefined) tripView.bySection = options.view.bySection;
  render(TripPage, {
    tripId: options.tripId ?? trip().id,
    store: holiday.store,
    catalogue: catalogue.store,
    plan,
    now,
    users,
    tripView,
    nav
  });
  const user = userEvent.setup();
  const writes = () => holiday.requests.filter((r) => r.method !== 'GET');
  return { ...holiday, user, writes, writeText, plan, catalogue, tripView };
}

/** **All**, for tests of lines already got when the page opens. */
const all: Partial<TripView> = { showGot: true };
const text = (element: HTMLElement) => element.textContent?.replace(/\s+/g, ' ').trim() ?? '';
const section = (name: string) =>
  screen.getByRole('region', { name: t(`shopSections.${name}` as 'shopSections.pantry') });

describe('TripPage', () => {
  it('heads the page with the trip’s name, day and time, and its sections', async () => {
    await setup({ trips: [trip({ sections: ['dairy', 'bakery'] })] });

    expect(screen.getByRole('heading', { level: 1, name: 'Big shop' })).toBeTruthy();
    expect(screen.getByText(t('trip.at', { day: 'Fri 1 Jan', time: '10:00' }))).toBeTruthy();
    expect(screen.getByText('Bakery, Dairy')).toBeTruthy();
  });

  it('says "All sections" for a trip that covers every one', async () => {
    await setup();

    expect(screen.getByText(t('trip.allSections'))).toBeTruthy();
  });

  it('links to the trip’s sheet on the trips list, and back to the list', async () => {
    await setup();

    expect(screen.getByRole('link', { name: t('trip.edit') }).getAttribute('href')).toBe(
      `/holidays/${holidayId}/trips?edit=${trip().id}`
    );
    expect(screen.getByRole('link', { name: t('trip.back') }).getAttribute('href')).toBe(
      `/holidays/${holidayId}/trips`
    );
  });

  it('groups the list by section in SHOP_SECTIONS order, with quantities in the display format', async () => {
    await setup();

    const headings = screen.getAllByRole('heading', { level: 3 }).map(text);
    expect(headings).toEqual(['Bakery', 'Dairy', 'Pantry']);
    expect(within(section('bakery')).getAllByRole('listitem').map(text)).toEqual([
      'Flour 0.33 kg Got it'
    ]);
    expect(within(section('dairy')).getAllByRole('listitem').map(text)).toEqual([
      'Milk 0.5 l Got it'
    ]);
    // Same-named ingredients side by side, by unit.
    expect(within(section('pantry')).getAllByRole('listitem').map(text)).toEqual([
      'Beans 2 can Got it',
      'Cereal 1 box Got it',
      'Cereal 0.1 kg Got it'
    ]);
  });

  it('lists only the sections the trip covers', async () => {
    await setup({ trips: [trip({ sections: ['dairy'] })] });

    expect(screen.getAllByRole('heading', { level: 3 }).map(text)).toEqual(['Dairy']);
  });

  it('says "Nothing to buy on this trip" when its list is empty', async () => {
    await setup({ trips: [trip({ sections: ['frozen'] })] });

    expect(screen.getByText(t('trip.empty'))).toBeTruthy();
    expect(screen.queryAllByRole('listitem')).toEqual([]);
  });

  it('says "Can’t find this trip" for an unknown trip, with a link back to the list', async () => {
    await setup({ tripId: '0190a0b0-0000-7000-8000-0000000000ff' });

    expect(screen.getByRole('heading', { level: 1, name: t('trip.notFoundHeading') })).toBeTruthy();
    expect(screen.getByRole('alert').textContent).toContain(t('trip.notFound'));
    expect(screen.getByRole('link', { name: t('trip.back') }).getAttribute('href')).toBe(
      `/holidays/${holidayId}/trips`
    );
    expect(screen.queryByRole('link', { name: t('trip.edit') })).toBeNull();
  });
});

const gotIt = (name: string) =>
  screen.getByRole<HTMLButtonElement>('button', {
    name: t('shopping.gotItLabel', { ingredient: name })
  });
const button = (name: string | RegExp) => screen.getByRole<HTMLButtonElement>('button', { name });
const line = (sectionName: string, name: string) => {
  const item = within(section(sectionName))
    .getAllByRole('listitem')
    .find((li) => li.textContent?.includes(name));
  if (!item) throw new Error(`no line for ${name}`);
  return item;
};
const purchaseOf = (
  ingredientId: string,
  quantity: number,
  id = '0190a0b0-0000-7000-8000-0000000000e1'
): Schemas['Purchase'] => ({
  id,
  kind: 'purchase',
  tripId: trip().id,
  ingredientId,
  quantity,
  version: 1,
  ...meta
});

describe('TripPage, shopping mode', () => {
  it('opens the Got it sheet from a line, prefilled with its list quantity', async () => {
    const { user } = await setup();

    await user.click(gotIt('Beans'));

    expect(
      screen.getByRole('dialog', { name: t('purchase.sheet.title', { ingredient: 'Beans' }) })
    ).toBeTruthy();
    expect(screen.getByLabelText<HTMLInputElement>(t('purchase.sheet.quantity')).value).toBe('2');
  });

  it('shows the tick and "Got 2 can" once saved, with no Got it', async () => {
    const { user, reply } = await setup();
    reply('PUT', stored);

    await user.click(gotIt('Beans'));
    await user.click(button(t('purchase.sheet.save')));

    const beansLine = line('pantry', 'Beans');
    expect(
      within(beansLine).getByText(t('purchase.got', { quantity: '2', unit: 'can' }))
    ).toBeTruthy();
    expect(within(beansLine).getByText(t('shopping.tick')).getAttribute('aria-hidden')).toBe(
      'true'
    );
    expect(within(beansLine).queryByRole('button', { name: /^Got it/ })).toBeNull();
  });

  it('shows a pending write on its line, busy and aria-disabled, so a second tap sends nothing', async () => {
    const { user, reply, writes } = await setup();
    let answer: (response: Response) => void = () => {};
    reply(
      'PUT',
      new Promise<Response>((resolve) => {
        answer = resolve;
      })
    );

    await user.click(gotIt('Beans'));
    await user.click(button(t('purchase.sheet.save')));

    const beansLine = line('pantry', 'Beans');
    expect(beansLine.getAttribute('aria-busy')).toBe('true');
    expect(within(beansLine).getByText(t('shopping.saving'))).toBeTruthy();
    const target = within(beansLine).getByRole<HTMLButtonElement>('button');
    expect(target.getAttribute('aria-disabled')).toBe('true');
    await user.click(target);
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(writes()).toHaveLength(1);

    answer(json(200, { ...purchaseOf(beans.id, 2), id: writes()[0]?.path.split('/').at(-1) }));
    await expect.poll(() => line('pantry', 'Beans').getAttribute('aria-busy')).toBeNull();
    expect(
      within(line('pantry', 'Beans')).getByRole('button').getAttribute('aria-disabled')
    ).toBeNull();
  });

  it('opens a recorded line’s purchases on a tap', async () => {
    const { user } = await setup({ stockChanges: [purchaseOf(beans.id, 2)], view: all });

    const beansLine = line('pantry', 'Beans');
    expect(
      within(beansLine).getByText(t('purchase.got', { quantity: '2', unit: 'can' }))
    ).toBeTruthy();
    await user.click(within(beansLine).getByRole('button'));

    expect(
      screen.getByRole('dialog', { name: t('purchase.sheet.lineTitle', { ingredient: 'Beans' }) })
    ).toBeTruthy();
    expect(screen.getByRole('button', { name: t('purchase.sheet.gotMore') })).toBeTruthy();
  });

  it('shows a done trip read-only: what was planned and got, "Not bought", and Finished', async () => {
    await setup({
      trips: [trip({ status: 'done' })],
      stockChanges: [purchaseOf(beans.id, 2)]
    });

    expect(screen.queryByRole('button', { name: /^Got it/ })).toBeNull();
    expect(screen.queryByRole('button', { name: t('shopping.addSomethingElse') })).toBeNull();
    expect(screen.queryByRole('button', { name: t('shopping.finish') })).toBeNull();
    expect(screen.getByText(t('shopping.finished'))).toBeTruthy();
    expect(text(line('pantry', 'Beans'))).toBe('Beans 2 can ✓ Got 2 can');
    expect(within(line('pantry', 'Beans')).queryByRole('button')).toBeNull();
    expect(text(line('bakery', 'Flour'))).toBe(`Flour 0.33 kg ${t('purchase.notBought')}`);
  });
});

describe('TripPage, copy the list', () => {
  const copy = () => screen.queryByRole('button', { name: t('shopping.copyList') });

  it('shows Copy list by the Shopping list heading on a planned trip with unrecorded lines', async () => {
    await setup();

    expect(screen.getByRole('heading', { level: 2, name: t('trip.listHeading') })).toBeTruthy();
    expect(copy()).toBeTruthy();
  });

  it('shows it when the only line left is short', async () => {
    await setup({
      trips: [trip({ sections: ['dairy'] })],
      stockChanges: [purchaseOf(milk.id, 0.2)]
    });

    expect(copy()).toBeTruthy();
  });

  it('hides it on a done trip', async () => {
    await setup({ trips: [trip({ status: 'done' })] });

    expect(copy()).toBeNull();
  });

  it('hides it when every line is got', async () => {
    await setup({
      trips: [trip({ sections: ['dairy'] })],
      stockChanges: [purchaseOf(milk.id, 0.5)]
    });

    expect(copy()).toBeNull();
  });

  it('copies exactly the list’s text: what’s left to buy, by section', async () => {
    const shop = trip({ sections: ['dairy', 'bakery'] });
    const { user, writeText, plan, catalogue } = await setup({
      trips: [shop],
      stockChanges: [purchaseOf(milk.id, 0.2)]
    });

    await user.click(button(t('shopping.copyList')));

    const groups = shoppingListGroups(
      plan.plan?.shoppingLists.get(shop.id) ?? [],
      catalogue.store.ingredients,
      { tripId: shop.id, status: 'planned', stockChanges: [purchaseOf(milk.id, 0.2)] }
    );
    expect(writeText).toHaveBeenCalledTimes(1);
    expect(writeText).toHaveBeenCalledWith(shoppingListText(shop, groups));
    expect(writeText.mock.calls[0]?.[0]).toBe(
      'Big shop · Fri 1 Jan 10:00\n\nBakery\n- Flour, 0.33 kg\n\nDairy\n- Milk, 0.3 l'
    );
  });
});

describe('TripPage, add something else', () => {
  const chocolate = ingredient('Chocolate', 'bar');

  async function addSomethingElse(user: ReturnType<typeof userEvent.setup>, query: string) {
    await user.click(button(t('shopping.addSomethingElse')));
    const picker = screen.getByRole('combobox', { name: t('purchase.sheet.ingredient') });
    await expect.poll(() => document.activeElement).toBe(picker);
    await user.keyboard(`${query}{ArrowDown}{Enter}`);
    await user.click(button(t('purchase.sheet.save')));
  }

  it('records an extra purchase for an ingredient the trip doesn’t list, and its line appears', async () => {
    const { user, reply, writes } = await setup({ extraIngredients: [chocolate] });
    reply('PUT', stored);

    await addSomethingElse(user, 'chocolate');

    await expect.poll(writes).toHaveLength(1);
    expect(writes()[0]?.body).toMatchObject({ ingredientId: chocolate.id, quantity: 1 });
    expect(
      within(line('pantry', 'Chocolate')).getByText(
        t('purchase.gotExtra', { quantity: '1', unit: 'bar' })
      )
    ).toBeTruthy();
  });

  it('adds to a line already on the list', async () => {
    const { user, reply } = await setup();
    reply('PUT', stored);

    await addSomethingElse(user, 'beans');

    expect(
      within(line('pantry', 'Beans')).getByText(
        t('purchase.gotAlready', { quantity: '1', unit: 'can' })
      )
    ).toBeTruthy();
  });
});

describe('TripPage, finish and reopen', () => {
  const shop = trip();
  // A friend got everything but the flour meanwhile.
  const friends = [
    purchaseOf(cerealBox.id, 1, '0190a0b0-0000-7000-8000-0000000000e5'),
    purchaseOf(cerealKg.id, 0.1, '0190a0b0-0000-7000-8000-0000000000e6'),
    purchaseOf(beans.id, 2, '0190a0b0-0000-7000-8000-0000000000e7'),
    purchaseOf(milk.id, 0.5, '0190a0b0-0000-7000-8000-0000000000e8')
  ];

  it('finishes at once when every line is bought in full, after a refetch', async () => {
    const dairy = trip({ sections: ['dairy'] });
    const { user, reply, requests, writes } = await setup({
      trips: [dairy],
      stockChanges: [purchaseOf(milk.id, 0.5)]
    });
    reply(
      `GET /holidays/${holidayId}`,
      json(
        200,
        facts({
          attendees: [ann],
          meals: [meal],
          trips: [dairy],
          stockChanges: [purchaseOf(milk.id, 0.5)]
        })
      )
    );
    reply('PUT', stored);

    await user.click(button(t('shopping.finish')));

    await expect.poll(writes).toHaveLength(1);
    expect(requests[0]?.method).toBe('GET');
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(writes()[0]).toEqual({
      method: 'PUT',
      path: `/holidays/${holidayId}/trips/${dairy.id}`,
      body: {
        name: 'Big shop',
        at: dairy.at,
        sections: ['dairy'],
        status: 'done',
        version: 1
      }
    });
  });

  it('waits for a pending purchase before refetching, so a failed one counts as short', async () => {
    const dairy = trip({ sections: ['dairy'] });
    const { user, reply, requests, writes } = await setup({ trips: [dairy] });
    let answer: (response: Response) => void = () => {};
    reply(
      'PUT',
      new Promise<Response>((resolve) => {
        answer = resolve;
      })
    );
    reply(
      `GET /holidays/${holidayId}`,
      json(200, facts({ attendees: [ann], meals: [meal], trips: [dairy] }))
    );

    await user.click(gotIt('Milk'));
    await user.click(button(t('purchase.sheet.save')));
    await user.click(button(t('shopping.finish')));

    expect(button(t('shopping.finish')).getAttribute('aria-busy')).toBe('true');
    expect(requests.map((r) => r.method)).toEqual(['PUT']);

    answer(apiError(400, 'validation'));

    const dialog = await screen.findByRole('dialog', {
      name: t('finishSummary.title', { trip: 'Big shop' })
    });
    expect(within(dialog).getByText('Milk: 0.5 l not bought')).toBeTruthy();
    expect(requests.map((r) => r.method)).toEqual(['PUT', 'GET']);
    expect(writes()).toHaveLength(1);
  });

  it('refetches first, then summarises what’s short; Keep shopping sends nothing', async () => {
    const { user, reply, requests } = await setup({ trips: [shop] });
    reply(
      `GET /holidays/${holidayId}`,
      json(
        200,
        facts({
          attendees: [ann],
          meals: [meal],
          trips: [shop],
          stockChanges: friends
        })
      )
    );

    await user.click(button(t('shopping.finish')));

    const dialog = await screen.findByRole('dialog', {
      name: t('finishSummary.title', { trip: 'Big shop' })
    });
    expect(requests.map((r) => r.method)).toEqual(['GET']);
    expect(within(dialog).getByText('1 item not bought; this creates 1 shortfall')).toBeTruthy();
    expect(within(dialog).getByText('Flour: 0.33 kg not bought')).toBeTruthy();
    expect(within(dialog).getByText('Breakfast · Sat 2 Jan 08:00')).toBeTruthy();

    await user.click(within(dialog).getByRole('button', { name: t('finishSummary.keepShopping') }));

    expect(screen.queryByRole('dialog')).toBeNull();
    expect(requests.map((r) => r.method)).toEqual(['GET']);
  });

  it('finishes from the summary, sending done with the version shown', async () => {
    const { user, reply, writes } = await setup({ trips: [shop] });
    reply(
      `GET /holidays/${holidayId}`,
      json(200, facts({ attendees: [ann], meals: [meal], trips: [shop] }))
    );
    reply('PUT', stored);

    await user.click(button(t('shopping.finish')));
    const dialog = await screen.findByRole('dialog');
    await user.click(within(dialog).getByRole('button', { name: t('finishSummary.finish') }));

    await expect.poll(writes).toHaveLength(1);
    expect(writes()[0]?.body).toMatchObject({ status: 'done', version: 1 });
    await expect.poll(() => screen.queryByText(t('shopping.finished'))).toBeTruthy();
  });

  it('reopens a done trip at once', async () => {
    const done = trip({ status: 'done', version: 4 });
    const { user, reply, writes } = await setup({ trips: [done] });
    reply('PUT', stored);

    await user.click(button(t('shopping.reopen')));

    await expect.poll(writes).toHaveLength(1);
    expect(writes()[0]).toMatchObject({
      method: 'PUT',
      path: `/holidays/${holidayId}/trips/${done.id}`,
      body: { status: 'planned', version: 4 }
    });
    expect(screen.getByRole('button', { name: t('shopping.finish') })).toBeTruthy();
  });
});

describe('TripPage, focus', () => {
  const chocolate = ingredient('Chocolate', 'bar');
  const removeLabel = (quantity: string, unit: string) =>
    t('purchase.sheet.removePurchase', { quantity, unit, name: t('purchase.sheet.someone') });
  const lineButton = (sectionName: string, name: string) =>
    within(line(sectionName, name)).getByRole('button');

  it('moves focus from Got it to the recorded line once a purchase is saved, while it’s pending', async () => {
    const { user, reply } = await setup();
    reply('PUT', new Promise<Response>(() => {}));

    gotIt('Beans').focus();
    await user.keyboard('{Enter}');
    await user.keyboard('{Enter}');

    await expect.poll(() => screen.queryByRole('dialog')).toBeNull();
    await expect.poll(() => document.activeElement).toBe(lineButton('pantry', 'Beans'));
    expect(text(line('pantry', 'Beans'))).toContain(
      t('purchase.got', { quantity: '2', unit: 'can' })
    );
  });

  it('moves focus from the recorded line to Got it once its last purchase is removed', async () => {
    const { user, reply } = await setup({ stockChanges: [purchaseOf(beans.id, 2)], view: all });
    reply('DELETE', new Response(null, { status: 204 }));

    lineButton('pantry', 'Beans').focus();
    await user.keyboard('{Enter}');
    await user.click(button(removeLabel('2', 'can')));

    await expect.poll(() => screen.queryByRole('dialog')).toBeNull();
    await expect.poll(() => document.activeElement).toBe(gotIt('Beans'));
  });

  it('moves focus to Got it when the last purchase is removed from its edit form', async () => {
    const { user, reply } = await setup({ stockChanges: [purchaseOf(beans.id, 2)], view: all });
    reply('DELETE', new Response(null, { status: 204 }));

    lineButton('pantry', 'Beans').focus();
    await user.keyboard('{Enter}');
    await user.click(
      button(
        t('purchase.sheet.editPurchase', {
          quantity: '2',
          unit: 'can',
          name: t('purchase.sheet.someone')
        })
      )
    );
    await user.click(button(t('purchase.sheet.remove')));

    await expect.poll(() => screen.queryByRole('dialog')).toBeNull();
    await expect.poll(() => document.activeElement).toBe(gotIt('Beans'));
  });

  it('moves focus to Add something else when removing an extra line’s last purchase drops the line', async () => {
    const { user, reply } = await setup({
      extraIngredients: [chocolate],
      stockChanges: [purchaseOf(chocolate.id, 1)],
      view: all
    });
    reply('DELETE', new Response(null, { status: 204 }));

    lineButton('pantry', 'Chocolate').focus();
    await user.keyboard('{Enter}');
    await user.click(button(removeLabel('1', 'bar')));

    await expect.poll(() => screen.queryByRole('dialog')).toBeNull();
    expect(screen.queryByText('Chocolate')).toBeNull();
    await expect.poll(() => document.activeElement).toBe(button(t('shopping.addSomethingElse')));
  });
});

describe('TripPage, later trips', () => {
  const yoghurt = ingredient('Yoghurt', 'pot', { shopSection: 'dairy' });
  const snack = recipe('Snack', {
    servings: 1,
    lines: [
      { ingredientId: milk.id, quantity: 2 },
      { ingredientId: yoghurt.id, quantity: 1 }
    ]
  });
  const snacks: Schemas['Meal'] = {
    id: '0190a0b0-0000-7000-8000-0000000000c2',
    name: 'Snacks',
    slot: 'snacks',
    recipeId: snack.id,
    mealtimes: ['2027-01-06T08:00', '2027-01-12T08:00'].map((at, index) => ({
      id: `0190a0b0-0000-7000-8000-0000000000d${index + 2}`,
      at,
      attendeeIds: [ann.id],
      cookIds: [],
      helpYourself: false
    })),
    version: 1,
    ...meta
  };
  /** Fri 1 Jan, covering dairy only. */
  const big = trip({ sections: ['dairy'] });
  /** Tue 5 Jan: 4 days on. */
  const tuesday = trip({
    id: '0190a0b0-0000-7000-8000-0000000000f2',
    name: 'Top-up',
    at: '2027-01-05T10:00'
  });
  /** Mon 11 Jan: 10 days on. */
  const far = trip({
    id: '0190a0b0-0000-7000-8000-0000000000f3',
    name: 'Last shop',
    at: '2027-01-11T10:00'
  });
  const later = (trips: Schemas['ShoppingTrip'][]) =>
    setup({ trips, meals: [meal, snacks], extraIngredients: [yoghurt], extraRecipes: [snack] });

  it('shows one later trip’s quantity under a listed line, keeping its Got it', async () => {
    await later([big, tuesday]);

    const milkLine = line('dairy', 'Milk');
    expect(text(milkLine)).toBe(
      `Milk 0.5 l Got it ${t('later.one', { quantity: '4 l', day: 'Tue' })}`
    );
    expect(milkLine.lastElementChild?.className).toContain('later-box');
    expect(gotIt('Milk')).toBeTruthy();
  });

  it('lists each of several later trips, with a far one’s distance in the warning colour', async () => {
    await later([big, tuesday, far]);

    const milkLine = line('dairy', 'Milk');
    expect(text(milkLine)).toContain(t('later.several', { quantity: '4 l' }));
    expect(text(milkLine)).toContain(t('later.trip', { quantity: '2 l', day: 'Tue' }));
    expect(text(milkLine)).toContain(
      `${t('later.trip', { quantity: '2 l', day: 'Mon 11 Jan' })}${t('later.distance', { distance: 'in 10 days' }).trimEnd()}`
    );
    expect(within(milkLine).getByText('in 10 days', { exact: false }).className).toContain('far');
  });

  it('keeps each phrase of a later line in its own element, so a line breaks only between them', async () => {
    await later([big, tuesday, far]);

    const milkLine = line('dairy', 'Milk');
    const phrase = (text: string) => within(milkLine).getByText(text).className;
    expect(phrase(t('later.several', { quantity: '4 l' }))).toContain('phrase');
    expect(phrase(t('later.trip', { quantity: '2 l', day: 'Tue' }))).toContain('phrase');
    expect(phrase(t('later.trip', { quantity: '2 l', day: 'Mon 11 Jan' }))).toContain('phrase');
    expect(phrase(t('later.distance', { distance: 'in 10 days' }).trim())).toContain('phrase');
  });

  it('puts a recorded line’s box last in its button, under the name and what was bought', async () => {
    await setup({
      trips: [big, tuesday],
      meals: [meal, snacks],
      extraIngredients: [yoghurt],
      extraRecipes: [snack],
      stockChanges: [purchaseOf(milk.id, 0.5)],
      view: all
    });

    const recorded = within(line('dairy', 'Milk')).getAllByRole('button')[0];
    expect(recorded?.lastElementChild?.className).toContain('later-box');
  });

  it('keeps a listed line’s one later trip apart from its distance', async () => {
    await later([big, tuesday]);

    expect(
      within(line('dairy', 'Milk')).getByText(t('later.one', { quantity: '4 l', day: 'Tue' }))
        .className
    ).toContain('phrase');
  });

  it('keeps a later-only row’s phrases in their own elements', async () => {
    await later([big, tuesday, far]);

    const row = line('dairy', 'Yoghurt');
    expect(within(row).getByText(t('later.notOnTrip')).className).toContain('phrase');
    expect(
      within(row).getByText(t('later.trip', { quantity: '1 pot', day: 'Tue' })).className
    ).toContain('phrase');
  });

  it('shows an ingredient only later trips want as a row with Buy now', async () => {
    await later([big, tuesday, far]);

    const row = line('dairy', 'Yoghurt');
    expect(text(row)).toContain(t('later.notOnTrip'));
    expect(row.lastElementChild?.className).toContain('later-text');
    expect(text(row)).toContain(t('later.trip', { quantity: '1 pot', day: 'Tue' }));
    expect(text(row)).toContain('2 pot');
    expect(
      within(row)
        .getByRole('button', { name: t('later.buyNowLabel', { ingredient: 'Yoghurt' }) })
        .textContent?.trim()
    ).toBe(t('later.buyNow'));
  });

  it('says "For Tue" on a later-only row for one later trip', async () => {
    await later([big, tuesday]);

    expect(text(line('dairy', 'Yoghurt'))).toContain(t('later.forOne', { day: 'Tue' }));
  });

  it('opens the sheet for a new purchase from Buy now, prefilled with the first later trip’s quantity', async () => {
    const { user } = await later([big, tuesday, far]);

    await user.click(button(t('later.buyNowLabel', { ingredient: 'Yoghurt' })));

    expect(
      screen.getByRole('dialog', {
        name: t('purchase.sheet.buyNowTitle', { ingredient: 'Yoghurt' })
      })
    ).toBeTruthy();
    expect(screen.getByLabelText<HTMLInputElement>(t('purchase.sheet.quantity')).value).toBe('1');
  });

  it('offers the later trips’ totals in the Got it sheet', async () => {
    const { user } = await later([big, tuesday, far]);

    await user.click(gotIt('Milk'));

    expect(
      screen.getByRole('radio', {
        name: t('purchase.sheet.alsoFor', { quantity: '2.5 l', day: 'Tue' })
      })
    ).toBeTruthy();
  });

  it('shows a part-bought line’s later box under it, as on a line with nothing bought', async () => {
    await setup({
      trips: [big, tuesday],
      meals: [meal, snacks],
      extraIngredients: [yoghurt],
      extraRecipes: [snack],
      stockChanges: [purchaseOf(milk.id, 0.25)]
    });

    const milkLine = line('dairy', 'Milk');
    expect(text(milkLine)).toBe(
      `Milk 0.25 l Got it ${t('purchase.gotAlready', { quantity: '0.25', unit: 'l' })} ${t('later.one', { quantity: '4 l', day: 'Tue' })}`
    );
    expect(milkLine.lastElementChild?.className).toContain('later-box');
  });

  it('shows a done trip with no later items', async () => {
    await later([{ ...big, status: 'done' }, tuesday, far]);

    expect(screen.queryByText(/for Tue/)).toBeNull();
    expect(screen.queryByText('Yoghurt')).toBeNull();
    expect(screen.queryByRole('button', { name: /^Buy now/ })).toBeNull();
  });

  it('leaves the item count and the shared list as they were', async () => {
    const { user, writeText } = await later([big, tuesday]);

    await user.click(button(t('shopping.copyList')));

    expect(writeText.mock.calls[0]?.[0]).not.toContain('Yoghurt');
  });
});

describe('TripPage, food that would go off', () => {
  const lettuce = ingredient('Lettuce', 'head', { shopSection: 'produce', keepsDays: 3 });
  const freshMilk = ingredient('Fresh milk', 'l', { shopSection: 'dairy', keepsDays: 4 });
  const salad = recipe('Salad', {
    servings: 1,
    lines: [{ ingredientId: lettuce.id, quantity: 1 }]
  });
  const cereal = recipe('Cereal', {
    servings: 1,
    lines: [{ ingredientId: freshMilk.id, quantity: 1 }]
  });
  const mealOf = (
    id: string,
    slot: Schemas['Meal']['slot'],
    recipeId: string,
    times: string[]
  ): Schemas['Meal'] => ({
    id,
    name: '',
    slot,
    recipeId,
    mealtimes: times.map((at, index) => ({
      id: `${id.slice(0, -2)}${String(index + 10)}`,
      at,
      attendeeIds: [ann.id],
      cookIds: [],
      helpYourself: false
    })),
    version: 1,
    ...meta
  });
  const days = (from: number, to: number, time: string) =>
    Array.from({ length: to - from + 1 }, (_, i) => {
      const day = from + i;
      return day <= 31 ? `2026-12-${String(day)}T${time}` : `2027-01-0${String(day - 31)}T${time}`;
    });
  /** Lunches Sun 27 Dec to Fri 1 Jan, each 1 head of lettuce. */
  const lunches = (to = 32) =>
    mealOf('0190a0b0-0000-7000-8000-0000000001c1', 'lunch', salad.id, days(27, to, '12:00'));
  /** Breakfasts Sun 27 Dec to Sat 2 Jan, each 1 l of milk. */
  const breakfasts = mealOf(
    '0190a0b0-0000-7000-8000-0000000002c1',
    'breakfast',
    cereal.id,
    days(27, 33, '08:00')
  );
  /** Sat 26 Dec, covering everything. */
  const big = trip({ at: '2026-12-26T10:00' });
  /** Wed 30 Dec, dairy only. */
  const corner = trip({
    id: '0190a0b0-0000-7000-8000-0000000000f2',
    name: 'Corner dairy',
    at: '2026-12-30T10:00',
    sections: ['dairy']
  });
  /** Sat 2 Jan, produce only. */
  const produce = trip({
    id: '0190a0b0-0000-7000-8000-0000000000f3',
    name: 'Produce',
    at: '2027-01-02T10:00',
    sections: ['produce']
  });
  const goingOff = (meals: Schemas['Meal'][], trips = [big, corner, produce]) =>
    setup({
      trips,
      meals,
      extraIngredients: [lettuce, freshMilk],
      extraRecipes: [salad, cereal]
    });

  it('says how much of a line is for a run of days past its keep time, with a warning bar', async () => {
    await goingOff([lunches(), breakfasts]);

    const row = line('produce', 'Lettuce');
    expect(text(row)).toBe(
      'Lettuce 6 head Got it 3 head is for Wed\u2060–\u2060Fri, past its 3 days'
    );
    expect(row.className).toContain('stale');
    // On its own row under the line, the full width, after the line's controls.
    expect(row.lastElementChild?.className).toContain('later-box');
  });

  it('names one day', async () => {
    await goingOff([lunches(30)]);

    expect(text(line('produce', 'Lettuce'))).toContain(
      t('freshness.staleFor', { quantity: '1 head', days: 'Wed', past: 'past its 3 days' })
    );
  });

  it('leaves a line with no stale use unchanged', async () => {
    await goingOff([lunches(29)]);

    const row = line('produce', 'Lettuce');
    expect(text(row)).toBe('Lettuce 3 head Got it');
    expect(row.className).not.toContain('stale');
  });

  it('warns that a later trip’s share would be off, and from when it would be fresh', async () => {
    await goingOff([breakfasts]);

    const row = line('dairy', 'Fresh milk');
    expect(text(row)).toContain(
      `${t('later.one', { quantity: '3 l', day: 'Wed' })}${t('later.distance', {
        distance: 'would be past its 4 days'
      }).trimEnd()}`
    );
    expect(text(row)).toContain('Fresh if bought Tue 29 Dec or later');
    expect(row.className).not.toContain('stale');
  });

  it('keeps a later trip’s share and that it would be off as separate phrases', async () => {
    await goingOff([breakfasts]);

    const row = line('dairy', 'Fresh milk');
    expect(
      within(row).getByText(t('later.one', { quantity: '3 l', day: 'Wed' })).className
    ).toContain('phrase');
    expect(
      within(row).getByText(t('later.distance', { distance: 'would be past its 4 days' }).trim())
        .className
    ).toContain('phrase');
  });

  it('shows a part-bought line’s warning bar and text, as on a line with nothing bought', async () => {
    await setup({
      trips: [big, corner, produce],
      meals: [lunches(), breakfasts],
      extraIngredients: [lettuce, freshMilk],
      extraRecipes: [salad, cereal],
      stockChanges: [{ ...purchaseOf(lettuce.id, 1), tripId: big.id }]
    });

    const row = line('produce', 'Lettuce');
    expect(row.className).toContain('stale');
    expect(text(row)).toContain(t('purchase.gotAlready', { quantity: '1', unit: 'head' }));
    expect(text(row)).toContain('past its 3 days');
    expect(row.lastElementChild?.className).toContain('later-box');
  });

  it('shows none on a done trip', async () => {
    await goingOff([lunches(), breakfasts], [{ ...big, status: 'done' }, corner, produce]);

    expect(screen.queryByText(/past its/)).toBeNull();
    expect(screen.queryByText(/Fresh if bought/)).toBeNull();
  });
});

describe('TripPage, part purchases', () => {
  const already = t('purchase.gotAlready', { quantity: '1', unit: 'can' });
  const alreadyButton = () =>
    button(t('shopping.gotAlreadyLabel', { already, ingredient: 'Beans' }));
  const partBought = () => setup({ stockChanges: [purchaseOf(beans.id, 1)] });

  it('shows a part-bought line with what’s left and Got it, and no tick', async () => {
    await partBought();

    const beansLine = line('pantry', 'Beans');
    expect(text(beansLine)).toBe(`Beans 1 can Got it ${already}`);
    expect(gotIt('Beans').className).toContain('got-it');
    expect(within(beansLine).queryByText(t('shopping.tick'))).toBeNull();
    expect(alreadyButton().textContent?.trim()).toBe(already);
  });

  it('opens the line’s purchases from "Got 1 can already"', async () => {
    const { user } = await partBought();

    await user.click(alreadyButton());

    expect(
      screen.getByRole('dialog', { name: t('purchase.sheet.lineTitle', { ingredient: 'Beans' }) })
    ).toBeTruthy();
  });

  it('opens the Got it sheet for a new purchase from Got it, prefilled with what’s left', async () => {
    const { user } = await partBought();

    await user.click(gotIt('Beans'));

    expect(
      screen.getByRole('dialog', { name: t('purchase.sheet.title', { ingredient: 'Beans' }) })
    ).toBeTruthy();
    expect(screen.getByLabelText<HTMLInputElement>(t('purchase.sheet.quantity')).value).toBe('1');
  });

  it('shows the line got in full once the rest is saved', async () => {
    const { user, reply } = await partBought();
    reply('PUT', stored);

    await user.click(gotIt('Beans'));
    await user.click(button(t('purchase.sheet.save')));

    const beansLine = line('pantry', 'Beans');
    expect(text(beansLine)).toBe(
      `Beans ${t('shopping.tick')} ${t('purchase.got', { quantity: '2', unit: 'can' })}`
    );
    expect(within(beansLine).queryByRole('button', { name: /^Got it/ })).toBeNull();
  });

  it('makes both buttons aria-disabled while a write is pending, so taps open nothing', async () => {
    const { user, reply, writes } = await partBought();
    reply('PUT', new Promise<Response>(() => {}));

    await user.click(gotIt('Beans'));
    await user.clear(screen.getByLabelText(t('purchase.sheet.quantity')));
    await user.type(screen.getByLabelText(t('purchase.sheet.quantity')), '0.5');
    await user.click(button(t('purchase.sheet.save')));

    const beansLine = line('pantry', 'Beans');
    expect(beansLine.getAttribute('aria-busy')).toBe('true');
    const buttons = within(beansLine).getAllByRole('button');
    expect(buttons).toHaveLength(2);
    for (const target of buttons) {
      expect(target.getAttribute('aria-disabled')).toBe('true');
      await user.click(target);
      expect(screen.queryByRole('dialog')).toBeNull();
    }
    expect(writes()).toHaveLength(1);
  });

  it('returns focus to Got it when either sheet closes', async () => {
    const { user } = await partBought();

    alreadyButton().focus();
    await user.keyboard('{Enter}');
    await user.click(button(t('purchase.sheet.close')));
    await expect.poll(() => screen.queryByRole('dialog')).toBeNull();
    await expect.poll(() => document.activeElement).toBe(gotIt('Beans'));

    await user.keyboard('{Enter}');
    await user.click(button(t('purchase.sheet.cancel')));
    await expect.poll(() => screen.queryByRole('dialog')).toBeNull();
    await expect.poll(() => document.activeElement).toBe(gotIt('Beans'));
  });

  it('shows a done trip’s part-bought line as before', async () => {
    await setup({ trips: [trip({ status: 'done' })], stockChanges: [purchaseOf(beans.id, 1)] });

    expect(text(line('pantry', 'Beans'))).toBe(
      `Beans 2 can ${t('shopping.tick')} ${t('purchase.gotShort', { recorded: '1', quantity: '2', unit: 'can' })}`
    );
    expect(screen.queryByText(already)).toBeNull();
  });
});

describe('TripPage, the view', () => {
  const chocolate = ingredient('Chocolate', 'bar');
  const group = (name: string) => screen.queryByRole('group', { name });
  const radio = (name: string) => screen.getByRole<HTMLInputElement>('radio', { name });
  const items = (region: HTMLElement) => within(region).getAllByRole('listitem').map(text);
  const azList = () => screen.getByRole('region', { name: t('trip.listHeading') });

  it('shows To get | All and Sections | A–Z under the heading, with To get and Sections chosen', async () => {
    await setup();

    const show = group(t('trip.show'));
    const order = group(t('trip.order'));
    expect(show).toBeTruthy();
    expect(order).toBeTruthy();
    expect(
      within(show as HTMLElement)
        .getAllByRole('radio')
        .map((r) => r.closest('label')?.textContent?.trim())
    ).toEqual([t('trip.toGet'), t('trip.showAll')]);
    expect(
      within(order as HTMLElement)
        .getAllByRole('radio')
        .map((r) => r.closest('label')?.textContent?.trim())
    ).toEqual([t('trip.bySections'), t('trip.byName')]);
    expect(radio(t('trip.toGet')).checked).toBe(true);
    expect(radio(t('trip.bySections')).checked).toBe(true);
  });

  it('shows no selectors on a trip with nothing to buy', async () => {
    await setup({ trips: [trip({ sections: ['frozen'] })] });

    expect(group(t('trip.show'))).toBeNull();
    expect(group(t('trip.order'))).toBeNull();
  });

  it('with To get, hides got and extra lines and keeps part-bought ones', async () => {
    await setup({
      extraIngredients: [chocolate],
      stockChanges: [
        purchaseOf(beans.id, 2, '0190a0b0-0000-7000-8000-0000000000e1'),
        purchaseOf(chocolate.id, 1, '0190a0b0-0000-7000-8000-0000000000e2'),
        purchaseOf(milk.id, 0.2, '0190a0b0-0000-7000-8000-0000000000e3')
      ]
    });

    expect(items(section('pantry'))).toEqual(['Cereal 1 box Got it', 'Cereal 0.1 kg Got it']);
    expect(text(line('dairy', 'Milk'))).toBe(
      `Milk 0.3 l Got it ${t('purchase.gotAlready', { quantity: '0.2', unit: 'l' })}`
    );
    expect(screen.queryByText('Beans')).toBeNull();
    expect(screen.queryByText('Chocolate')).toBeNull();
  });

  it('keeps a line got with To get on, ticked, with focus on it, until a selector changes', async () => {
    const { user, reply } = await setup();
    reply('PUT', stored);

    gotIt('Beans').focus();
    await user.keyboard('{Enter}');
    await user.click(button(t('purchase.sheet.save')));

    await expect.poll(() => screen.queryByRole('dialog')).toBeNull();
    const beansLine = line('pantry', 'Beans');
    await expect.poll(() => document.activeElement).toBe(within(beansLine).getByRole('button'));
    expect(text(beansLine)).toBe(
      `Beans ${t('shopping.tick')} ${t('purchase.got', { quantity: '2', unit: 'can' })}`
    );
    // In place, not sunk.
    expect(items(section('pantry'))[0]).toContain('Beans');

    await user.click(radio(t('trip.byName')));

    expect(screen.queryByText('Beans')).toBeNull();
  });

  it('with All, puts got and extra lines last in their section', async () => {
    await setup({
      extraIngredients: [chocolate],
      stockChanges: [
        purchaseOf(beans.id, 2, '0190a0b0-0000-7000-8000-0000000000e1'),
        purchaseOf(chocolate.id, 1, '0190a0b0-0000-7000-8000-0000000000e2')
      ],
      view: all
    });

    expect(items(section('pantry')).map((item) => item.split(' ')[0])).toEqual([
      'Cereal',
      'Cereal',
      'Beans',
      'Chocolate'
    ]);
  });

  it('with A–Z, shows one list by name with each line’s section under its name, and no section headings', async () => {
    await setup({
      stockChanges: [
        purchaseOf(beans.id, 2, '0190a0b0-0000-7000-8000-0000000000e1'),
        purchaseOf(milk.id, 0.2, '0190a0b0-0000-7000-8000-0000000000e2')
      ],
      view: { showGot: true, bySection: false }
    });

    expect(screen.queryAllByRole('heading', { level: 3 })).toEqual([]);
    expect(items(azList())).toEqual([
      'Cereal Pantry 1 box Got it',
      'Cereal Pantry 0.1 kg Got it',
      'Flour Bakery 0.33 kg Got it',
      `Milk Dairy 0.3 l Got it ${t('purchase.gotAlready', { quantity: '0.2', unit: 'l' })}`,
      `Beans Pantry ${t('shopping.tick')} ${t('purchase.got', { quantity: '2', unit: 'can' })}`
    ]);
    // Small and muted, in the line's name, under it.
    const where = within(azList()).getAllByText(t('shopSections.bakery'))[0];
    expect(where?.className).toContain('where');
    expect(where?.parentElement?.className).toContain('name');
  });

  it('says everything is got when nothing is left, keeping Add something else', async () => {
    await setup({
      trips: [trip({ sections: ['dairy'] })],
      stockChanges: [purchaseOf(milk.id, 0.5)]
    });

    expect(screen.getByText(t('trip.allGot')).className).toContain('muted');
    expect(screen.queryByText(t('trip.empty'))).toBeNull();
    expect(screen.queryAllByRole('listitem')).toEqual([]);
    expect(button(t('shopping.addSomethingElse'))).toBeTruthy();
    expect(group(t('trip.show'))).toBeTruthy();
  });

  it('gives a done trip only Sections | A–Z, showing every line in its order', async () => {
    const { user } = await setup({
      trips: [trip({ status: 'done' })],
      stockChanges: [purchaseOf(beans.id, 2)]
    });

    expect(group(t('trip.show'))).toBeNull();
    expect(group(t('trip.order'))).toBeTruthy();
    expect(items(section('pantry')).map((item) => item.split(' ')[0])).toEqual([
      'Beans',
      'Cereal',
      'Cereal'
    ]);

    await user.click(radio(t('trip.byName')));

    expect(items(azList()).map((item) => item.split(' ').slice(0, 2).join(' '))).toEqual([
      'Beans Pantry',
      'Cereal Pantry',
      'Cereal Pantry',
      'Flour Bakery',
      'Milk Dairy'
    ]);
  });

  it('reads the choices from the store and saves changes to it', async () => {
    const saved = new Map([
      ['meal-planner:trip-view', JSON.stringify({ showGot: true, bySection: false })]
    ]);
    const storage: TripViewStorage = {
      getItem: (key) => saved.get(key) ?? null,
      setItem: (key, value) => void saved.set(key, value)
    };
    const { user, tripView } = await setup({ storage });

    expect(radio(t('trip.showAll')).checked).toBe(true);
    expect(radio(t('trip.byName')).checked).toBe(true);

    await user.click(radio(t('trip.toGet')));
    await user.click(radio(t('trip.bySections')));

    expect(tripView.showGot).toBe(false);
    expect(tripView.bySection).toBe(true);
    expect(JSON.parse(saved.get('meal-planner:trip-view') ?? '')).toEqual({
      showGot: false,
      bySection: true
    });
  });

  it('shares the same list text whatever the view', async () => {
    const { user, writeText } = await setup({
      stockChanges: [
        purchaseOf(beans.id, 2),
        purchaseOf(milk.id, 0.2, '0190a0b0-0000-7000-8000-0000000000e2')
      ]
    });

    await user.click(button(t('shopping.copyList')));
    await user.click(radio(t('trip.showAll')));
    await user.click(radio(t('trip.byName')));
    await user.click(button(t('shopping.copyList')));

    expect(writeText).toHaveBeenCalledTimes(2);
    expect(writeText.mock.calls[1]?.[0]).toBe(writeText.mock.calls[0]?.[0]);
    expect(writeText.mock.calls[0]?.[0]).toContain('Pantry\n- Cereal, 1 box');
  });
});

describe('TripPage, find by letter', () => {
  const tab = () => screen.queryByRole('button', { name: t('findByLetter.tabName') });
  const column = () => screen.queryByRole('dialog', { name: t('findByLetter.dialog') });
  const chip = (letter: string) =>
    screen.queryByRole('button', { name: t('findByLetter.chipLabel', { letter }) });
  const lineNames = () => screen.queryAllByRole('listitem').map((item) => text(item).split(' ')[0]);
  const radio = (name: string) => screen.getByRole<HTMLInputElement>('radio', { name });
  /** The page's own live region: the one that isn't Share list's. */
  const live = () => screen.getByTestId('find-by-letter-status');

  async function pick(user: ReturnType<typeof userEvent.setup>, letter: string) {
    await user.click(tab() as HTMLElement);
    await user.click(within(column() as HTMLElement).getByRole('button', { name: letter }));
  }

  it('shows the tab on a planned trip with lines', async () => {
    await setup();

    expect(tab()?.getAttribute('aria-expanded')).toBe('false');
    expect(chip('C')).toBeNull();
    // Room below the list, so any Got it button can scroll clear of the floating tab.
    expect(document.querySelector('.trip.tab-room')).toBeTruthy();
  });

  it('offers the letters of the lines the view shows', async () => {
    const { user } = await setup({ stockChanges: [purchaseOf(flour.id, 1)] });

    await user.click(tab() as HTMLElement);

    // Flour is got, so To get hides it: no F.
    expect(
      within(column() as HTMLElement)
        .getAllByRole('button')
        .map((letter) => letter.textContent?.trim())
    ).toEqual(['B', 'C', 'M']);
  });

  it('filters the list by a picked letter and underlines the matching words', async () => {
    const { user } = await setup();

    await pick(user, 'C');

    expect(column()).toBeNull();
    expect(lineNames()).toEqual(['Cereal', 'Cereal']);
    expect(screen.queryAllByRole('heading', { level: 3 }).map(text)).toEqual(['Pantry']);
    const words = within(section('pantry')).getAllByText('Cereal');
    expect(words).toHaveLength(2);
    for (const word of words) {
      expect(word.className).toContain('match');
      // Just the word, with no space added around it.
      expect(word.textContent).toBe('Cereal');
    }
    // The names are unchanged.
    expect(
      screen.getAllByRole('button', { name: t('shopping.gotItLabel', { ingredient: 'Cereal' }) })
    ).toHaveLength(2);
    expect(text(screen.getAllByRole('listitem')[0] as HTMLElement)).toBe('Cereal 1 box Got it');
  });

  it('underlines nothing without a letter', async () => {
    await setup();

    expect(document.querySelector('.match')).toBeNull();
  });

  it('shows a chip under the selectors that clears the filter, moving focus to the tab', async () => {
    const { user } = await setup();

    await pick(user, 'C');

    const clear = chip('C') as HTMLElement;
    expect(text(clear)).toBe(`${t('findByLetter.chip', { letter: 'C' })} ✕`);
    expect(within(clear).getByText('✕').getAttribute('aria-hidden')).toBe('true');
    const view = screen.getByRole('group', { name: t('trip.order') }).parentElement as HTMLElement;
    expect(view.compareDocumentPosition(clear) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();

    await user.click(clear);

    expect(chip('C')).toBeNull();
    expect(lineNames()).toEqual(['Flour', 'Milk', 'Beans', 'Cereal', 'Cereal']);
    expect(document.activeElement).toBe(tab());
  });

  it('clears the filter by picking the current letter again', async () => {
    const { user } = await setup();

    await pick(user, 'C');
    await pick(user, 'C');

    expect(chip('C')).toBeNull();
    expect(lineNames()).toHaveLength(5);
  });

  it('filters by a typed letter, in either case, and Escape clears it', async () => {
    const { user } = await setup();

    await user.keyboard('m');

    expect(lineNames()).toEqual(['Milk']);
    expect(chip('M')).toBeTruthy();

    await user.keyboard('B');

    expect(lineNames()).toEqual(['Beans']);

    await user.keyboard('{Escape}');

    expect(chip('B')).toBeNull();
    expect(lineNames()).toHaveLength(5);
  });

  it('ignores a typed letter not on offer', async () => {
    const { user } = await setup();

    await user.keyboard('z');

    expect(lineNames()).toHaveLength(5);
    expect(chip('Z')).toBeNull();
  });

  it('leaves Escape alone when no letter is set', async () => {
    await setup();

    expect(await fireEvent.keyDown(document.body, { key: 'Escape' })).toBe(true);
  });

  it('takes Escape when it clears a letter', async () => {
    const { user } = await setup();
    await user.keyboard('c');

    expect(await fireEvent.keyDown(document.body, { key: 'Escape' })).toBe(false);
    expect(chip('C')).toBeNull();
  });

  it('filters by a letter typed after using a selector, whose radios take no typing', async () => {
    const { user } = await setup();

    await user.click(radio(t('trip.byName')));
    expect(document.activeElement).toBe(radio(t('trip.byName')));
    await user.keyboard('c');

    expect(lineNames()).toEqual(['Cereal', 'Cereal']);
    expect(chip('C')).toBeTruthy();
  });

  it('ignores a letter typed in a text field', async () => {
    const { user } = await setup();
    const field = document.createElement('input');
    field.type = 'text';
    document.body.append(field);

    try {
      field.focus();
      await user.keyboard('c');

      expect(lineNames()).toHaveLength(5);
      expect(chip('C')).toBeNull();
      expect(field.value).toBe('c');
    } finally {
      field.remove();
    }
  });

  it('shows no tab when To get is on and every line is got', async () => {
    await setup({
      stockChanges: [
        purchaseOf(flour.id, 1, '0190a0b0-0000-7000-8000-0000000000e1'),
        purchaseOf(milk.id, 1, '0190a0b0-0000-7000-8000-0000000000e2'),
        purchaseOf(beans.id, 2, '0190a0b0-0000-7000-8000-0000000000e3'),
        purchaseOf(cerealBox.id, 1, '0190a0b0-0000-7000-8000-0000000000e4'),
        purchaseOf(cerealKg.id, 1, '0190a0b0-0000-7000-8000-0000000000e5')
      ]
    });

    expect(screen.getByText(t('trip.allGot'))).toBeTruthy();
    expect(tab()).toBeNull();
    expect(document.querySelector('.tab-room')).toBeNull();
  });

  it('keeps the tab while a letter is set with none on offer, and the chip moves focus to Add something else', async () => {
    const { user } = await setup({
      view: all,
      stockChanges: [
        purchaseOf(flour.id, 1, '0190a0b0-0000-7000-8000-0000000000e1'),
        purchaseOf(milk.id, 1, '0190a0b0-0000-7000-8000-0000000000e2'),
        purchaseOf(beans.id, 2, '0190a0b0-0000-7000-8000-0000000000e3'),
        purchaseOf(cerealBox.id, 1, '0190a0b0-0000-7000-8000-0000000000e4'),
        purchaseOf(cerealKg.id, 1, '0190a0b0-0000-7000-8000-0000000000e5')
      ]
    });
    await pick(user, 'B');

    await user.click(radio(t('trip.toGet')));

    expect(lineNames()).toEqual([]);
    expect(tab()).toBeTruthy();
    await user.click(chip('B') as HTMLElement);

    expect(chip('B')).toBeNull();
    expect(tab()).toBeNull();
    expect(document.activeElement).toBe(button(t('shopping.addSomethingElse')));
  });

  it('moves focus to the tab when the chip clears a letter with nothing left under it, but others on offer', async () => {
    const { user } = await setup({ stockChanges: [purchaseOf(beans.id, 2)], view: all });
    await pick(user, 'B');
    await user.click(radio(t('trip.toGet')));
    expect(lineNames()).toEqual([]);

    await user.click(chip('B') as HTMLElement);

    expect(lineNames()).toEqual(['Flour', 'Milk', 'Cereal', 'Cereal']);
    expect(document.activeElement).toBe(tab());
  });

  it('ignores keys while the Got it sheet is open', async () => {
    const { user } = await setup();
    await user.keyboard('b');

    await user.click(gotIt('Beans'));
    expect(screen.getByRole('dialog')).toBeTruthy();
    // Not in a field, so only the open dialog stops it.
    await fireEvent.keyDown(document.body, { key: 'c' });
    expect(lineNames()).toEqual(['Beans']);
    await user.keyboard('{Escape}');

    await expect.poll(() => screen.queryByRole('dialog')).toBeNull();
    expect(chip('B')).toBeTruthy();
    expect(lineNames()).toEqual(['Beans']);
  });

  it('keeps the filter when the column closes with Escape', async () => {
    const { user } = await setup();
    await pick(user, 'C');

    await user.click(tab() as HTMLElement);
    await user.keyboard('{Escape}');

    expect(column()).toBeNull();
    expect(chip('C')).toBeTruthy();
    expect(document.activeElement).toBe(tab());
  });

  it('announces the result, and that the filter is cleared', async () => {
    const { user } = await setup();
    const region = live();
    expect(region.getAttribute('aria-live')).toBe('polite');
    expect(region.className).toContain('visually-hidden');

    await pick(user, 'C');
    await expect.poll(() => region.textContent?.trim()).toBe('C: 2 items');

    await user.keyboard('b');
    await expect.poll(() => region.textContent?.trim()).toBe('B: 1 item');

    await user.keyboard('{Escape}');
    await expect.poll(() => region.textContent?.trim()).toBe('Filter cleared');
  });

  it('keeps the filter as a selector changes, saying when nothing starts with it', async () => {
    const { user } = await setup({ stockChanges: [purchaseOf(beans.id, 2)], view: all });

    await pick(user, 'B');
    expect(lineNames()).toEqual(['Beans']);

    await user.click(radio(t('trip.byName')));
    expect(lineNames()).toEqual(['Beans']);
    expect(chip('B')).toBeTruthy();

    await user.click(radio(t('trip.toGet')));
    expect(lineNames()).toEqual([]);
    expect(screen.getByText('Nothing starting with B.').className).toContain('muted');
    expect(screen.queryByText(t('trip.allGot'))).toBeNull();
    expect(chip('B')).toBeTruthy();
  });

  it('filters lines got on this page too', async () => {
    const { user, reply } = await setup();
    reply('PUT', stored);

    await user.click(gotIt('Beans'));
    await user.click(button(t('purchase.sheet.save')));
    await expect.poll(() => screen.queryByRole('dialog')).toBeNull();
    // Kept with To get on, ticked.
    expect(lineNames()).toContain('Beans');

    await user.keyboard('c');
    expect(lineNames()).toEqual(['Cereal', 'Cereal']);

    await user.keyboard('b');
    expect(lineNames()).toEqual(['Beans']);
  });

  it('gives a done trip no tab and no filter', async () => {
    const { user } = await setup({ trips: [trip({ status: 'done' })] });

    expect(tab()).toBeNull();
    await user.keyboard('c');

    expect(lineNames()).toHaveLength(5);
    expect(chip('C')).toBeNull();
    expect(document.querySelector('.tab-room')).toBeNull();
    expect(document.querySelector('.match')).toBeNull();
  });

  it('shares the whole list whatever the letter', async () => {
    const { user, writeText } = await setup();

    await user.click(button(t('shopping.copyList')));
    await user.keyboard('m');
    await user.click(button(t('shopping.copyList')));

    expect(writeText).toHaveBeenCalledTimes(2);
    expect(writeText.mock.calls[1]?.[0]).toBe(writeText.mock.calls[0]?.[0]);
    expect(writeText.mock.calls[0]?.[0]).toContain('Pantry\n- Beans, 2 can');
  });
});

describe('TripPage, not getting', () => {
  const markOf = (
    ingredientId: string,
    id = '0190a0b0-0000-7000-8000-000000000a01'
  ): Schemas['NotGetting'] => ({
    id,
    kind: 'notGetting',
    tripId: trip().id,
    ingredientId,
    version: 1,
    ...meta
  });
  const notGettingLine = (name: string) =>
    `${name} ${t('shopping.dash')} ${t('purchase.notGetting')}`;
  const radio = (name: string) => screen.getByRole<HTMLInputElement>('radio', { name });

  it('shows a marked line muted and shaded, with a dash, at the end of its section with All', async () => {
    await setup({ stockChanges: [markOf(beans.id)], view: all });

    const items = within(section('pantry')).getAllByRole('listitem');
    const beansLine = items.at(-1) as HTMLElement;
    expect(text(beansLine)).toBe(notGettingLine('Beans'));
    expect(beansLine.className).toContain('not-getting');
    expect(within(beansLine).getByText(t('shopping.dash')).getAttribute('aria-hidden')).toBe(
      'true'
    );
    // Named as a got line is: the dash is hidden.
    expect(
      within(beansLine).getByRole('button', { name: `Beans ${t('purchase.notGetting')}` })
    ).toBeTruthy();
  });

  it('says what was got on a part-got marked line', async () => {
    await setup({ stockChanges: [purchaseOf(beans.id, 1), markOf(beans.id)], view: all });

    expect(text(line('pantry', 'Beans'))).toBe(
      `Beans ${t('shopping.dash')} ${t('purchase.gotNotGettingRest', { recorded: '1', quantity: '2', unit: 'can' })}`
    );
  });

  it('hides a line marked elsewhere with To get', async () => {
    await setup({ stockChanges: [markOf(beans.id)] });

    expect(screen.queryByText('Beans')).toBeNull();
  });

  it('marks a line from the Got it sheet, keeping it shown with To get, with focus on it, until a selector changes', async () => {
    const { user, reply, writes } = await setup();
    reply('PUT', stored);

    gotIt('Beans').focus();
    await user.keyboard('{Enter}');
    expect(
      screen
        .getByRole('button', { name: t('purchase.sheet.notGetting') })
        .getAttribute('aria-describedby')
    ).toBeTruthy();
    await user.click(button(t('purchase.sheet.notGetting')));

    await expect.poll(() => screen.queryByRole('dialog')).toBeNull();
    await expect.poll(writes).toHaveLength(1);
    expect(writes()[0]?.body).toEqual({
      kind: 'notGetting',
      tripId: trip().id,
      ingredientId: beans.id,
      version: 0
    });
    const beansLine = line('pantry', 'Beans');
    await expect.poll(() => text(line('pantry', 'Beans'))).toBe(notGettingLine('Beans'));
    await expect
      .poll(() => document.activeElement)
      .toBe(within(line('pantry', 'Beans')).getByRole('button'));
    expect(within(section('pantry')).getAllByRole('listitem')[0]).toBe(beansLine);

    await user.click(radio(t('trip.byName')));

    expect(screen.queryByText('Beans')).toBeNull();
  });

  it('undoes every mark with Get it after all, giving focus back to Got it', async () => {
    const { user, reply, writes } = await setup({
      stockChanges: [markOf(beans.id), markOf(beans.id, '0190a0b0-0000-7000-8000-000000000a02')],
      view: all
    });
    reply('DELETE', new Response(null, { status: 204 }), new Response(null, { status: 204 }));

    within(line('pantry', 'Beans')).getByRole('button').focus();
    await user.keyboard('{Enter}');
    const dialog = screen.getByRole('dialog', {
      name: t('purchase.sheet.notGettingTitle', { ingredient: 'Beans' })
    });
    expect(within(dialog).getByText(t('purchase.sheet.notGettingIt'))).toBeTruthy();
    await user.click(within(dialog).getByRole('button', { name: t('purchase.sheet.getAfterAll') }));

    await expect.poll(() => screen.queryByRole('dialog')).toBeNull();
    await expect.poll(writes).toHaveLength(2);
    expect(writes().map((write) => write.method)).toEqual(['DELETE', 'DELETE']);
    await expect.poll(() => text(line('pantry', 'Beans'))).toBe('Beans 2 can Got it');
    await expect.poll(() => document.activeElement).toBe(gotIt('Beans'));
  });

  it('shows a done trip’s marked lines read-only', async () => {
    await setup({
      trips: [trip({ status: 'done' })],
      stockChanges: [
        purchaseOf(beans.id, 1),
        markOf(beans.id),
        markOf(milk.id, '0190a0b0-0000-7000-8000-000000000a02')
      ]
    });

    expect(text(line('pantry', 'Beans'))).toBe(
      `Beans 2 can ${t('shopping.dash')} ${t('purchase.gotNotGettingRest', { recorded: '1', quantity: '2', unit: 'can' })}`
    );
    expect(text(line('dairy', 'Milk'))).toBe(
      `Milk 0.5 l ${t('shopping.dash')} ${t('purchase.notGetting')}`
    );
    expect(within(line('dairy', 'Milk')).queryByRole('button')).toBeNull();
  });

  it('shows the finish summary when every short line is marked, naming them and the meals left short', async () => {
    // Everything got but the milk, which is marked.
    const stockChanges = [
      purchaseOf(cerealBox.id, 1, '0190a0b0-0000-7000-8000-0000000000e5'),
      purchaseOf(cerealKg.id, 0.1, '0190a0b0-0000-7000-8000-0000000000e6'),
      purchaseOf(beans.id, 2, '0190a0b0-0000-7000-8000-0000000000e7'),
      purchaseOf(flour.id, 1, '0190a0b0-0000-7000-8000-0000000000e8'),
      markOf(milk.id)
    ];
    const { user, reply } = await setup({ stockChanges });
    reply(
      `GET /holidays/${holidayId}`,
      json(200, facts({ attendees: [ann], meals: [meal], trips: [trip()], stockChanges }))
    );

    await user.click(button(t('shopping.finish')));

    const dialog = await screen.findByRole('dialog', {
      name: t('finishSummary.title', { trip: 'Big shop' })
    });
    expect(within(dialog).getByText(t('finishSummary.oneMealShort'))).toBeTruthy();
    expect(within(dialog).getByText('You chose not to get Milk.')).toBeTruthy();
    expect(
      within(dialog).queryByRole('heading', { name: t('finishSummary.shortHeading') })
    ).toBeNull();
    expect(
      within(
        within(dialog).getByRole('list', { name: t('finishSummary.shortfallsHeading') })
      ).getByText('Breakfast · Sat 2 Jan 08:00')
    ).toBeTruthy();
  });
});
