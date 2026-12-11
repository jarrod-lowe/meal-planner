import { describe, expect, it } from 'vitest';
import type { Schemas } from '#lib/api/client.js';
import { recipeUsage } from './usage.js';

const recipeId = '0190a0b0-0000-7000-8000-0000000000aa';
const otherRecipe = '0190a0b0-0000-7000-8000-0000000000bb';

let n = 0;
function meal(name: string, recipe: string | null, ats: string[]): Schemas['Meal'] {
  n++;
  return {
    id: `0190a0b0-0000-7000-8000-${String(n).padStart(12, '0')}`,
    name,
    slot: 'dinner',
    recipeId: recipe,
    mealtimes: ats.map((at, i) => ({
      id: `${n}-${i}`,
      at,
      attendeeIds: [],
      cookIds: [],
      helpYourself: false
    })),
    version: 1,
    updatedAt: '2026-11-01T00:00:00Z',
    updatedBy: 'someone'
  };
}

describe('recipeUsage', () => {
  it('lists the meals using the recipe, by first mealtime then name', () => {
    const late = meal('Late', recipeId, ['2026-12-28T18:00', '2026-12-29T18:00']);
    const bravo = meal('Bravo', recipeId, ['2026-12-27T18:00']);
    const alpha = meal('Alpha', recipeId, ['2026-12-27T18:00']);
    const early = meal('Early', recipeId, ['2026-12-26T12:00']);
    expect(recipeUsage([late, bravo, alpha, early], recipeId)).toEqual([early, alpha, bravo, late]);
  });

  it('leaves out meals with another recipe or none', () => {
    const used = meal('Used', recipeId, ['2026-12-26T12:00']);
    const other = meal('Other', otherRecipe, ['2026-12-26T12:00']);
    const none = meal('None', null, ['2026-12-26T12:00']);
    expect(recipeUsage([other, used, none], recipeId)).toEqual([used]);
  });

  it('puts a meal with no mealtimes last', () => {
    const empty = meal('Empty', recipeId, []);
    const used = meal('Used', recipeId, ['2026-12-26T12:00']);
    expect(recipeUsage([empty, used], recipeId)).toEqual([used, empty]);
  });
});
