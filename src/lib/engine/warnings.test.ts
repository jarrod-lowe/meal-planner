import { describe, expect, it } from 'vitest';
import { plan, type Warning } from './index.js';
import { factsBuilder } from './test/facts-builder.js';

const NOW = '2027-01-03T12:00';

const warningsOf = (b: ReturnType<typeof factsBuilder>, now = NOW): Warning[] => {
  const { facts, catalogue } = b.build();
  return plan(facts, catalogue, now).warnings;
};

describe('plan: warnings', () => {
  describe('meal-without-recipe', () => {
    it('warns about an upcoming meal with no recipe', () => {
      const b = factsBuilder();
      const people = b.attendees('Ann');
      const meal = b.meal({ slot: 'dinner', at: '2027-01-03T18:30', eaters: people });
      expect(warningsOf(b)).toEqual([{ code: 'meal-without-recipe', mealId: meal.id }]);
    });

    it('warns when a mealtime is exactly now', () => {
      const b = factsBuilder();
      const people = b.attendees('Ann');
      const meal = b.meal({ slot: 'lunch', at: NOW, eaters: people });
      expect(warningsOf(b)).toEqual([{ code: 'meal-without-recipe', mealId: meal.id }]);
    });

    it("doesn't warn when every mealtime is before now", () => {
      const b = factsBuilder();
      const people = b.attendees('Ann');
      b.meal({ slot: 'dinner', ats: ['2027-01-01T18:30', '2027-01-03T11:59'], eaters: people });
      expect(warningsOf(b)).toEqual([]);
    });

    it('warns once when some mealtimes are past and some upcoming', () => {
      const b = factsBuilder();
      const people = b.attendees('Ann');
      const meal = b.meal({
        slot: 'dinner',
        ats: ['2027-01-01T18:30', '2027-01-03T18:30', '2027-01-04T18:30'],
        eaters: people
      });
      expect(warningsOf(b)).toEqual([{ code: 'meal-without-recipe', mealId: meal.id }]);
    });
  });

  describe('mealtime-without-attendees', () => {
    it('warns about each mealtime no one is eating', () => {
      const b = factsBuilder();
      const [ann] = b.attendees('Ann');
      const recipe = b.recipe('Soup', 2, []);
      const meal = b.meal({
        slot: 'lunch',
        ats: ['2027-01-04T12:30', '2027-01-05T12:30', '2027-01-06T12:30'],
        recipe
      });
      meal.mealtimes[1]!.attendeeIds.push(ann);
      expect(warningsOf(b)).toEqual([
        { code: 'mealtime-without-attendees', mealId: meal.id, mealtimeId: meal.mealtimes[0]!.id },
        { code: 'mealtime-without-attendees', mealId: meal.id, mealtimeId: meal.mealtimes[2]!.id }
      ]);
    });

    it('warns when every attendee has been deleted', () => {
      const b = factsBuilder();
      const recipe = b.recipe('Soup', 2, []);
      const meal = b.meal({ slot: 'lunch', at: '2027-01-04T12:30', recipe, eaters: [b.id()] });
      expect(warningsOf(b)).toEqual([
        { code: 'mealtime-without-attendees', mealId: meal.id, mealtimeId: meal.mealtimes[0]!.id }
      ]);
    });

    it('warns about past mealtimes too', () => {
      const b = factsBuilder();
      const recipe = b.recipe('Soup', 2, []);
      const meal = b.meal({ slot: 'lunch', at: '2027-01-01T12:30', recipe });
      expect(warningsOf(b)).toEqual([
        { code: 'mealtime-without-attendees', mealId: meal.id, mealtimeId: meal.mealtimes[0]!.id }
      ]);
    });
  });

  describe('dangling references', () => {
    it('warns about a missing recipe, and nothing else', () => {
      const b = factsBuilder();
      const people = b.attendees('Ann');
      const recipeId = b.id();
      const meal = b.meal({
        slot: 'dinner',
        ats: ['2027-01-04T18:30', '2027-01-05T18:30'],
        recipe: recipeId,
        eaters: people
      });
      expect(warningsOf(b)).toEqual([{ code: 'missing-recipe', mealId: meal.id, recipeId }]);
    });

    it('warns about a missing recipe for past meals too', () => {
      const b = factsBuilder();
      const people = b.attendees('Ann');
      const recipeId = b.id();
      const meal = b.meal({
        slot: 'dinner',
        at: '2027-01-01T18:30',
        recipe: recipeId,
        eaters: people
      });
      expect(warningsOf(b)).toEqual([{ code: 'missing-recipe', mealId: meal.id, recipeId }]);
    });

    it('warns once per recipe and missing ingredient, however many meals use it', () => {
      const b = factsBuilder();
      const people = b.attendees('Ann');
      const gone = b.id();
      const pasta = b.ingredient('Pasta', 'g');
      const recipe = b.recipe('Bolognese', 2, [
        [gone, 500],
        [pasta, 400]
      ]);
      b.meal({ slot: 'dinner', at: '2027-01-04T18:30', recipe, eaters: people });
      b.meal({ slot: 'dinner', at: '2027-01-05T18:30', recipe, eaters: people });
      expect(warningsOf(b)).toEqual([
        { code: 'missing-ingredient', ingredientId: gone, recipeId: recipe }
      ]);
    });

    it("doesn't warn about a recipe no meal uses", () => {
      const b = factsBuilder();
      b.recipe('Unused', 2, [[b.id(), 500]]);
      expect(warningsOf(b)).toEqual([]);
    });

    it('warns about a used recipe even when no one is eating it', () => {
      const b = factsBuilder();
      const gone = b.id();
      const recipe = b.recipe('Bolognese', 2, [[gone, 500]]);
      const meal = b.meal({ slot: 'dinner', at: '2027-01-04T18:30', recipe });
      expect(warningsOf(b)).toEqual([
        { code: 'mealtime-without-attendees', mealId: meal.id, mealtimeId: meal.mealtimes[0]!.id },
        { code: 'missing-ingredient', ingredientId: gone, recipeId: recipe }
      ]);
    });

    it('ignores a deleted attendee when others remain', () => {
      const b = factsBuilder();
      const [ann] = b.attendees('Ann');
      const recipe = b.recipe('Soup', 2, []);
      b.meal({ slot: 'dinner', at: '2027-01-04T18:30', recipe, eaters: [ann, b.id()] });
      expect(warningsOf(b)).toEqual([]);
    });
  });

  describe('order', () => {
    // Ids are minted in call order, so they sort in call order.
    function messyHoliday() {
      const b = factsBuilder();
      const people = b.attendees('Ann');
      const goneA = b.id();
      const goneB = b.id();
      const missingRecipe = b.id();
      const r1 = b.recipe('R1', 1, [
        [goneB, 1],
        [goneA, 1]
      ]);
      const r2 = b.recipe('R2', 1, [[goneA, 1]]);
      const m1 = b.meal({ slot: 'dinner', at: '2027-01-04T18:30' });
      const m2 = b.meal({ slot: 'lunch', at: '2027-01-04T12:30', recipe: r2 });
      const m3 = b.meal({
        slot: 'dinner',
        at: '2027-01-05T18:30',
        recipe: missingRecipe,
        eaters: people
      });
      b.meal({ slot: 'dinner', at: '2027-01-06T18:30', recipe: r1, eaters: people });
      const { facts, catalogue } = b.build();
      return { facts, catalogue, goneA, goneB, missingRecipe, r1, r2, m1, m2, m3 };
    }

    it('sorts by warning code, then by ids', () => {
      const h = messyHoliday();
      expect(plan(h.facts, h.catalogue, NOW).warnings).toEqual([
        { code: 'meal-without-recipe', mealId: h.m1.id },
        { code: 'mealtime-without-attendees', mealId: h.m1.id, mealtimeId: h.m1.mealtimes[0]!.id },
        { code: 'mealtime-without-attendees', mealId: h.m2.id, mealtimeId: h.m2.mealtimes[0]!.id },
        { code: 'missing-recipe', mealId: h.m3.id, recipeId: h.missingRecipe },
        { code: 'missing-ingredient', ingredientId: h.goneA, recipeId: h.r1 },
        { code: 'missing-ingredient', ingredientId: h.goneB, recipeId: h.r1 },
        { code: 'missing-ingredient', ingredientId: h.goneA, recipeId: h.r2 }
      ]);
    });

    it("doesn't depend on the order of the facts", () => {
      const forward = messyHoliday();
      const backward = messyHoliday();
      backward.facts.meals.reverse();
      backward.facts.attendees.reverse();
      backward.catalogue.recipes.reverse();
      backward.catalogue.recipes.forEach((r) => r.lines.reverse());
      expect(plan(backward.facts, backward.catalogue, NOW).warnings).toEqual(
        plan(forward.facts, forward.catalogue, NOW).warnings
      );
    });
  });

  describe('removed-more-than-stock', () => {
    it('clamps the balance to 0 and warns with the excess', () => {
      const b = factsBuilder();
      const beans = b.ingredient('Beans', 'can');
      b.add(beans, 2, '2027-01-02T09:00');
      const gave = b.remove(beans, 5, '2027-01-02T10:00');
      const { facts, catalogue } = b.build();
      const result = plan(facts, catalogue, NOW);

      expect(result.warnings).toEqual([
        { code: 'removed-more-than-stock', stockChangeId: gave.id, ingredientId: beans, excess: 3 }
      ]);
      expect(result.stock.get(beans)?.at(-1)).toMatchObject({ delta: -2, balance: 0 });
    });

    it("doesn't warn when removing exactly the balance", () => {
      const b = factsBuilder();
      const beans = b.ingredient('Beans', 'can');
      b.add(beans, 0.1, '2027-01-02T09:00');
      b.add(beans, 0.2, '2027-01-02T09:00');
      b.remove(beans, 0.3, '2027-01-02T10:00');
      expect(warningsOf(b)).toEqual([]);
    });
  });

  describe('outside-holiday-dates', () => {
    const cooked = (b: ReturnType<typeof factsBuilder>) => {
      const people = b.attendees('Ann');
      const recipe = b.recipe('Soup', 1, []);
      return { recipe, eaters: people };
    };

    it('warns once about a meal with a mealtime after endDate', () => {
      const b = factsBuilder({ startDate: '2027-01-01', endDate: '2027-01-07' });
      const meal = b.meal({ slot: 'dinner', at: '2027-01-08T18:30', ...cooked(b) });
      expect(warningsOf(b)).toEqual([{ code: 'outside-holiday-dates', mealId: meal.id }]);
    });

    it('warns once for a meal with several mealtimes outside the dates', () => {
      const b = factsBuilder({ startDate: '2027-01-02', endDate: '2027-01-07' });
      const meal = b.meal({
        slot: 'lunch',
        ats: ['2027-01-01T12:30', '2027-01-03T12:30', '2027-01-08T12:30'],
        ...cooked(b)
      });
      expect(warningsOf(b)).toEqual([{ code: 'outside-holiday-dates', mealId: meal.id }]);
    });

    it("doesn't warn about meals inside the dates, first and last days included", () => {
      const b = factsBuilder({ startDate: '2027-01-01', endDate: '2027-01-07' });
      b.meal({ slot: 'breakfast', ats: ['2027-01-01T00:00', '2027-01-07T23:59'], ...cooked(b) });
      expect(warningsOf(b)).toEqual([]);
    });

    it('warns about a stock change before startDate, which still counts', () => {
      const b = factsBuilder({ startDate: '2027-01-02', endDate: '2027-01-07' });
      const beans = b.ingredient('Beans', 'can');
      const early = b.add(beans, 3, '2027-01-01T09:00');
      b.add(beans, 1, '2027-01-02T09:00');
      const { facts, catalogue } = b.build();
      const result = plan(facts, catalogue, NOW);

      expect(result.warnings).toEqual([{ code: 'outside-holiday-dates', stockChangeId: early.id }]);
      expect(result.stock.get(beans)?.map((e) => e.balance)).toEqual([3, 4]);
    });
  });

  describe('missing-ingredient from a stock change', () => {
    it('skips the change and warns', () => {
      const b = factsBuilder();
      const gone = b.id();
      const change = b.add(gone, 3, '2027-01-02T09:00');
      const { facts, catalogue } = b.build();
      const result = plan(facts, catalogue, NOW);

      expect(result.warnings).toEqual([
        { code: 'missing-ingredient', ingredientId: gone, stockChangeId: change.id }
      ]);
      expect(result.stock.size).toBe(0);
    });
  });

  describe('stock warnings together', () => {
    function stockHoliday() {
      const b = factsBuilder({ startDate: '2027-01-02', endDate: '2027-01-07' });
      const [ann] = b.attendees('Ann');
      const beans = b.ingredient('Beans', 'can');
      const rice = b.ingredient('Rice', 'g');
      const gone = b.id();
      const recipe = b.recipe('Beans and rice', 1, [
        [beans, 1],
        [rice, 100]
      ]);
      const late = b.meal({ slot: 'dinner', at: '2027-01-09T18:30', recipe, eaters: [ann] });
      const r1 = b.remove(rice, 50, '2027-01-02T08:00');
      const r2 = b.remove(beans, 2, '2027-01-02T08:00');
      const ghost = b.add(gone, 1, '2027-01-01T08:00');
      const early = b.add(beans, 1, '2027-01-01T07:00');
      const { facts, catalogue } = b.build();
      return { facts, catalogue, beans, rice, gone, late, r1, r2, ghost, early };
    }

    it('sorts by code, then ids', () => {
      const h = stockHoliday();
      expect(plan(h.facts, h.catalogue, NOW).warnings).toEqual([
        { code: 'missing-ingredient', ingredientId: h.gone, stockChangeId: h.ghost.id },
        {
          code: 'removed-more-than-stock',
          stockChangeId: h.r1.id,
          ingredientId: h.rice,
          excess: 50
        },
        {
          code: 'removed-more-than-stock',
          stockChangeId: h.r2.id,
          ingredientId: h.beans,
          excess: 1
        },
        { code: 'outside-holiday-dates', stockChangeId: h.ghost.id },
        { code: 'outside-holiday-dates', stockChangeId: h.early.id },
        { code: 'outside-holiday-dates', mealId: h.late.id }
      ]);
    });

    it("doesn't depend on the order of the facts", () => {
      const forward = stockHoliday();
      const backward = stockHoliday();
      backward.facts.stockChanges.reverse();
      backward.facts.meals.reverse();
      backward.catalogue.ingredients.reverse();
      const a = plan(backward.facts, backward.catalogue, NOW);
      const b = plan(forward.facts, forward.catalogue, NOW);
      expect(a.warnings).toEqual(b.warnings);
      expect([...a.stock]).toEqual([...b.stock]);
      expect(a.shortfalls).toEqual(b.shortfalls);
    });
  });

  describe('trips', () => {
    it('warns about a trip the day after endDate, which still counts', () => {
      const b = factsBuilder({ startDate: '2027-01-01', endDate: '2027-01-07' });
      const [ann] = b.attendees('Ann');
      const beans = b.ingredient('Beans', 'can');
      const recipe = b.recipe('Beans on toast', 1, [[beans, 2]]);
      const trip = b.trip('Late shop', '2027-01-08T09:00');
      b.meal({ slot: 'dinner', at: '2027-01-08T18:30', recipe, eaters: [ann] });
      const { facts, catalogue } = b.build();
      const result = plan(facts, catalogue, NOW);

      expect(result.warnings).toEqual([
        { code: 'outside-holiday-dates', tripId: trip.id },
        { code: 'outside-holiday-dates', mealId: facts.meals[0]!.id }
      ]);
      expect(result.shoppingLists.get(trip.id)).toEqual([
        { ingredientId: beans, listQuantity: 2, recordedQuantity: 0 }
      ]);
      expect(result.shortfalls).toEqual([]);
    });

    it("doesn't warn about trips inside the dates, first and last days included", () => {
      const b = factsBuilder({ startDate: '2027-01-01', endDate: '2027-01-07' });
      b.trip('First', '2027-01-01T00:00');
      b.trip('Last', '2027-01-07T23:59');
      expect(warningsOf(b, '2027-01-01T00:00')).toEqual([]);
    });

    describe('trip-not-finished', () => {
      it('warns about a planned trip whose time has passed, with or without purchases', () => {
        const b = factsBuilder();
        const beans = b.ingredient('Beans', 'can');
        const bought = b.trip('Big shop', '2027-01-02T10:00');
        const empty = b.trip('Top-up', '2027-01-03T11:59');
        b.purchase(bought.id, beans, 2);
        expect(warningsOf(b, '2027-01-03T12:00')).toEqual([
          { code: 'trip-not-finished', tripId: bought.id },
          { code: 'trip-not-finished', tripId: empty.id }
        ]);
      });

      it("doesn't warn about a trip at exactly now, or later", () => {
        const b = factsBuilder();
        b.trip('Big shop', '2027-01-03T12:00');
        b.trip('Top-up', '2027-01-04T10:00');
        expect(warningsOf(b, '2027-01-03T12:00')).toEqual([]);
      });

      it("doesn't warn about a done trip whose time has passed", () => {
        const b = factsBuilder();
        b.trip('Big shop', '2027-01-02T10:00', undefined, { status: 'done' });
        expect(warningsOf(b, '2027-01-03T12:00')).toEqual([]);
      });

      it('still walks an unfinished trip as planned', () => {
        const b = factsBuilder();
        const [ann] = b.attendees('Ann');
        const beans = b.ingredient('Beans', 'can');
        const recipe = b.recipe('Beans on toast', 1, [[beans, 2]]);
        const trip = b.trip('Big shop', '2027-01-02T10:00');
        b.meal({ slot: 'dinner', at: '2027-01-02T18:30', recipe, eaters: [ann] });
        const { facts, catalogue } = b.build();
        const result = plan(facts, catalogue, '2027-01-03T12:00');

        expect(result.warnings).toEqual([{ code: 'trip-not-finished', tripId: trip.id }]);
        expect(result.shoppingLists.get(trip.id)).toEqual([
          { ingredientId: beans, listQuantity: 2, recordedQuantity: 0 }
        ]);
        expect(result.shortfalls).toEqual([]);
      });
    });

    describe('purchases', () => {
      it('warns about a purchase of a missing ingredient, with its stockChangeId', () => {
        const b = factsBuilder();
        const gone = b.id();
        const trip = b.trip('Big shop', '2027-01-04T10:00');
        const purchase = b.purchase(trip.id, gone, 2);
        const { facts, catalogue } = b.build();
        const result = plan(facts, catalogue, NOW);

        expect(result.warnings).toEqual([
          { code: 'missing-ingredient', ingredientId: gone, stockChangeId: purchase.id }
        ]);
        expect(result.stock.size).toBe(0);
        expect(result.shoppingLists.get(trip.id)).toEqual([]);
      });

      it("doesn't warn about a purchase on a deleted trip", () => {
        const b = factsBuilder();
        const beans = b.ingredient('Beans', 'can');
        b.purchase(b.id(), beans, 2);
        const { facts, catalogue } = b.build();
        const result = plan(facts, catalogue, NOW);

        expect(result.warnings).toEqual([]);
        expect(result.stock.size).toBe(0);
      });

      it('sorts purchase and trip warnings deterministically, whatever the facts order', () => {
        const build = () => {
          const b = factsBuilder({ startDate: '2027-01-02', endDate: '2027-01-07' });
          const beans = b.ingredient('Beans', 'can');
          const first = b.trip('First', '2027-01-01T10:00');
          const second = b.trip('Second', '2027-01-02T10:00', ['dairy']);
          const ghostA = b.purchase(second.id, b.id(), 1);
          const ghostB = b.purchase(first.id, b.id(), 1);
          b.purchase(second.id, beans, 1);
          b.purchase(first.id, beans, 1);
          const { facts, catalogue } = b.build();
          return { facts, catalogue, first, second, ghostA, ghostB };
        };
        const forward = build();
        const backward = build();
        backward.facts.trips.reverse();
        backward.facts.stockChanges.reverse();
        const a = plan(backward.facts, backward.catalogue, NOW);
        const f = plan(forward.facts, forward.catalogue, NOW);

        expect(f.warnings).toEqual([
          {
            code: 'missing-ingredient',
            ingredientId: forward.ghostA.ingredientId,
            stockChangeId: forward.ghostA.id
          },
          {
            code: 'missing-ingredient',
            ingredientId: forward.ghostB.ingredientId,
            stockChangeId: forward.ghostB.id
          },
          { code: 'trip-not-finished', tripId: forward.first.id },
          { code: 'trip-not-finished', tripId: forward.second.id },
          { code: 'outside-holiday-dates', tripId: forward.first.id }
        ]);
        expect(a.warnings).toEqual(f.warnings);
        expect([...a.shoppingLists]).toEqual([...f.shoppingLists]);
        expect([...a.stock]).toEqual([...f.stock]);
      });
    });

    function tripHoliday() {
      const b = factsBuilder({ startDate: '2027-01-02', endDate: '2027-01-07' });
      const [ann] = b.attendees('Ann');
      const beans = b.ingredient('Beans', 'can');
      const peas = b.ingredient('Peas', 'bag', 'frozen');
      const recipe = b.recipe('Beans and peas', 1, [
        [beans, 1],
        [peas, 1]
      ]);
      const late = b.meal({ slot: 'dinner', at: '2027-01-09T18:30', recipe, eaters: [ann] });
      b.meal({ slot: 'lunch', at: '2027-01-03T12:30', recipe, eaters: [ann] });
      const early = b.add(beans, 1, '2027-01-01T07:00');
      const after = b.trip('After', '2027-01-08T10:00');
      const before = b.trip('Before', '2027-01-01T10:00', ['pantry']);
      const inside = b.trip('Inside', '2027-01-03T10:00');
      const { facts, catalogue } = b.build();
      return { facts, catalogue, late, early, after, before, inside };
    }

    it('sorts trip-not-finished by trip, and outside-holiday-dates by stock change, then trip, then meal ids', () => {
      const h = tripHoliday();
      expect(plan(h.facts, h.catalogue, NOW).warnings).toEqual([
        { code: 'trip-not-finished', tripId: h.before.id },
        { code: 'trip-not-finished', tripId: h.inside.id },
        { code: 'outside-holiday-dates', stockChangeId: h.early.id },
        { code: 'outside-holiday-dates', tripId: h.after.id },
        { code: 'outside-holiday-dates', tripId: h.before.id },
        { code: 'outside-holiday-dates', mealId: h.late.id }
      ]);
    });

    it("doesn't depend on the order of the facts", () => {
      const forward = tripHoliday();
      const backward = tripHoliday();
      backward.facts.trips.reverse();
      backward.facts.stockChanges.reverse();
      backward.facts.meals.reverse();
      backward.catalogue.ingredients.reverse();
      const a = plan(backward.facts, backward.catalogue, NOW);
      const b = plan(forward.facts, forward.catalogue, NOW);
      expect(a.warnings).toEqual(b.warnings);
      expect([...a.shoppingLists]).toEqual([...b.shoppingLists]);
      expect([...a.shoppingLists.keys()]).toEqual([
        forward.before.id,
        forward.inside.id,
        forward.after.id
      ]);
      expect([...a.stock]).toEqual([...b.stock]);
      expect(a.shortfalls).toEqual(b.shortfalls);
    });
  });
});
