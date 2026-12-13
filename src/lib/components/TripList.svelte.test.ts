import '#lib/test/dialog.js';
import { render, screen, within } from '@testing-library/svelte';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import type { Schemas } from '#lib/api/client.js';
import { t } from '#lib/i18n/en.js';
import { SHOP_SECTIONS } from '#lib/model/sections.js';
import { PlanStore } from '#lib/stores/plan.svelte.js';
import { ingredient, loadedCatalogue, recipe } from '#lib/test/catalogue.js';
import { facts, holidayId, loadedHoliday, meta } from '#lib/test/holiday.js';
import type { NavigatorLike } from './share-list.js';
import TripList from './TripList.svelte';

const beans = ingredient('Beans', 'can', { shopSection: 'pantry' });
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
const dinner: Schemas['Meal'] = {
  id: '0190a0b0-0000-7000-8000-0000000000c1',
  name: '2 Jan Dinner',
  slot: 'dinner',
  recipeId: beanStew.id,
  mealtimes: [
    {
      id: '0190a0b0-0000-7000-8000-0000000000d1',
      at: '2027-01-02T18:00',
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
  at: '2027-01-02T10:00',
  sections: [...SHOP_SECTIONS],
  status: 'planned',
  version: 1,
  ...meta,
  ...overrides
});
const dairy = trip({
  id: '0190a0b0-0000-7000-8000-0000000000f2',
  name: 'Corner dairy',
  at: '2026-12-29T09:00',
  sections: ['bakery', 'dairy']
});

async function setup(
  trips: Schemas['ShoppingTrip'][],
  params: {
    newAt?: string | null;
    newSections?: string | null;
    edit?: string | null;
    stockChanges?: Schemas['StockChange'][];
    nav?: NavigatorLike;
  } = {}
) {
  const holiday = await loadedHoliday(
    facts({ attendees: [ann], meals: [dinner], trips, stockChanges: params.stockChanges ?? [] })
  );
  const catalogue = await loadedCatalogue({ recipes: [beanStew], ingredients: [beans] });
  const now = { current: '2026-12-30T12:00' };
  const plan = new PlanStore({ holiday: holiday.store, catalogue: catalogue.store, now });
  const onparamshown = vi.fn();
  const view = render(TripList, {
    store: holiday.store,
    catalogue: catalogue.store,
    plan,
    now,
    newAt: params.newAt ?? null,
    newSections: params.newSections ?? null,
    edit: params.edit ?? null,
    onparamshown,
    nav: params.nav ?? { clipboard: { writeText: async () => {} } }
  });
  return { ...holiday, view, onparamshown, user: userEvent.setup() };
}

const field = (name: string) => screen.getByLabelText<HTMLInputElement>(name);
const rows = () =>
  within(screen.getByRole('list', { name: t('trips.caption') })).getAllByRole('listitem');

describe('TripList', () => {
  it('says when there are no trips, and offers Add trip', async () => {
    const { user } = await setup([]);

    expect(screen.getByText(t('trips.empty'))).toBeTruthy();
    expect(screen.queryByRole('list')).toBeNull();
    const add = screen.getAllByRole('button', { name: t('trips.add') });
    expect(add.length).toBeGreaterThan(0);

    await user.click(add.at(-1) as HTMLElement);
    expect(screen.getByRole('dialog', { name: t('trips.sheet.addTitle') })).toBeTruthy();
  });

  it('lists trips in time order, with the Now marker between past and upcoming', async () => {
    await setup([trip(), dairy]);

    const items = rows();
    expect(items).toHaveLength(3);
    expect(
      within(items[0] as HTMLElement)
        .getByRole('link')
        .textContent?.trim()
    ).toBe('Corner dairy');
    expect(items[1]?.textContent?.trim()).toBe(t('trips.now'));
    expect(
      within(items[2] as HTMLElement)
        .getByRole('link')
        .textContent?.trim()
    ).toBe('Big shop');
  });

  it('shows each trip’s name as a link, its time, sections and list size', async () => {
    await setup([trip(), dairy]);

    const [past, , upcoming] = rows();
    const link = within(upcoming as HTMLElement).getByRole('link', { name: 'Big shop' });
    expect(link.getAttribute('href')).toBe(`/holidays/${holidayId}/trips/${trip().id}`);
    expect(upcoming?.textContent).toContain('Sat 2 Jan 10:00');
    expect(upcoming?.textContent).toContain(t('trip.allSections'));
    expect(upcoming?.textContent).toContain(t('trip.oneItem'));
    expect(past?.textContent).toContain('Tue 29 Dec 09:00');
    expect(past?.textContent).toContain('Bakery, Dairy');
    expect(past?.textContent).toContain(t('trip.nothingToBuy'));
  });

  it('opens a trip’s sheet from its Edit button', async () => {
    const { user } = await setup([trip(), dairy]);

    await user.click(
      screen.getByRole('button', { name: t('trips.editLabel', { trip: 'Big shop' }) })
    );

    expect(screen.getByRole('dialog', { name: t('trips.sheet.editTitle') })).toBeTruthy();
    expect(field(t('trips.sheet.name')).value).toBe('Big shop');
  });

  it('opens a new trip from Add trip at the top', async () => {
    const { user } = await setup([trip()]);

    await user.click(screen.getByRole('button', { name: t('trips.add') }));

    expect(screen.getByRole('dialog', { name: t('trips.sheet.addTitle') })).toBeTruthy();
    expect(field(t('trips.sheet.time')).value).toBe('13:00');
  });

  it('opens the create sheet at the ?new= time, then clears the parameter', async () => {
    const { onparamshown } = await setup([], { newAt: '2027-01-01T16:30' });

    expect(screen.getByRole('dialog', { name: t('trips.sheet.addTitle') })).toBeTruthy();
    expect(field(t('trips.sheet.date')).value).toBe('2027-01-01');
    expect(field(t('trips.sheet.time')).value).toBe('16:30');
    expect(onparamshown).toHaveBeenCalledOnce();
  });

  it('covers only the ?sections= sections with ?new=', async () => {
    await setup([], { newAt: '2027-01-01T16:30', newSections: 'produce,nope' });

    const dialog = screen.getByRole('dialog', { name: t('trips.sheet.addTitle') });
    const ticked = within(dialog)
      .getAllByRole<HTMLInputElement>('checkbox')
      .filter((box) => box.checked)
      .map((box) => box.value);
    expect(ticked).toEqual(['produce']);
  });

  it('opens the ?edit= trip’s sheet, then clears the parameter', async () => {
    const { onparamshown } = await setup([trip(), dairy], { edit: dairy.id });

    expect(screen.getByRole('dialog', { name: t('trips.sheet.editTitle') })).toBeTruthy();
    expect(field(t('trips.sheet.name')).value).toBe('Corner dairy');
    expect(onparamshown).toHaveBeenCalledOnce();
  });

  it('ignores an unknown ?edit= trip, but still clears the parameter', async () => {
    const { onparamshown } = await setup([trip()], {
      edit: '0190a0b0-0000-7000-8000-0000000000ee'
    });

    expect(screen.queryByRole('dialog')).toBeNull();
    expect(onparamshown).toHaveBeenCalledOnce();
  });
});

describe('TripList, linked again', () => {
  it('opens the same ?new= again once the URL has dropped it', async () => {
    const { view, user, onparamshown } = await setup([], { newAt: '2027-01-01T16:30' });
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('dialog')).toBeNull();

    await view.rerender({ newAt: null });
    await view.rerender({ newAt: '2027-01-01T16:30' });

    expect(screen.getByRole('dialog', { name: t('trips.sheet.addTitle') })).toBeTruthy();
    expect(onparamshown).toHaveBeenCalledTimes(2);
  });
});

describe('TripList, sharing a list', () => {
  const bigShopLabel = 'Big shop · Sat 2 Jan 10:00';
  const copyButton = (label: string) =>
    screen.queryByRole('button', { name: t('shopping.copyListLabel', { trip: label }) });
  const purchase = (quantity: number): Schemas['Purchase'] => ({
    id: '0190a0b0-0000-7000-8000-0000000000e1',
    kind: 'purchase',
    tripId: trip().id,
    ingredientId: beans.id,
    quantity,
    version: 1,
    ...meta
  });

  it('offers it on a planned trip with something left, named for the trip', async () => {
    await setup([trip(), dairy]);

    const [past, , upcoming] = rows();
    expect(
      within(upcoming as HTMLElement).getByRole('button', {
        name: t('shopping.copyListLabel', { trip: bigShopLabel })
      })
    ).toBeTruthy();
    // Corner dairy has nothing to buy.
    expect(within(past as HTMLElement).getAllByRole('button')).toHaveLength(1);
  });

  it('labels it Share list where the browser can share', async () => {
    await setup([trip()], {
      nav: { share: async () => {}, clipboard: { writeText: async () => {} } }
    });

    expect(
      screen.getByRole('button', { name: t('shopping.shareListLabel', { trip: bigShopLabel }) })
    ).toBeTruthy();
  });

  it('doesn’t offer it on a done trip', async () => {
    await setup([trip({ status: 'done' })]);

    expect(copyButton(bigShopLabel)).toBeNull();
  });

  it('doesn’t offer it once everything’s got', async () => {
    await setup([trip()], { stockChanges: [purchase(3)] });

    expect(copyButton(bigShopLabel)).toBeNull();
  });

  it('copies what’s left on that trip, and announces it in the page’s one live region', async () => {
    const writeText = vi.fn<(text: string) => Promise<void>>(async () => {});
    const { user, view } = await setup([trip(), dairy], {
      stockChanges: [purchase(1)],
      nav: { clipboard: { writeText } }
    });

    await user.click(copyButton(bigShopLabel) as HTMLElement);

    expect(writeText).toHaveBeenCalledWith(
      `${bigShopLabel}\n\n${t('shopSections.pantry')}\n- Beans, 2 can`
    );
    const regions = view.container.querySelectorAll('[aria-live="polite"]');
    expect(regions).toHaveLength(1);
    await expect
      .poll(() => regions[0]?.textContent)
      .toBe(t('shopping.listCopiedTrip', { trip: bigShopLabel }));
  });
});
