// Runs in the components project, where `$derived` is reactive.
import { describe, expect, it } from 'vitest';
import type { Schemas } from '#lib/api/client.js';
import { ingredient, loadedCatalogue, recipe, stored } from '#lib/test/catalogue.js';
import { facts, loadedHoliday, meta } from '#lib/test/holiday.js';
import { engineFacts, PlanStore } from './plan.svelte.js';

const ann = { id: '0190a0b0-0000-7000-8000-0000000000a1', name: 'Ann', version: 1, ...meta };
const bob = { id: '0190a0b0-0000-7000-8000-0000000000a2', name: 'Bob', version: 1, ...meta };
const mince = ingredient('Mince', 'g');
const bolognese = recipe('Bolognese', {
  servings: 4,
  lines: [{ ingredientId: mince.id, quantity: 500 }]
});

const dinner = (attendeeIds: string[], version = 1): Schemas['Meal'] => ({
  id: '0190a0b0-0000-7000-8000-0000000000c1',
  name: '1 Jan Dinner',
  slot: 'dinner',
  recipeId: bolognese.id,
  mealtimes: [{ id: '0190a0b0-0000-7000-8000-0000000000d1', at: '2027-01-01T18:30', attendeeIds }],
  version,
  ...meta
});

async function setup(initial = facts({ attendees: [ann, bob], meals: [dinner([ann.id])] })) {
  const holiday = await loadedHoliday(initial);
  const catalogue = await loadedCatalogue({ recipes: [bolognese], ingredients: [mince] });
  const clock = $state<{ now: string | null }>({ now: '2026-12-26T09:00' });
  const store = new PlanStore({
    holiday: holiday.store,
    catalogue: catalogue.store,
    now: {
      get current() {
        return clock.now;
      }
    }
  });
  return { holiday, catalogue, clock, store };
}

const mealFields = ({ name, slot, recipeId, mealtimes }: Schemas['Meal']) => ({
  name,
  slot,
  recipeId,
  mealtimes
});

const minceFor = (store: PlanStore) =>
  store.plan?.consumption.get('0190a0b0-0000-7000-8000-0000000000d1');

describe('PlanStore', () => {
  it('works out the plan from the holiday, the catalogue and now', async () => {
    const { store } = await setup();

    expect(minceFor(store)).toEqual([{ ingredientId: mince.id, quantity: 125 }]);
    expect(store.plan?.warnings).toEqual([]);
  });

  it('re-derives when the facts change', async () => {
    const { store, holiday } = await setup();
    expect(minceFor(store)?.[0]?.quantity).toBe(125);

    holiday.reply('PUT', stored);
    const saving = holiday.store.mutate({
      kind: 'meals',
      id: dinner([]).id,
      fields: mealFields(dinner([ann.id, bob.id]))
    });

    // Optimistic: the plan moves before the write lands.
    expect(minceFor(store)?.[0]?.quantity).toBe(250);
    await saving;
    expect(minceFor(store)?.[0]?.quantity).toBe(250);
  });

  it('re-derives with an optimistic stock change', async () => {
    const { store, holiday } = await setup();
    expect(store.plan?.shortfalls.map((s) => s.missing)).toEqual([125]);

    holiday.reply('PUT', stored);
    const saving = holiday.store.mutate({
      kind: 'stockChanges',
      id: '0190a0b0-0000-7000-8000-0000000000e1',
      fields: { kind: 'add', ingredientId: mince.id, quantity: 100, at: '2027-01-01T09:00' },
      label: mince.name
    });

    // Optimistic: the shortfall shrinks before the write lands.
    expect(store.plan?.shortfalls.map((s) => s.missing)).toEqual([25]);
    await saving;
    expect(store.plan?.shortfalls.map((s) => s.missing)).toEqual([25]);
  });

  it('re-derives with an optimistic trip and its list', async () => {
    const { store, holiday } = await setup();
    const tripId = '0190a0b0-0000-7000-8000-0000000000f1';
    expect(store.plan?.shortfalls.map((s) => s.missing)).toEqual([125]);

    holiday.reply('PUT', stored);
    const saving = holiday.store.mutate({
      kind: 'trips',
      id: tripId,
      fields: { name: 'Big shop', at: '2027-01-01T10:00', sections: ['pantry'], status: 'planned' },
      label: 'Big shop'
    });

    // Optimistic: the trip covers the need, and lists it, before the write lands.
    const listed = () =>
      store.plan?.shoppingLists.get(tripId)?.map((line) => [line.ingredientId, line.listQuantity]);
    expect(store.plan?.shortfalls).toEqual([]);
    expect(listed()).toEqual([[mince.id, 125]]);
    await saving;
    expect(listed()).toEqual([[mince.id, 125]]);
  });

  it('re-derives with an optimistic purchase, recorded on its trip', async () => {
    const tripId = '0190a0b0-0000-7000-8000-0000000000f1';
    const bigShop: Schemas['ShoppingTrip'] = {
      id: tripId,
      name: 'Big shop',
      at: '2027-01-01T10:00',
      sections: ['pantry'],
      status: 'done',
      version: 1,
      ...meta
    };
    const { store, holiday } = await setup(
      facts({ attendees: [ann], meals: [dinner([ann.id])], trips: [bigShop] })
    );
    const line = () => store.plan?.shoppingLists.get(tripId)?.[0];
    // A done trip with nothing recorded buys nothing.
    expect(store.plan?.shortfalls.map((s) => s.missing)).toEqual([125]);

    holiday.reply('PUT', stored);
    const saving = holiday.store.mutate({
      kind: 'stockChanges',
      id: '0190a0b0-0000-7000-8000-0000000000e2',
      fields: { kind: 'purchase', tripId, ingredientId: mince.id, quantity: 100 },
      label: mince.name
    });

    // Optimistic: the line records it, and only what was bought counts.
    expect(line()).toMatchObject({ listQuantity: 125, recordedQuantity: 100 });
    expect(store.plan?.shortfalls.map((s) => s.missing)).toEqual([25]);
    await saving;
    expect(line()).toMatchObject({ listQuantity: 125, recordedQuantity: 100 });
  });

  it('re-derives when now passes a meal without a recipe', async () => {
    const meal = { ...dinner([ann.id]), recipeId: null };
    const { store, clock } = await setup(facts({ attendees: [ann], meals: [meal] }));
    expect(store.plan?.warnings.map((w) => w.code)).toEqual(['meal-without-recipe']);

    clock.now = '2027-01-01T18:31';
    expect(store.plan?.warnings).toEqual([]);
  });

  it('is null until the holiday, the catalogue and now are all there', async () => {
    const { store, clock, holiday } = await setup();

    clock.now = null;
    expect(store.plan).toBeNull();
    clock.now = '2026-12-26T09:00';
    expect(store.plan).not.toBeNull();
    holiday.store.clear();
    expect(store.plan).toBeNull();
  });
});

describe('engineFacts', () => {
  it('keeps the holiday, attendees and meals, and drops the members', () => {
    const input = facts({ attendees: [ann], meals: [dinner([ann.id])], members: [] });

    expect(engineFacts(input)).toEqual({
      holiday: input.holiday,
      attendees: [ann],
      meals: [dinner([ann.id])],
      trips: [],
      stockChanges: []
    });
  });

  it('passes stock changes and trips through', () => {
    const brought: Schemas['StockChange'] = {
      id: '0190a0b0-0000-7000-8000-0000000000e1',
      kind: 'add',
      ingredientId: mince.id,
      quantity: 500,
      at: '2027-01-01T09:00',
      note: 'Brought from home',
      version: 1,
      ...meta
    };
    const bigShop: Schemas['ShoppingTrip'] = {
      id: '0190a0b0-0000-7000-8000-0000000000f1',
      name: 'Big shop',
      at: '2027-01-01T10:00',
      sections: ['bakery', 'dairy'],
      status: 'planned',
      version: 1,
      ...meta
    };
    const input = facts({ stockChanges: [brought], trips: [bigShop] });

    expect(engineFacts(input)).toMatchObject({ trips: [bigShop], stockChanges: [brought] });
  });
});
