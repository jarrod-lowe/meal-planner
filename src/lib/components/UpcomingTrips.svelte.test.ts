import { render, screen, within } from '@testing-library/svelte';
import { describe, expect, it } from 'vitest';
import type { Schemas } from '#lib/api/client.js';
import type { LocalDateTime, ShoppingListLine } from '#lib/engine/index.js';
import { t } from '#lib/i18n/en.js';
import { holidayId, meta } from '#lib/test/holiday.js';
import UpcomingTrips from './UpcomingTrips.svelte';

const trip = (id: string, name: string, at: string): Schemas['ShoppingTrip'] => ({
  id: `0190a0b0-0000-7000-8000-0000000000${id}`,
  name,
  at,
  sections: ['pantry'],
  status: 'planned',
  version: 1,
  ...meta
});
const gone = trip('f1', 'Gone', '2026-12-27T09:00');
const bigShop = trip('f2', 'Big shop', '2026-12-27T12:00');
const dairy = trip('f3', 'Corner dairy', '2026-12-29T09:00');
const topUp = trip('f4', 'Top-up', '2026-12-30T17:00');
const lastShop = trip('f5', 'Last shop', '2027-01-01T10:00');

const lines = (count: number): ShoppingListLine[] =>
  Array.from({ length: count }, (_, index) => ({
    ingredientId: `0190a0b0-0000-7000-8000-00000000010${index}`,
    listQuantity: 1,
    recordedQuantity: 0
  }));

function show(trips: Schemas['ShoppingTrip'][], now: LocalDateTime | null = '2026-12-27T12:00') {
  const shoppingLists = new Map([
    [bigShop.id, lines(4)],
    [dairy.id, lines(1)],
    [topUp.id, []]
  ]);
  render(UpcomingTrips, { holidayId, trips, shoppingLists, now });
}

const text = (element: HTMLElement) => element.textContent?.replace(/\s+/g, ' ').trim() ?? '';
const tripsPath = `/holidays/${holidayId}/trips`;

describe('UpcomingTrips', () => {
  it('lists the next three trips at or after now, in order, with their day, time and list size', () => {
    show([lastShop, topUp, gone, dairy, bigShop]);

    const rows = within(screen.getByRole('list')).getAllByRole('listitem');
    expect(rows.map(text)).toEqual([
      `Big shop ${t('trip.at', { day: 'Sun 27 Dec', time: '12:00' })} 4 items`,
      `Corner dairy ${t('trip.at', { day: 'Tue 29 Dec', time: '09:00' })} 1 item`,
      `Top-up ${t('trip.at', { day: 'Wed 30 Dec', time: '17:00' })} Nothing to buy`
    ]);
  });

  it('links each trip to its page', () => {
    show([bigShop, dairy]);

    expect(screen.getByRole('link', { name: 'Big shop' }).getAttribute('href')).toBe(
      `${tripsPath}/${bigShop.id}`
    );
    expect(screen.getByRole('link', { name: 'Corner dairy' }).getAttribute('href')).toBe(
      `${tripsPath}/${dairy.id}`
    );
  });

  it('counts a trip at exactly now as upcoming', () => {
    show([bigShop]);

    expect(screen.getByRole('link', { name: 'Big shop' })).toBeTruthy();
  });

  it('links to all trips', () => {
    show([bigShop]);

    expect(screen.getByRole('link', { name: t('overview.trips.all') }).getAttribute('href')).toBe(
      tripsPath
    );
  });

  it('says when there are no upcoming trips, and links to the trips list', () => {
    show([gone]);

    expect(screen.getByText(t('overview.trips.none'))).toBeTruthy();
    expect(screen.queryByRole('list')).toBeNull();
    expect(screen.getByRole('link', { name: t('overview.trips.all') }).getAttribute('href')).toBe(
      tripsPath
    );
  });
});
