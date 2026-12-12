// The batch walk (DESIGN §3): batches of an ingredient with a keep time, the
// stale uses that take from them, and what goes off unused.
import { describe, expect, it } from 'vitest';
import { plan, type Batch } from './index.js';
import { factsBuilder } from './test/facts-builder.js';

const NOW = '2027-01-01T00:00';

/** A builder with one attendee, Milk (dairy, keeps 2 days unless told; `null` for no keep time), and a helper for a meal needing it. */
function setup(keepsDays: number | null = 2) {
  const b = factsBuilder();
  const [ann] = b.attendees('Ann');
  const milk = b.ingredient('Milk', 'l', 'dairy', keepsDays === null ? {} : { keepsDays });
  const need = (ingredientId: string, quantity: number, at: string) => {
    const recipe = b.recipe(`Needs ${quantity}`, 1, [[ingredientId, quantity]]);
    const meal = b.meal({ slot: 'dinner', at, recipe, eaters: [ann] });
    return { mealId: meal.id, mealtimeId: meal.mealtimes[0]!.id };
  };
  const run = (now = NOW) => {
    const { facts, catalogue } = b.build();
    return plan(facts, catalogue, now);
  };
  return { b, milk, need, run };
}

/** What is left of a batch after its takes. */
const left = (batch: Batch) => batch.quantity - batch.takes.reduce((sum, t) => sum + t.quantity, 0);

describe('plan: batches', () => {
  it('starts a batch at each add, good through its date plus the keep time', () => {
    const { b, milk, run } = setup();
    const add = b.add(milk, 2, '2027-01-01T09:00');

    expect(run().batches.get(milk)).toEqual([
      {
        source: { type: 'manual', stockChangeId: add.id },
        at: '2027-01-01T09:00',
        goodThrough: '2027-01-03',
        offFrom: '2027-01-04',
        quantity: 2,
        assumed: false,
        takes: []
      }
    ]);
  });

  it('takes from the oldest batch first, across two batches', () => {
    const { b, milk, need, run } = setup();
    b.add(milk, 2, '2027-01-01T09:00');
    b.add(milk, 3, '2027-01-02T09:00');
    const dinner = need(milk, 4, '2027-01-02T18:30');
    const batches = run().batches.get(milk)!;

    const source = { type: 'mealtime', ...dinner };
    expect(batches.map((x) => x.takes)).toEqual([
      [{ at: '2027-01-02T18:30', source, quantity: 2 }],
      [{ at: '2027-01-02T18:30', source, quantity: 2 }]
    ]);
    expect(batches.map(left)).toEqual([0, 1]);
  });

  it('takes oldest first by time, whatever order the adds were made in', () => {
    const { b, milk, need, run } = setup();
    b.add(milk, 3, '2027-01-02T09:00');
    b.add(milk, 2, '2027-01-01T09:00');
    need(milk, 1, '2027-01-02T18:30');
    const batches = run().batches.get(milk)!;

    expect(batches.map((x) => [x.at, left(x)])).toEqual([
      ['2027-01-01T09:00', 1],
      ['2027-01-02T09:00', 3]
    ]);
  });

  it('lets a removal take the oldest batch, with no stale use', () => {
    const { b, milk, run } = setup(0);
    const add = b.add(milk, 2, '2027-01-01T09:00');
    b.add(milk, 2, '2027-01-03T09:00');
    const removal = b.remove(milk, 3, '2027-01-03T10:00');
    const result = run();

    const source = { type: 'manual', stockChangeId: removal.id };
    expect(result.batches.get(milk)!.map((x) => x.takes)).toEqual([
      [{ at: '2027-01-03T10:00', source, quantity: 2 }],
      [{ at: '2027-01-03T10:00', source, quantity: 1 }]
    ]);
    expect(result.batches.get(milk)![0]!.source).toEqual({
      type: 'manual',
      stockChangeId: add.id
    });
    expect(result.staleUses).toEqual([]);
  });

  it('lets a removal take only what there is', () => {
    const { b, milk, run } = setup();
    b.add(milk, 2, '2027-01-01T09:00');
    b.remove(milk, 5, '2027-01-01T10:00');
    const batch = run().batches.get(milk)![0]!;

    expect(batch.takes.map((t) => t.quantity)).toEqual([2]);
  });

  it('lets a short mealtime take only what there is', () => {
    const { b, milk, need, run } = setup();
    b.add(milk, 1, '2027-01-01T09:00');
    need(milk, 3, '2027-01-01T18:30');
    const result = run();

    expect(result.shortfalls).toHaveLength(1);
    expect(result.batches.get(milk)![0]!.takes.map((t) => t.quantity)).toEqual([1]);
  });

  it('starts an assumed batch at a planned trip, which moves with the trip', () => {
    const { b, milk, need, run } = setup();
    const trip = b.trip('Shop', '2027-01-02T10:00', ['dairy']);
    need(milk, 2, '2027-01-02T18:30');
    const before = run().batches.get(milk);
    trip.at = '2027-01-01T10:00';
    const after = run().batches.get(milk);

    expect(before).toMatchObject([
      {
        source: { type: 'trip', tripId: trip.id, assumed: true },
        at: '2027-01-02T10:00',
        goodThrough: '2027-01-04',
        quantity: 2,
        assumed: true
      }
    ]);
    expect(after).toMatchObject([
      { at: '2027-01-01T10:00', goodThrough: '2027-01-03', quantity: 2, assumed: true }
    ]);
  });

  it("doesn't assume a planned trip's batch when its purchases cover the list", () => {
    const { b, milk, need, run } = setup();
    const trip = b.trip('Shop', '2027-01-02T10:00', ['dairy']);
    need(milk, 2, '2027-01-02T18:30');
    b.purchase(trip.id, milk, 3);

    expect(run().batches.get(milk)).toMatchObject([{ quantity: 3, assumed: false }]);
  });

  it("starts a done trip's batch with only what was recorded", () => {
    const { b, milk, need, run } = setup();
    const trip = b.trip('Shop', '2027-01-02T10:00', ['dairy'], { status: 'done' });
    need(milk, 4, '2027-01-02T18:30');
    b.purchase(trip.id, milk, 1);

    expect(run().batches.get(milk)).toMatchObject([
      { source: { type: 'trip', tripId: trip.id, assumed: false }, quantity: 1, assumed: false }
    ]);
  });

  it("starts a batch at an extra purchase on a trip that doesn't cover the section", () => {
    const { b, milk, run } = setup();
    const trip = b.trip('Bakery', '2027-01-02T10:00', ['bakery']);
    b.purchase(trip.id, milk, 1);

    expect(run().batches.get(milk)).toMatchObject([{ at: '2027-01-02T10:00', quantity: 1 }]);
  });

  it('gives an ingredient with no keep time no batches, stale uses or goes-off', () => {
    const { b, milk, need, run } = setup(null);
    b.add(milk, 5, '2027-01-01T09:00');
    need(milk, 1, '2027-01-06T18:30');
    const result = run();

    expect(result.batches.has(milk)).toBe(false);
    expect(result.staleUses).toEqual([]);
    expect(result.goesOff).toEqual([]);
  });
});

describe('plan: stale uses', () => {
  it('gives a mealtime on the off-from date a stale use of only the stale part', () => {
    const { b, milk, need, run } = setup();
    b.add(milk, 1, '2027-01-01T09:00');
    b.add(milk, 5, '2027-01-03T09:00');
    const dinner = need(milk, 3, '2027-01-04T18:30');

    expect(run().staleUses).toEqual([
      {
        ...dinner,
        ingredientId: milk,
        at: '2027-01-04T18:30',
        quantity: 1,
        offFrom: '2027-01-04',
        batchAt: '2027-01-01T09:00',
        past: false
      }
    ]);
  });

  it('gives no stale use on the good-through date, at any time of day', () => {
    const { b, milk, need, run } = setup();
    b.add(milk, 1, '2027-01-01T23:00');
    need(milk, 1, '2027-01-03T23:59');

    expect(run().staleUses).toEqual([]);
  });

  it('gives one stale use per stale batch a mealtime takes from', () => {
    const { b, milk, need, run } = setup();
    b.add(milk, 1, '2027-01-01T09:00');
    b.add(milk, 1, '2027-01-02T09:00');
    need(milk, 2, '2027-01-06T18:30');

    expect(run().staleUses.map((s) => [s.batchAt, s.offFrom, s.quantity])).toEqual([
      ['2027-01-01T09:00', '2027-01-04', 1],
      ['2027-01-02T09:00', '2027-01-05', 1]
    ]);
  });

  it('marks stale uses before now as past, and sorts them like shortfalls', () => {
    const { b, milk, need, run } = setup();
    const cream = b.ingredient('Cream', 'ml', 'dairy', { keepsDays: 1 });
    b.add(milk, 2, '2027-01-01T09:00');
    b.add(cream, 2, '2027-01-01T09:00');
    need(milk, 1, '2027-01-06T18:30');
    need(cream, 1, '2027-01-06T18:30');
    need(milk, 1, '2027-01-05T18:30');

    expect(
      run('2027-01-06T00:00').staleUses.map((s) => [s.at, s.ingredientId === cream, s.past])
    ).toEqual([
      ['2027-01-05T18:30', false, true],
      ['2027-01-06T18:30', true, false],
      ['2027-01-06T18:30', false, false]
    ]);
  });

  it('keeps stock good only on the day it was added when it keeps 0 days', () => {
    const { b, milk, need, run } = setup(0);
    b.add(milk, 2, '2027-01-01T09:00');
    need(milk, 1, '2027-01-01T18:30');
    need(milk, 1, '2027-01-02T08:00');
    const result = run();

    expect(result.batches.get(milk)).toMatchObject([
      { goodThrough: '2027-01-01', offFrom: '2027-01-02' }
    ]);
    expect(result.staleUses.map((s) => [s.at, s.quantity])).toEqual([['2027-01-02T08:00', 1]]);
  });
});

describe('plan: goes off unused', () => {
  it('gives a batch with stock left at the end of its good-through date', () => {
    const { b, milk, need, run } = setup();
    const add = b.add(milk, 3, '2027-01-01T09:00');
    need(milk, 1, '2027-01-03T18:30');

    expect(run().goesOff).toEqual([
      {
        ingredientId: milk,
        quantity: 2,
        goodThrough: '2027-01-03',
        batchAt: '2027-01-01T09:00',
        source: { type: 'manual', stockChangeId: add.id },
        assumed: false
      }
    ]);
  });

  it('gives nothing when the batch is used up by its good-through date', () => {
    const { b, milk, need, run } = setup();
    b.add(milk, 2, '2027-01-01T09:00');
    need(milk, 2, '2027-01-03T18:30');

    expect(run().goesOff).toEqual([]);
  });

  it('gives nothing when the good-through date is after the holiday', () => {
    const { b, milk, run } = setup();
    b.add(milk, 2, '2027-01-06T09:00');

    expect(run().goesOff).toEqual([]);
  });

  it('gives a batch good through the holiday’s last day', () => {
    const { b, milk, run } = setup();
    b.add(milk, 2, '2027-01-05T09:00');

    expect(run().goesOff).toMatchObject([{ goodThrough: '2027-01-07', quantity: 2 }]);
  });

  it('gives nothing when the good-through date is before the holiday', () => {
    const { b, milk, run } = setup();
    b.add(milk, 2, '2026-12-28T09:00');

    expect(run().goesOff).toEqual([]);
  });

  it('marks an assumed trip batch that goes off unused', () => {
    const { b, milk, run } = setup();
    const trip = b.trip('Shop', '2027-01-01T10:00', ['dairy']);
    b.remove(milk, 1, '2027-01-04T09:00');

    expect(run().goesOff).toMatchObject([
      { source: { type: 'trip', tripId: trip.id }, assumed: true, quantity: 1 }
    ]);
  });

  it('gives nothing when what was left is all eaten stale, only the stale uses', () => {
    const { b, milk, need, run } = setup();
    b.add(milk, 3, '2027-01-01T09:00');
    need(milk, 1, '2027-01-03T18:30');
    need(milk, 1, '2027-01-04T18:30');
    need(milk, 1, '2027-01-05T18:30');
    const result = run();

    expect(result.goesOff).toEqual([]);
    expect(result.staleUses.map((s) => [s.at, s.quantity])).toEqual([
      ['2027-01-04T18:30', 1],
      ['2027-01-05T18:30', 1]
    ]);
  });

  it('gives only the rest when part of what was left is eaten stale', () => {
    const { b, milk, need, run } = setup();
    b.add(milk, 3, '2027-01-01T09:00');
    need(milk, 1, '2027-01-03T18:30');
    need(milk, 0.5, '2027-01-04T18:30');
    const result = run();

    expect(result.goesOff).toMatchObject([{ goodThrough: '2027-01-03', quantity: 1.5 }]);
    expect(result.staleUses.map((s) => s.quantity)).toEqual([0.5]);
  });

  it('still counts what was thrown out after going off', () => {
    const { b, milk, need, run } = setup();
    b.add(milk, 3, '2027-01-01T09:00');
    need(milk, 1, '2027-01-03T18:30');
    b.remove(milk, 2, '2027-01-04T09:00');

    expect(run().goesOff).toMatchObject([{ goodThrough: '2027-01-03', quantity: 2 }]);
  });

  it('keeps ingredient order, then oldest batch first, after stale uses', () => {
    const { b, milk, need, run } = setup();
    const cream = b.ingredient('Cream', 'ml', 'dairy', { keepsDays: 1 });
    b.add(milk, 2, '2027-01-01T09:00');
    b.add(milk, 2, '2027-01-02T09:00');
    b.add(cream, 2, '2027-01-01T09:00');
    need(milk, 1, '2027-01-06T18:30');

    expect(run().goesOff.map((g) => [g.ingredientId === cream, g.batchAt, g.quantity])).toEqual([
      [true, '2027-01-01T09:00', 2],
      [false, '2027-01-01T09:00', 1],
      [false, '2027-01-02T09:00', 2]
    ]);
  });
});
