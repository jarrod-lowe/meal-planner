import { render, screen, within } from '@testing-library/svelte';
import { describe, expect, it } from 'vitest';
import type { Schemas } from '#lib/api/client.js';
import type { Warning } from '#lib/engine/index.js';
import { holidayId, meta } from '#lib/test/holiday.js';
import UnfinishedTripsBanner from './UnfinishedTripsBanner.svelte';

const trip = (id: string, name: string): Schemas['ShoppingTrip'] => ({
  id: `0190a0b0-0000-7000-8000-0000000000${id}`,
  name,
  at: '2026-12-27T09:00',
  sections: ['pantry'],
  status: 'planned',
  version: 1,
  ...meta
});
const bigShop = trip('b1', 'Big shop');
const topUp = trip('b2', 'Top-up');
const dairy = trip('b3', 'Corner dairy');
const tripPath = (id: string) => `/holidays/${holidayId}/trips/${id}`;
const unfinished = (id: string): Warning => ({ code: 'trip-not-finished', tripId: id });

function show(warnings: Warning[]) {
  render(UnfinishedTripsBanner, { holidayId, warnings, trips: [bigShop, topUp, dairy] });
}

const text = (element: HTMLElement) => element.textContent.replace(/\s+/g, ' ').trim();
const banner = () => screen.getByRole('complementary', { name: 'Unfinished trips' });
const message = () => within(banner()).getByRole('paragraph');

describe('UnfinishedTripsBanner', () => {
  it('names one unfinished trip, linked to its page', () => {
    show([unfinished(bigShop.id)]);

    expect(text(message())).toBe(
      'Stock includes what Big shop is planned to buy. Finish it to count only what was bought.'
    );
    const links = within(banner()).getAllByRole('link');
    expect(links.map((link) => [text(link), link.getAttribute('href')])).toEqual([
      ['Big shop', tripPath(bigShop.id)]
    ]);
  });

  it('names two unfinished trips in the plan’s order, each linked', () => {
    show([unfinished(topUp.id), unfinished(bigShop.id)]);

    expect(text(message())).toBe(
      'Stock includes what Top-up and Big shop are planned to buy. Finish them to count only what was bought.'
    );
    const links = within(banner()).getAllByRole('link');
    expect(links.map((link) => [text(link), link.getAttribute('href')])).toEqual([
      ['Top-up', tripPath(topUp.id)],
      ['Big shop', tripPath(bigShop.id)]
    ]);
  });

  it('lists three trips with commas', () => {
    show([unfinished(bigShop.id), unfinished(topUp.id), unfinished(dairy.id)]);

    expect(text(banner())).toContain('what Big shop, Top-up and Corner dairy are planned');
    expect(within(banner()).getAllByRole('link')).toHaveLength(3);
  });

  it('names a trip that no longer exists generically', () => {
    const gone = '0190a0b0-0000-7000-8000-0000000000b9';
    show([unfinished(gone)]);

    expect(text(banner())).toContain('what A trip is planned');
    expect(within(banner()).getByRole('link').getAttribute('href')).toBe(tripPath(gone));
  });

  it('shows nothing without an unfinished trip', () => {
    show([{ code: 'outside-holiday-dates', tripId: bigShop.id }]);

    expect(screen.queryByRole('complementary')).toBeNull();
    expect(screen.queryByRole('link')).toBeNull();
  });
});
