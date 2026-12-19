import { describe, expect, it } from 'vitest';
import { stockEvents, type StockEvent } from './events.js';
import { plan } from './index.js';
import { factsBuilder } from './test/facts-builder.js';
import { permutations } from './test/permutations.js';

const NOW = '2027-01-01T00:00';

/** Each ingredient's events, as `[type, at, id]` (the change's, the trip's or the mealtime's). */
function eventsOf(b: ReturnType<typeof factsBuilder>) {
  const { facts, catalogue } = b.build();
  const { consumption } = plan(facts, catalogue, NOW);
  const ingredients = new Map(catalogue.ingredients.map((i) => [i.id, i]));
  return stockEvents(facts, consumption, ingredients);
}

const brief = (e: StockEvent) =>
  e.type === 'manual'
    ? ['manual', e.at, e.change.id]
    : e.type === 'trip' || e.type === 'extra'
      ? [e.type, e.at, e.trip.id]
      : ['mealtime', e.at, e.mealtimeId];

describe('stockEvents', () => {
  it('sorts events by at', () => {
    const b = factsBuilder();
    const people = b.attendees('Ann');
    const beans = b.ingredient('Beans', 'can');
    const recipe = b.recipe('Beans on toast', 1, [[beans, 1]]);
    const later = b.add(beans, 2, '2027-01-03T09:00');
    const meal = b.meal({
      slot: 'dinner',
      ats: ['2027-01-04T18:30', '2027-01-02T18:30'],
      recipe,
      eaters: people
    });
    const earlier = b.add(beans, 1, '2027-01-01T09:00');

    expect(eventsOf(b).get(beans)?.map(brief)).toEqual([
      ['manual', '2027-01-01T09:00', earlier.id],
      ['mealtime', '2027-01-02T18:30', meal.mealtimes[0]!.id],
      ['manual', '2027-01-03T09:00', later.id],
      ['mealtime', '2027-01-04T18:30', meal.mealtimes[1]!.id]
    ]);
  });

  it('puts a manual change before a mealtime at the same time', () => {
    const b = factsBuilder();
    const people = b.attendees('Ann');
    const beans = b.ingredient('Beans', 'can');
    const recipe = b.recipe('Beans on toast', 1, [[beans, 1]]);
    const meal = b.meal({ slot: 'dinner', at: '2027-01-01T18:30', recipe, eaters: people });
    const change = b.remove(beans, 1, '2027-01-01T18:30');

    expect(eventsOf(b).get(beans)?.map(brief)).toEqual([
      ['manual', '2027-01-01T18:30', change.id],
      ['mealtime', '2027-01-01T18:30', meal.mealtimes[0]!.id]
    ]);
  });

  it('sorts manual changes at the same time by id', () => {
    const b = factsBuilder();
    const beans = b.ingredient('Beans', 'can');
    const second = b.add(beans, 1, '2027-01-01T09:00');
    const first = b.remove(beans, 1, '2027-01-01T09:00', { id: b.id().replace(/^0/, '/') });

    expect(eventsOf(b).get(beans)?.map(brief)).toEqual([
      ['manual', '2027-01-01T09:00', first.id],
      ['manual', '2027-01-01T09:00', second.id]
    ]);
  });

  it('sorts mealtimes at the same time by slot, then meal id, then mealtime id, whatever their names', () => {
    const b = factsBuilder();
    const people = b.attendees('Ann');
    const beans = b.ingredient('Beans', 'can');
    const recipe = b.recipe('Beans on toast', 1, [[beans, 1]]);
    const at = '2027-01-01T18:30';
    const dinnerB = b.meal({ slot: 'dinner', name: 'Dinner B', at, recipe, eaters: people });
    const dinnerA = b.meal({ slot: 'dinner', name: 'Dinner A', at, recipe, eaters: people });
    const lunch = b.meal({ slot: 'lunch', name: 'Zebra', at, recipe, eaters: people });
    const twice = b.meal({
      slot: 'other',
      name: 'Aardvark',
      ats: [at, at],
      recipe,
      eaters: people
    });
    twice.mealtimes[1]!.id = b.id().replace(/^0/, '/');

    expect(eventsOf(b).get(beans)?.map(brief)).toEqual([
      ['mealtime', at, lunch.mealtimes[0]!.id],
      ['mealtime', at, dinnerB.mealtimes[0]!.id],
      ['mealtime', at, dinnerA.mealtimes[0]!.id],
      ['mealtime', at, twice.mealtimes[1]!.id],
      ['mealtime', at, twice.mealtimes[0]!.id]
    ]);
  });

  it('sorts two nameless meals at the same time by slot, then meal id', () => {
    const b = factsBuilder();
    const people = b.attendees('Ann');
    const beans = b.ingredient('Beans', 'can');
    const recipe = b.recipe('Beans on toast', 1, [[beans, 1]]);
    const at = '2027-01-01T18:30';
    const first = b.meal({ slot: 'dinner', name: '', at, recipe, eaters: people });
    const second = b.meal({ slot: 'dinner', name: '', at, recipe, eaters: people });
    const breakfast = b.meal({ slot: 'breakfast', name: '', at, recipe, eaters: people });
    // Mealtime ids that sort the other way, so only the meal id decides.
    first.mealtimes[0]!.id = 'z' + first.mealtimes[0]!.id;

    expect(eventsOf(b).get(beans)?.map(brief)).toEqual([
      ['mealtime', at, breakfast.mealtimes[0]!.id],
      ['mealtime', at, first.mealtimes[0]!.id],
      ['mealtime', at, second.mealtimes[0]!.id]
    ]);
  });

  it('sorts mealtimes at the same time the same way for every order of the meals', () => {
    const b = factsBuilder();
    const people = b.attendees('Ann');
    const beans = b.ingredient('Beans', 'can');
    const recipe = b.recipe('Beans on toast', 1, [[beans, 1]]);
    const at = '2027-01-01T18:30';
    b.meal({ slot: 'dinner', name: 'Dinner B', at, recipe, eaters: people });
    b.meal({ slot: 'dinner', name: '', at, recipe, eaters: people });
    b.meal({ slot: 'lunch', name: 'Dinner A', at, recipe, eaters: people });
    const { facts, catalogue } = b.build();
    const { consumption } = plan(facts, catalogue, NOW);
    const ingredients = new Map(catalogue.ingredients.map((i) => [i.id, i]));
    const order = (meals: typeof facts.meals) =>
      stockEvents({ ...facts, meals }, consumption, ingredients)
        .get(beans)
        ?.map(brief);
    const expected = order(facts.meals);

    for (const meals of permutations(facts.meals)) expect(order(meals)).toEqual(expected);
  });

  it("keeps each ingredient's events separate, with the mealtime's need", () => {
    const b = factsBuilder();
    const people = b.attendees('Ann', 'Bob');
    const beans = b.ingredient('Beans', 'can');
    const bread = b.ingredient('Bread', 'slice', 'bakery');
    const unused = b.ingredient('Unused', 'g');
    const recipe = b.recipe('Beans on toast', 1, [
      [beans, 1],
      [bread, 2]
    ]);
    const meal = b.meal({ slot: 'lunch', at: '2027-01-01T12:30', recipe, eaters: people });
    const change = b.add(bread, 10, '2027-01-01T09:00');
    const mealtimeId = meal.mealtimes[0]!.id;
    const events = eventsOf(b);

    expect([...events.keys()]).toEqual([beans, bread]);
    expect(events.has(unused)).toBe(false);
    expect(events.get(beans)).toEqual([
      {
        type: 'mealtime',
        at: '2027-01-01T12:30',
        mealId: meal.id,
        slot: meal.slot,
        mealtimeId,
        quantity: 2
      }
    ]);
    expect(events.get(bread)).toEqual([
      { type: 'manual', at: '2027-01-01T09:00', change },
      {
        type: 'mealtime',
        at: '2027-01-01T12:30',
        mealId: meal.id,
        slot: meal.slot,
        mealtimeId,
        quantity: 4
      }
    ]);
  });

  it('orders ingredients by name, then unit, then id', () => {
    const b = factsBuilder();
    const cereal = b.ingredient('cereal', 'kg');
    const beansTin = b.ingredient('Beans', 'tin');
    const beansCan = b.ingredient('Beans', 'can');
    const apples = b.ingredient('Apples', 'kg', 'produce');
    for (const i of [cereal, beansTin, beansCan, apples]) b.add(i, 1, '2027-01-01T09:00');

    expect([...eventsOf(b).keys()]).toEqual([apples, beansCan, beansTin, cereal]);
  });

  it('skips a stock change whose ingredient is missing, and uses a soft-deleted one', () => {
    const b = factsBuilder();
    const old = b.ingredient('Old beans', 'can', 'pantry', { deleted: true });
    const missing = b.id();
    b.add(missing, 1, '2027-01-01T09:00');
    const kept = b.add(old, 1, '2027-01-01T09:00');
    const events = eventsOf(b);

    expect([...events.keys()]).toEqual([old]);
    expect(events.get(old)?.map(brief)).toEqual([['manual', '2027-01-01T09:00', kept.id]]);
  });

  it('makes a covering trip an event only for ingredients that have another event', () => {
    const b = factsBuilder();
    const people = b.attendees('Ann');
    const beans = b.ingredient('Beans', 'can', 'pantry');
    const peas = b.ingredient('Peas', 'bag', 'frozen');
    const flour = b.ingredient('Flour', 'kg', 'pantry');
    const milk = b.ingredient('Milk', 'l', 'dairy');
    const recipe = b.recipe('Beans and peas', 1, [
      [beans, 1],
      [peas, 1]
    ]);
    const meal = b.meal({ slot: 'dinner', at: '2027-01-02T18:30', recipe, eaters: people });
    const brought = b.add(milk, 1, '2027-01-01T09:00');
    const trip = b.trip('No freezer', '2027-01-01T10:00', ['dairy', 'pantry']);
    const events = eventsOf(b);

    expect([...events.keys()]).toEqual([beans, milk, peas]);
    expect(events.has(flour)).toBe(false);
    expect(events.get(beans)?.map(brief)).toEqual([
      ['trip', '2027-01-01T10:00', trip.id],
      ['mealtime', '2027-01-02T18:30', meal.mealtimes[0]!.id]
    ]);
    expect(events.get(beans)?.[0]).toEqual({
      type: 'trip',
      at: trip.at,
      trip,
      recorded: 0,
      notGetting: false
    });
    expect(events.get(milk)?.map(brief)).toEqual([
      ['manual', '2027-01-01T09:00', brought.id],
      ['trip', '2027-01-01T10:00', trip.id]
    ]);
    expect(events.get(peas)?.map(brief)).toEqual([
      ['mealtime', '2027-01-02T18:30', meal.mealtimes[0]!.id]
    ]);
  });

  it('puts a trip after a manual change and before a mealtime at the same time', () => {
    const b = factsBuilder();
    const people = b.attendees('Ann');
    const beans = b.ingredient('Beans', 'can');
    const recipe = b.recipe('Beans on toast', 1, [[beans, 1]]);
    const meal = b.meal({ slot: 'dinner', at: '2027-01-01T18:30', recipe, eaters: people });
    const trip = b.trip('Quick shop', '2027-01-01T18:30');
    const change = b.add(beans, 1, '2027-01-01T18:30');

    expect(eventsOf(b).get(beans)?.map(brief)).toEqual([
      ['manual', '2027-01-01T18:30', change.id],
      ['trip', '2027-01-01T18:30', trip.id],
      ['mealtime', '2027-01-01T18:30', meal.mealtimes[0]!.id]
    ]);
  });

  it('sorts trips at the same time by id', () => {
    const b = factsBuilder();
    const beans = b.ingredient('Beans', 'can');
    b.add(beans, 1, '2027-01-01T09:00');
    const second = b.trip('A shop', '2027-01-01T10:00');
    const first = b.trip('Z shop', '2027-01-01T10:00', undefined, {
      id: b.id().replace(/^0/, '/')
    });

    expect(eventsOf(b).get(beans)?.slice(1).map(brief)).toEqual([
      ['trip', '2027-01-01T10:00', first.id],
      ['trip', '2027-01-01T10:00', second.id]
    ]);
  });

  // DESIGN §3.4: recorded purchases always count, whatever the trip's sections.
  describe('purchases', () => {
    /** Each trip event as `[type, trip name, recorded]`. */
    const recorded = (b: ReturnType<typeof factsBuilder>, ingredientId: string) => {
      const { ids } = b.build();
      const names = new Map(Object.entries(ids.trips).map(([name, id]) => [id, name]));
      return (eventsOf(b).get(ingredientId) ?? []).flatMap((e) =>
        e.type === 'trip' || e.type === 'extra'
          ? [[e.type, names.get(e.trip.id), e.recorded] as const]
          : []
      );
    };

    it('gives a bought ingredient events, with its covering trips', () => {
      const b = factsBuilder();
      const beans = b.ingredient('Beans', 'can');
      const big = b.trip('Big shop', '2027-01-01T10:00', ['pantry']);
      b.trip('Top-up', '2027-01-03T10:00', ['pantry']);
      b.purchase(big.id, beans, 4);

      expect(recorded(b, beans)).toEqual([
        ['trip', 'Big shop', 4],
        ['trip', 'Top-up', 0]
      ]);
    });

    it('sums purchases of one ingredient on one trip', () => {
      const b = factsBuilder();
      const beans = b.ingredient('Beans', 'can');
      const big = b.trip('Big shop', '2027-01-01T10:00', ['pantry']);
      b.purchase(big.id, beans, 4);
      b.purchase(big.id, beans, 1.5);

      expect(recorded(b, beans)).toEqual([['trip', 'Big shop', 5.5]]);
    });

    it('counts purchases only on their own trip and ingredient', () => {
      const b = factsBuilder();
      const beans = b.ingredient('Beans', 'can');
      const rice = b.ingredient('Rice', 'bag');
      const big = b.trip('Big shop', '2027-01-01T10:00', ['pantry']);
      const top = b.trip('Top-up', '2027-01-03T10:00', ['pantry']);
      b.purchase(big.id, beans, 4);
      b.purchase(top.id, beans, 2);
      b.purchase(top.id, rice, 1);

      expect(recorded(b, beans)).toEqual([
        ['trip', 'Big shop', 4],
        ['trip', 'Top-up', 2]
      ]);
      expect(recorded(b, rice)).toEqual([
        ['trip', 'Big shop', 0],
        ['trip', 'Top-up', 1]
      ]);
    });

    it("makes a purchase on a trip that doesn't cover the section an extra purchase", () => {
      const b = factsBuilder();
      const people = b.attendees('Ann');
      const beans = b.ingredient('Beans', 'can');
      const recipe = b.recipe('Beans on toast', 1, [[beans, 1]]);
      const meal = b.meal({ slot: 'dinner', at: '2027-01-02T09:00', recipe, eaters: people });
      const dairy = b.trip('Corner dairy', '2027-01-02T09:00', ['dairy']);
      const change = b.add(beans, 1, '2027-01-02T09:00');
      b.purchase(dairy.id, beans, 1);

      expect(eventsOf(b).get(beans)?.map(brief)).toEqual([
        ['manual', '2027-01-02T09:00', change.id],
        ['extra', '2027-01-02T09:00', dairy.id],
        ['mealtime', '2027-01-02T09:00', meal.mealtimes[0]!.id]
      ]);
      expect(recorded(b, beans)).toEqual([['extra', 'Corner dairy', 1]]);
    });

    it('sorts an extra purchase with trips at the same time, by id', () => {
      const b = factsBuilder();
      const beans = b.ingredient('Beans', 'can');
      const covering = b.trip('Big shop', '2027-01-01T10:00', ['pantry']);
      const dairy = b.trip('Corner dairy', '2027-01-01T10:00', ['dairy'], {
        id: b.id().replace(/^0/, '/')
      });
      b.purchase(dairy.id, beans, 1);
      b.purchase(covering.id, beans, 2);

      expect(eventsOf(b).get(beans)?.map(brief)).toEqual([
        ['extra', '2027-01-01T10:00', dairy.id],
        ['trip', '2027-01-01T10:00', covering.id]
      ]);
    });

    it('gives nothing for a purchase on a deleted trip', () => {
      const b = factsBuilder();
      const beans = b.ingredient('Beans', 'can');
      b.trip('Big shop', '2027-01-01T10:00', ['pantry']);
      b.purchase(b.id(), beans, 4);

      expect(eventsOf(b).size).toBe(0);
    });

    it('gives nothing for a purchase of a missing ingredient', () => {
      const b = factsBuilder();
      const big = b.trip('Big shop', '2027-01-01T10:00', ['pantry']);
      b.purchase(big.id, b.id(), 4);

      expect(eventsOf(b).size).toBe(0);
    });

    it('counts a purchase of a soft-deleted ingredient', () => {
      const b = factsBuilder();
      const beans = b.ingredient('Beans', 'can', 'pantry', { deleted: true });
      const big = b.trip('Big shop', '2027-01-01T10:00', ['pantry']);
      b.purchase(big.id, beans, 4);

      expect(recorded(b, beans)).toEqual([['trip', 'Big shop', 4]]);
    });

    it('gives a done trip with no purchases a covering event that recorded nothing', () => {
      const b = factsBuilder();
      const beans = b.ingredient('Beans', 'can');
      b.add(beans, 1, '2027-01-01T09:00');
      b.trip('Big shop', '2027-01-01T10:00', ['pantry'], { status: 'done' });

      expect(recorded(b, beans)).toEqual([['trip', 'Big shop', 0]]);
    });
  });

  describe('not getting', () => {
    /** Each trip event as `[type, trip name, notGetting]`. */
    const marked = (b: ReturnType<typeof factsBuilder>, ingredientId: string) => {
      const { ids } = b.build();
      const names = new Map(Object.entries(ids.trips).map(([name, id]) => [id, name]));
      return (eventsOf(b).get(ingredientId) ?? []).flatMap((e) =>
        e.type === 'trip' || e.type === 'extra'
          ? [[e.type, names.get(e.trip.id), e.notGetting] as const]
          : []
      );
    };

    it('marks only its own trip and ingredient', () => {
      const b = factsBuilder();
      const beans = b.ingredient('Beans', 'can');
      const rice = b.ingredient('Rice', 'bag');
      b.add(beans, 1, '2027-01-01T09:00');
      b.add(rice, 1, '2027-01-01T09:00');
      const big = b.trip('Big shop', '2027-01-01T10:00', ['pantry']);
      b.trip('Top-up', '2027-01-03T10:00', ['pantry']);
      b.notGetting(big.id, beans);

      expect(marked(b, beans)).toEqual([
        ['trip', 'Big shop', true],
        ['trip', 'Top-up', false]
      ]);
      expect(marked(b, rice)).toEqual([
        ['trip', 'Big shop', false],
        ['trip', 'Top-up', false]
      ]);
    });

    it('marks a done trip and an extra purchase too', () => {
      const b = factsBuilder();
      const beans = b.ingredient('Beans', 'can');
      const big = b.trip('Big shop', '2027-01-01T10:00', ['pantry'], { status: 'done' });
      const dairy = b.trip('Corner dairy', '2027-01-02T10:00', ['dairy']);
      b.purchase(dairy.id, beans, 1);
      b.notGetting(big.id, beans);
      b.notGetting(dairy.id, beans);

      expect(marked(b, beans)).toEqual([
        ['trip', 'Big shop', true],
        ['extra', 'Corner dairy', true]
      ]);
    });

    it('gives an ingredient no events for a mark alone, or a mark on a deleted trip', () => {
      const b = factsBuilder();
      const beans = b.ingredient('Beans', 'can');
      const big = b.trip('Big shop', '2027-01-01T10:00', ['pantry']);
      b.notGetting(big.id, beans);
      b.notGetting(b.id(), beans);

      expect(eventsOf(b).size).toBe(0);
    });

    it('ignores a mark on a deleted trip', () => {
      const b = factsBuilder();
      const beans = b.ingredient('Beans', 'can');
      b.add(beans, 1, '2027-01-01T09:00');
      b.trip('Big shop', '2027-01-01T10:00', ['pantry']);
      b.notGetting(b.id(), beans);

      expect(marked(b, beans)).toEqual([['trip', 'Big shop', false]]);
    });
  });
});
