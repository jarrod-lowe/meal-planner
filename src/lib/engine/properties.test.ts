// Property tests of the engine's invariants (DESIGN §3, §10) on random small
// holidays. Locally each run takes a fresh seed, which fast-check prints with
// any failure; CI uses a fixed one so its runs repeat.
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { MEAL_SLOTS } from '#lib/model/slots.js';
import type { ShopSection } from '#lib/model/sections.js';
import { EPSILON, plan } from './index.js';
import type { Catalogue, HolidayFacts, Plan, NotGetting, Purchase, StockEntry } from './types.js';
import { factsBuilder } from './test/facts-builder.js';

const RUNS = { numRuns: 500, ...(process.env.CI ? { seed: 20270101 } : {}) };

/** Before every generated time, so every shortfall is upcoming. */
const BEFORE = '2026-12-31T00:00';

/** Three sections, so trips often cover some ingredients and not others. */
const SECTIONS: ShopSection[] = ['pantry', 'dairy', 'frozen'];

/** A coarse grid of the holiday's times, so events often share an `at`. */
const TIMES = ['01', '02', '03', '04', '05', '06', '07'].flatMap((day) =>
  ['08:00', '12:30', '17:00', '18:30'].map((time) => `2027-01-${day}T${time}`)
);
const at = fc.constantFrom(...TIMES);

/** Sevenths, so sums and differences aren't exact in binary. */
const quantity = fc.integer({ min: 1, max: 2000 }).map((n) => n / 7);

/** An index into a list that isn't built yet; taken modulo its length. */
const index = fc.nat({ max: 7 });

interface Options {
  /** Purchases recorded and trips finished, or every trip planned with nothing recorded. */
  recorded: boolean;
}

/** Up to 5 ingredients, 8 meals and 4 trips (PHASE_9 Decisions). */
const holidaySpec = ({ recorded }: Options) =>
  fc.record({
    ingredients: fc.array(
      fc.record({
        section: fc.constantFrom(...SECTIONS),
        keepsDays: fc.option(fc.integer({ min: 0, max: 4 }))
      }),
      { minLength: 1, maxLength: 5 }
    ),
    attendees: fc.integer({ min: 1, max: 3 }),
    meals: fc.array(
      fc.record({
        slot: fc.constantFrom(...MEAL_SLOTS),
        ats: fc.uniqueArray(at, { minLength: 1, maxLength: 3 }),
        recipe: fc.option(
          fc.record({
            servings: fc.integer({ min: 1, max: 4 }),
            lines: fc.array(fc.tuple(index, quantity), { minLength: 1, maxLength: 3 })
          }),
          { freq: 5 }
        ),
        eaters: fc.subarray([0, 1, 2]),
        cooks: fc.subarray([0, 1, 2]),
        helpYourself: fc.boolean()
      }),
      { maxLength: 8 }
    ),
    trips: fc.array(
      fc.record({
        at,
        sections: fc.subarray(SECTIONS),
        done: recorded ? fc.boolean() : fc.constant(false)
      }),
      { maxLength: 4 }
    ),
    changes: fc.array(
      fc.record({ kind: fc.constantFrom('add', 'remove'), ingredient: index, quantity, at }),
      { maxLength: 6 }
    ),
    purchases: recorded
      ? fc.array(fc.record({ trip: index, ingredient: index, quantity }), { maxLength: 6 })
      : fc.constant([]),
    /** `notGetting` marks: duplicates are likely, and mean the same as one. */
    marks: recorded
      ? fc.array(fc.record({ trip: index, ingredient: index }), { maxLength: 4 })
      : fc.constant([])
  });

type HolidaySpec = ReturnType<ReturnType<typeof holidaySpec>['generate']>['value'];

/** Builds a spec's facts with the facts builder. */
function build(spec: HolidaySpec) {
  const b = factsBuilder();
  const ingredients = spec.ingredients.map(({ section, keepsDays }, i) =>
    b.ingredient(`I${i}`, 'g', section, keepsDays === null ? {} : { keepsDays })
  );
  const attendees = Array.from({ length: spec.attendees }, (_, i) => b.attendees(`A${i}`)[0]);
  const ingredient = (i: number) => ingredients[i % ingredients.length]!;
  for (const meal of spec.meals) {
    const recipe =
      meal.recipe &&
      b.recipe(
        'R',
        meal.recipe.servings,
        meal.recipe.lines.map(([i, q]) => [ingredient(i), q])
      );
    const pick = (indexes: number[]) =>
      indexes.filter((i) => i < attendees.length).map((i) => attendees[i]!);
    b.meal({
      slot: meal.slot,
      ats: meal.ats,
      recipe,
      eaters: pick(meal.eaters),
      cooks: pick(meal.cooks),
      helpYourself: meal.helpYourself
    });
  }
  const trips = spec.trips.map((trip, i) =>
    b.trip(`T${i}`, trip.at, trip.sections, { status: trip.done ? 'done' : 'planned' })
  );
  for (const change of spec.changes) {
    const args = [ingredient(change.ingredient), change.quantity, change.at] as const;
    if (change.kind === 'add') b.add(...args);
    else b.remove(...args);
  }
  if (trips.length > 0) {
    for (const p of spec.purchases) {
      b.purchase(trips[p.trip % trips.length]!.id, ingredient(p.ingredient), p.quantity);
    }
    for (const m of spec.marks) {
      b.notGetting(trips[m.trip % trips.length]!.id, ingredient(m.ingredient));
    }
  }
  return { b, ...b.build() };
}

const holiday = (options: Options) => holidaySpec(options).map(build);

/** A small seeded generator, for shuffles that replay with the property's seed. */
function random(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 2 ** 32;
  };
}

function shuffle<T>(items: readonly T[], next: () => number): T[] {
  const out = [...items];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(next() * (i + 1));
    [out[i], out[j]] = [out[j]!, out[i]!];
  }
  return out;
}

/**
 * Every list in the facts and the catalogue shuffled. A recipe's lines keep
 * their order: it's the recipe's own, and its consumption lines follow it.
 */
function shuffled(facts: HolidayFacts, catalogue: Catalogue, seed: number) {
  const next = random(seed);
  return {
    facts: {
      holiday: facts.holiday,
      attendees: shuffle(facts.attendees, next),
      meals: shuffle(facts.meals, next).map((meal) => ({
        ...meal,
        mealtimes: shuffle(meal.mealtimes, next).map((m) => ({
          ...m,
          attendeeIds: shuffle(m.attendeeIds, next)
        }))
      })),
      trips: shuffle(facts.trips, next).map((t) => ({ ...t, sections: shuffle(t.sections, next) })),
      stockChanges: shuffle(facts.stockChanges, next)
    },
    catalogue: {
      recipes: shuffle(catalogue.recipes, next),
      ingredients: shuffle(catalogue.ingredients, next)
    }
  };
}

/** The timeline with `assumed` cleared, to compare a planned trip's stock with a done one's. */
const withoutAssumed = (stock: Plan['stock']) =>
  new Map(
    [...stock].map(([id, entries]) => [
      id,
      entries.map((e): StockEntry =>
        e.source.type === 'trip' ? { ...e, source: { ...e.source, assumed: false } } : e
      )
    ])
  );

/** Which timeline entry a batch or take came from: its time and source. */
const entryKey = ({ at, source }: Pick<StockEntry, 'at' | 'source'>) =>
  `${at} ${JSON.stringify(source)}`;

describe('plan: properties', () => {
  it('has no shortfall at a mealtime with a covering trip at or before it, when every trip is planned and nothing is recorded', () => {
    fc.assert(
      fc.property(holiday({ recorded: false }), ({ facts, catalogue }) => {
        const result = plan(facts, catalogue, BEFORE);
        const sections = new Map(catalogue.ingredients.map((i) => [i.id, i.shopSection]));
        const covered = result.shortfalls.filter((s) =>
          facts.trips.some(
            (t) => t.at <= s.at && t.sections.includes(sections.get(s.ingredientId)!)
          )
        );
        expect(result.shortfalls.every((s) => !s.past)).toBe(true);
        expect(covered).toEqual([]);
      }),
      RUNS
    );
  });

  it('gives the same balances and shortfalls when each trip buys exactly its list and is finished', () => {
    fc.assert(
      fc.property(holiday({ recorded: false }), ({ b, facts, catalogue }) => {
        const before = plan(facts, catalogue, BEFORE);
        const purchases = facts.trips.flatMap((trip) =>
          (before.shoppingLists.get(trip.id) ?? []).map((line): Purchase => ({
            id: b.id(),
            kind: 'purchase',
            tripId: trip.id,
            ingredientId: line.ingredientId,
            quantity: line.listQuantity,
            version: 1,
            updatedAt: '2027-01-01T00:00:00Z',
            updatedBy: 'test-user'
          }))
        );
        const after = plan(
          {
            ...facts,
            trips: facts.trips.map((t) => ({ ...t, status: 'done' as const })),
            stockChanges: [...facts.stockChanges, ...purchases]
          },
          catalogue,
          BEFORE
        );

        expect(withoutAssumed(after.stock)).toEqual(withoutAssumed(before.stock));
        expect(after.shortfalls).toEqual(before.shortfalls);
        for (const entries of after.stock.values()) {
          expect(entries.some((e) => e.source.type === 'trip' && e.source.assumed)).toBe(false);
        }
      }),
      RUNS
    );
  });

  it('gives an equal plan whatever the order of the facts', () => {
    fc.assert(
      fc.property(
        holiday({ recorded: true }),
        at,
        fc.noShrink(fc.integer()),
        ({ facts, catalogue }, now, seed) => {
          const reordered = shuffled(facts, catalogue, seed);
          expect(plan(reordered.facts, reordered.catalogue, now)).toEqual(
            plan(facts, catalogue, now)
          );
        }
      ),
      RUNS
    );
  });

  it('never takes a balance below 0, and every shortfall misses its need less what was there', () => {
    fc.assert(
      fc.property(holiday({ recorded: true }), at, ({ facts, catalogue }, now) => {
        const result = plan(facts, catalogue, now);
        for (const entries of result.stock.values()) {
          for (const entry of entries) expect(entry.balance).toBeGreaterThanOrEqual(0);
        }
        for (const s of result.shortfalls) {
          expect(s.available).toBeGreaterThanOrEqual(0);
          expect(s.missing).toBeGreaterThan(EPSILON);
          expect(s.missing).toBe(s.needed - s.available);
          expect(s.past).toBe(s.at < now);
        }
      }),
      RUNS
    );
  });

  it('moves stock by exactly what was recorded on a done trip, a trip not getting the ingredient, or a trip not covering the section', () => {
    fc.assert(
      fc.property(holiday({ recorded: true }), ({ facts, catalogue }) => {
        const result = plan(facts, catalogue, BEFORE);
        const sections = new Map(catalogue.ingredients.map((i) => [i.id, i.shopSection]));
        for (const trip of facts.trips) {
          for (const [ingredientId, entries] of result.stock) {
            const covers = trip.sections.includes(sections.get(ingredientId)!);
            const marked = facts.stockChanges.some(
              (c) =>
                c.kind === 'notGetting' && c.tripId === trip.id && c.ingredientId === ingredientId
            );
            if (trip.status === 'planned' && covers && !marked) continue;
            const recorded = facts.stockChanges
              .filter((c): c is Purchase => c.kind === 'purchase' && c.tripId === trip.id)
              .filter((c) => c.ingredientId === ingredientId)
              .reduce((sum, c) => sum + c.quantity, 0);
            const moved = entries.filter(
              (e) => e.source.type === 'trip' && e.source.tripId === trip.id
            );
            expect(moved.map((e) => e.delta)).toEqual(recorded > EPSILON ? [recorded] : []);
            expect(moved.every((e) => e.source.type === 'trip' && !e.source.assumed)).toBe(true);
          }
        }
      }),
      RUNS
    );
  });

  it('plans a trip not getting any ingredient as if it were finished', () => {
    fc.assert(
      fc.property(holiday({ recorded: true }), at, ({ b, facts, catalogue }, now) => {
        const marks = facts.trips.flatMap((trip) =>
          catalogue.ingredients.map((ingredient): NotGetting => ({
            id: b.id(),
            kind: 'notGetting',
            tripId: trip.id,
            ingredientId: ingredient.id,
            version: 1,
            updatedAt: '2027-01-01T00:00:00Z',
            updatedBy: 'test-user'
          }))
        );
        const marked = plan(
          { ...facts, stockChanges: [...facts.stockChanges, ...marks] },
          catalogue,
          now
        );
        const done = plan(
          { ...facts, trips: facts.trips.map((t) => ({ ...t, status: 'done' as const })) },
          catalogue,
          now
        );
        const lists = (result: Plan) =>
          new Map(
            [...result.shoppingLists].map(([tripId, lines]) => [
              tripId,
              lines.map(({ ingredientId, listQuantity, recordedQuantity }) => ({
                ingredientId,
                listQuantity,
                recordedQuantity
              }))
            ])
          );

        expect(marked.stock).toEqual(done.stock);
        expect(marked.shortfalls).toEqual(done.shortfalls);
        expect(marked.batches).toEqual(done.batches);
        expect(lists(marked)).toEqual(lists(done));
        for (const lines of marked.shoppingLists.values()) {
          expect(lines.every((line) => line.notGetting === true)).toBe(true);
        }
      }),
      RUNS
    );
  });

  it("keeps every ingredient's batches summing to its balance after every timeline entry", () => {
    fc.assert(
      fc.property(holiday({ recorded: true }), at, ({ facts, catalogue }, now) => {
        const result = plan(facts, catalogue, now);
        for (const [ingredientId, batches] of result.batches) {
          const entries = result.stock.get(ingredientId) ?? [];
          const index = new Map(entries.map((e, i) => [entryKey(e), i]));
          const moved = entries.map(() => 0);
          for (const batch of batches) {
            const added = index.get(entryKey(batch));
            expect(added).toBeDefined();
            moved[added!]! += batch.quantity;
            for (const take of batch.takes) {
              const taken = index.get(entryKey(take));
              expect(taken).toBeDefined();
              expect(taken!).toBeGreaterThan(added!);
              moved[taken!]! -= take.quantity;
            }
          }
          let sum = 0;
          entries.forEach((entry, i) => {
            sum += moved[i]!;
            expect(Math.abs(sum - entry.balance)).toBeLessThan(1e-6);
          });
        }
      }),
      RUNS
    );
  });

  it('leaves every other output unchanged when ingredients have keep times', () => {
    fc.assert(
      fc.property(holiday({ recorded: true }), at, ({ facts, catalogue }, now) => {
        const withKeeps = plan(facts, catalogue, now);
        const without = plan(
          facts,
          {
            ...catalogue,
            ingredients: catalogue.ingredients.map((i) => ({ ...i, keepsDays: undefined }))
          },
          now
        );
        const { batches, staleUses, goesOff, ...rest } = withKeeps;
        expect(rest).toEqual({
          consumption: without.consumption,
          shoppingLists: without.shoppingLists,
          shortfalls: without.shortfalls,
          stock: without.stock,
          warnings: without.warnings
        });
        expect(without.batches.size).toBe(0);
        expect(without.staleUses).toEqual([]);
        expect(without.goesOff).toEqual([]);
        const keeping = catalogue.ingredients.filter((i) => i.keepsDays !== undefined);
        expect([...batches.keys()].every((id) => keeping.some((i) => i.id === id))).toBe(true);
        for (const s of staleUses) {
          expect(s.offFrom <= s.at.slice(0, 10)).toBe(true);
          expect(s.quantity).toBeGreaterThan(EPSILON);
          expect(s.past).toBe(s.at < now);
        }
        for (const g of goesOff) expect(g.quantity).toBeGreaterThan(EPSILON);
      }),
      RUNS
    );
  });

  it('gives the same plan whoever is cooking, since cooks are only a label', () => {
    fc.assert(
      fc.property(holiday({ recorded: true }), at, ({ facts, catalogue }, now) => {
        const withoutCooks = {
          ...facts,
          meals: facts.meals.map((meal) => ({
            ...meal,
            mealtimes: meal.mealtimes.map((m) => ({ ...m, cookIds: [] }))
          }))
        };
        expect(plan(facts, catalogue, now)).toEqual(plan(withoutCooks, catalogue, now));
      }),
      RUNS
    );
  });

  it('gives the same plan with or without help yourself, since it is only a label', () => {
    fc.assert(
      fc.property(holiday({ recorded: true }), at, ({ facts, catalogue }, now) => {
        const without = {
          ...facts,
          meals: facts.meals.map((meal) => ({
            ...meal,
            mealtimes: meal.mealtimes.map((m) => ({ ...m, helpYourself: false }))
          }))
        };
        expect(plan(facts, catalogue, now)).toEqual(plan(without, catalogue, now));
      }),
      RUNS
    );
  });
});
