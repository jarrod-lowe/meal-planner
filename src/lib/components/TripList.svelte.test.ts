import '#lib/test/dialog.js';
import { render, screen, within } from '@testing-library/svelte';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import type { Schemas } from '#lib/api/client.js';
import { t } from '#lib/i18n/en.js';
import { PlanStore } from '#lib/stores/plan.svelte.js';
import { ingredient, loadedCatalogue, recipe } from '#lib/test/catalogue.js';
import { facts, holidayId, loadedHoliday, meta } from '#lib/test/holiday.js';
import TripList from './TripList.svelte';

const beans = ingredient('Beans', 'can', { shopSection: 'pantry' });
const beanStew = recipe('Bean stew', {
  servings: 1,
  lines: [{ ingredientId: beans.id, quantity: 3 }]
});
const ann = { id: '0190a0b0-0000-7000-8000-0000000000a1', name: 'Ann', version: 1, ...meta };
const dinner: Schemas['Meal'] = {
  id: '0190a0b0-0000-7000-8000-0000000000c1',
  name: '2 Jan Dinner',
  slot: 'dinner',
  recipeId: beanStew.id,
  mealtimes: [
    { id: '0190a0b0-0000-7000-8000-0000000000d1', at: '2027-01-02T18:00', attendeeIds: [ann.id] }
  ],
  version: 1,
  ...meta
};
const trip = (overrides: Partial<Schemas['ShoppingTrip']> = {}): Schemas['ShoppingTrip'] => ({
  id: '0190a0b0-0000-7000-8000-0000000000f1',
  name: 'Big shop',
  at: '2027-01-02T10:00',
  sections: [
    'produce',
    'bakery',
    'meat-fish',
    'dairy',
    'frozen',
    'pantry',
    'drinks',
    'household',
    'other'
  ],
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
  params: { newAt?: string | null; edit?: string | null } = {}
) {
  const holiday = await loadedHoliday(facts({ attendees: [ann], meals: [dinner], trips }));
  const catalogue = await loadedCatalogue({ recipes: [beanStew], ingredients: [beans] });
  const now = { current: '2026-12-30T12:00' };
  const plan = new PlanStore({ holiday: holiday.store, catalogue: catalogue.store, now });
  const onparamshown = vi.fn();
  const view = render(TripList, {
    store: holiday.store,
    plan,
    now,
    newAt: params.newAt ?? null,
    edit: params.edit ?? null,
    onparamshown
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
