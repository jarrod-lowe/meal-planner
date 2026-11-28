import { describe, expect, it } from 'vitest';
import { plan, stockAt } from './index.js';
import { factsBuilder } from './test/facts-builder.js';

function setup() {
  const b = factsBuilder();
  const [ann] = b.attendees('Ann');
  const beans = b.ingredient('Beans', 'can');
  const recipe = b.recipe('Beans on toast', 1, [[beans, 2]]);
  b.add(beans, 5, '2027-01-01T09:00');
  b.meal({ slot: 'dinner', at: '2027-01-01T18:30', recipe, eaters: [ann] });
  b.add(beans, 1, '2027-01-02T09:00');
  const { facts, catalogue } = b.build();
  return { b, beans, result: plan(facts, catalogue, '2027-01-01T00:00') };
}

describe('stockAt', () => {
  it('is 0 before any entry', () => {
    const { beans, result } = setup();
    expect(stockAt(result, beans, '2027-01-01T08:59')).toBe(0);
  });

  it('is 0 for an ingredient with no timeline', () => {
    const { b, result } = setup();
    expect(stockAt(result, b.id(), '2027-01-03T00:00')).toBe(0);
  });

  it('includes an entry at exactly `at`', () => {
    const { beans, result } = setup();
    expect(stockAt(result, beans, '2027-01-01T09:00')).toBe(5);
    expect(stockAt(result, beans, '2027-01-01T18:30')).toBe(3);
  });

  it('is the balance after the last entry before `at`, between entries', () => {
    const { beans, result } = setup();
    expect(stockAt(result, beans, '2027-01-01T12:00')).toBe(5);
    expect(stockAt(result, beans, '2027-01-02T08:59')).toBe(3);
  });

  it('is the final balance after the last entry', () => {
    const { beans, result } = setup();
    expect(stockAt(result, beans, '2027-01-09T00:00')).toBe(4);
  });

  it('counts every entry at the same time', () => {
    const b = factsBuilder();
    const beans = b.ingredient('Beans', 'can');
    b.add(beans, 2, '2027-01-01T09:00');
    b.remove(beans, 1, '2027-01-01T09:00');
    const { facts, catalogue } = b.build();
    expect(stockAt(plan(facts, catalogue, '2027-01-01T00:00'), beans, '2027-01-01T09:00')).toBe(1);
  });
});
