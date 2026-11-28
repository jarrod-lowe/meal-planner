import { render, screen, within } from '@testing-library/svelte';
import { describe, expect, it } from 'vitest';
import type { Schemas } from '#lib/api/client.js';
import { t } from '#lib/i18n/en.js';
import { PlanStore } from '#lib/stores/plan.svelte.js';
import { ingredient, loadedCatalogue, recipe } from '#lib/test/catalogue.js';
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
const ann = { id: '0190a0b0-0000-7000-8000-0000000000a1', name: 'Ann', version: 1, ...meta };
const meal: Schemas['Meal'] = {
  id: '0190a0b0-0000-7000-8000-0000000000c1',
  name: 'Breakfast',
  slot: 'breakfast',
  recipeId: breakfast.id,
  mealtimes: [
    { id: '0190a0b0-0000-7000-8000-0000000000d1', at: '2027-01-02T08:00', attendeeIds: [ann.id] }
  ],
  version: 1,
  ...meta
};
const trip = (overrides: Partial<Schemas['ShoppingTrip']> = {}): Schemas['ShoppingTrip'] => ({
  id: '0190a0b0-0000-7000-8000-0000000000f1',
  name: 'Big shop',
  at: '2027-01-01T10:00',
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

async function setup(options: { trips?: Schemas['ShoppingTrip'][]; tripId?: string } = {}) {
  const holiday = await loadedHoliday(
    facts({ attendees: [ann], meals: [meal], trips: options.trips ?? [trip()] })
  );
  const catalogue = await loadedCatalogue({
    recipes: [breakfast],
    ingredients: [cerealBox, cerealKg, beans, milk, flour]
  });
  const now = { current: '2026-12-27T12:00' };
  const plan = new PlanStore({ holiday: holiday.store, catalogue: catalogue.store, now });
  render(TripPage, {
    tripId: options.tripId ?? trip().id,
    store: holiday.store,
    catalogue: catalogue.store,
    plan
  });
}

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
    expect(within(section('bakery')).getAllByRole('listitem').map(text)).toEqual(['Flour 0.33 kg']);
    expect(within(section('dairy')).getAllByRole('listitem').map(text)).toEqual(['Milk 0.5 l']);
    // Same-named ingredients side by side, by unit.
    expect(within(section('pantry')).getAllByRole('listitem').map(text)).toEqual([
      'Beans 2 can',
      'Cereal 1 box',
      'Cereal 0.1 kg'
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
