import { describe, expect, it } from 'vitest';
import type { components } from '#lib/api/types.js';
import type { Ingredient, Recipe } from './types.js';
import { engineCatalogue, engineFacts } from './inputs.js';
import { factsBuilder } from './test/facts-builder.js';

type ApiFacts = components['schemas']['HolidayFacts'];

const member: components['schemas']['Member'] = {
  userSub: '0190a0b0-0000-7000-8000-0000000000b1',
  version: 1,
  updatedAt: '2026-11-28T00:00:00Z',
  updatedBy: 'sub-me'
};

function sample() {
  const b = factsBuilder();
  const [ann] = b.attendees('Ann');
  const mince = b.ingredient('Mince', 'g', 'meat-fish');
  const recipe = b.recipe('Bolognese', 4, [[mince, 500]]);
  b.meal({ slot: 'dinner', at: '2027-01-01T18:30', recipe, eaters: [ann] });
  b.add(mince, 500, '2027-01-01T09:00', { note: 'Brought from home' });
  const trip = b.trip('Big shop', '2027-01-01T10:00', ['bakery', 'dairy']);
  b.purchase(trip.id, mince, 250);
  return b.build();
}

describe('engineFacts', () => {
  it('keeps the holiday, attendees and meals, and drops the members', () => {
    const { facts } = sample();
    const input: ApiFacts = { ...facts, members: [member] };

    expect(engineFacts(input)).toEqual(facts);
    expect(engineFacts(input)).not.toHaveProperty('members');
  });

  it('passes stock changes and trips through', () => {
    const { facts } = sample();
    const input: ApiFacts = { ...facts, members: [] };

    const result = engineFacts(input);
    expect(result.trips).toBe(facts.trips);
    expect(result.stockChanges).toBe(facts.stockChanges);
    expect(result.trips).toHaveLength(1);
    expect(result.stockChanges).toHaveLength(2);
  });
});

describe('engineCatalogue', () => {
  it('copies the recipes and ingredients from a read-only shape', () => {
    const { catalogue } = sample();
    const source: {
      readonly recipes: readonly Recipe[];
      readonly ingredients: readonly Ingredient[];
    } = Object.freeze({
      recipes: Object.freeze([...catalogue.recipes]),
      ingredients: Object.freeze([...catalogue.ingredients])
    });

    const result = engineCatalogue(source);
    expect(result).toEqual(catalogue);
    expect(result.recipes).not.toBe(source.recipes);
    expect(result.ingredients).not.toBe(source.ingredients);
  });
});
