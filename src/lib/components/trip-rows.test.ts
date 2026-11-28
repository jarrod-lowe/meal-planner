import { describe, expect, it } from 'vitest';
import type { Schemas } from '#lib/api/client.js';
import type { ShoppingListLine } from '#lib/engine/index.js';
import { SHOP_SECTIONS } from '#lib/model/sections.js';
import { meta } from '#lib/test/api.js';
import { tripRows } from './trip-rows.js';

const trip = (
  id: string,
  name: string,
  at: string,
  sections: Schemas['ShoppingTrip']['sections'] = [...SHOP_SECTIONS]
): Schemas['ShoppingTrip'] => ({
  id: `0190a0b0-0000-7000-8000-0000000000${id}`,
  name,
  at,
  sections,
  status: 'planned',
  version: 1,
  ...meta
});

const line = (ingredientId: string): ShoppingListLine => ({
  ingredientId,
  listQuantity: 1,
  recordedQuantity: 0
});
const lists = (entries: [Schemas['ShoppingTrip'], number][]) =>
  new Map(
    entries.map(([item, count]) => [
      item.id,
      Array.from({ length: count }, (_, index) => line(String(index)))
    ])
  );

const bigShop = trip('f1', 'Big shop', '2027-01-02T10:00');
const dairy = trip('f2', 'Corner dairy', '2026-12-29T09:00', ['dairy', 'bakery']);
const sameTimeA = trip('f4', 'Apples', '2027-01-02T10:00');
const sameTimeB = trip('f3', 'Apples', '2027-01-02T10:00');

describe('tripRows', () => {
  it('orders trips by time, then name, then ID', () => {
    const { rows } = tripRows([bigShop, sameTimeA, dairy, sameTimeB], new Map(), null);

    expect(rows.map((row) => row.trip.id)).toEqual([
      dairy.id,
      sameTimeB.id,
      sameTimeA.id,
      bigShop.id
    ]);
  });

  it('gives each row its day and time, sections and list size', () => {
    const { rows } = tripRows(
      [bigShop, dairy],
      lists([
        [bigShop, 4],
        [dairy, 1]
      ]),
      null
    );

    expect(rows.map(({ at, sections, size }) => ({ at, sections, size }))).toEqual([
      { at: 'Tue 29 Dec 09:00', sections: 'Bakery, Dairy', size: '1 item' },
      { at: 'Sat 2 Jan 10:00', sections: 'All sections', size: '4 items' }
    ]);
  });

  it('says “Nothing to buy” for an empty or missing list', () => {
    const { rows } = tripRows([bigShop, dairy], lists([[bigShop, 0]]), null);

    expect(rows.map((row) => row.size)).toEqual(['Nothing to buy', 'Nothing to buy']);
  });

  it('puts the Now marker before the first trip at or after now', () => {
    const trips = [bigShop, dairy];

    expect(tripRows(trips, new Map(), '2026-12-30T12:00').nowIndex).toBe(1);
    expect(tripRows(trips, new Map(), '2027-01-02T10:00').nowIndex).toBe(1);
    expect(tripRows(trips, new Map(), '2027-01-02T10:01').nowIndex).toBe(2);
    expect(tripRows(trips, new Map(), '2026-12-26T00:00').nowIndex).toBe(0);
  });

  it('has no Now marker without a now', () => {
    expect(tripRows([bigShop], new Map(), null).nowIndex).toBeNull();
  });
});
