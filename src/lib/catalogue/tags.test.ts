import { describe, expect, it } from 'vitest';
import type { components } from '#lib/api/types.js';
import { MAX_RECIPE_TAGS, MAX_TAG_LENGTH, cleanTags, tagsInUse } from './tags.js';

type Recipe = components['schemas']['Recipe'];

let nextId = 0;

function recipe(tags: string[], extra: Partial<Recipe> = {}): Recipe {
  nextId += 1;
  return {
    id: `00000000-0000-4000-9000-${String(nextId).padStart(12, '0')}`,
    name: `Recipe ${nextId}`,
    servings: 4,
    lines: [],
    notes: '',
    suitability: {},
    tags,
    deleted: false,
    version: 1,
    updatedAt: '2026-11-28T00:00:00Z',
    updatedBy: 'user',
    ...extra
  };
}

describe('tag limits', () => {
  it('match the API rules', () => {
    expect(MAX_RECIPE_TAGS).toBe(10);
    expect(MAX_TAG_LENGTH).toBe(30);
  });
});

describe('tagsInUse', () => {
  it('is empty when no recipe has tags', () => {
    expect(tagsInUse([recipe([]), recipe([])])).toEqual([]);
  });

  it('sorts the tags ignoring case, with numbers in order', () => {
    const recipes = [recipe(['soup', 'BBQ']), recipe(['Quick', 'Serves 10', 'Serves 2'])];
    expect(tagsInUse(recipes)).toEqual(['BBQ', 'Quick', 'Serves 2', 'Serves 10', 'soup']);
  });

  it('drops repeats ignoring case, keeping the first spelling met', () => {
    const recipes = [recipe(['BBQ', 'quick']), recipe(['bbq', 'Quick', 'quick'])];
    expect(tagsInUse(recipes)).toEqual(['BBQ', 'quick']);
  });

  it('leaves out hidden recipes by default', () => {
    const recipes = [recipe(['BBQ']), recipe(['Retired'], { deleted: true })];
    expect(tagsInUse(recipes)).toEqual(['BBQ']);
    expect(tagsInUse(recipes, { includeHidden: false })).toEqual(['BBQ']);
  });

  it('includes hidden recipes when asked', () => {
    const recipes = [recipe(['BBQ']), recipe(['Retired'], { deleted: true })];
    expect(tagsInUse(recipes, { includeHidden: true })).toEqual(['BBQ', 'Retired']);
  });

  it('trims tags and skips blank ones', () => {
    expect(tagsInUse([recipe([' BBQ ', '  ', 'bbq'])])).toEqual(['BBQ']);
  });
});

describe('cleanTags', () => {
  it('trims each tag', () => {
    expect(cleanTags(['  BBQ ', 'quick\t'], [])).toEqual(['BBQ', 'quick']);
  });

  it('drops blank tags', () => {
    expect(cleanTags(['', '   ', 'BBQ'], [])).toEqual(['BBQ']);
  });

  it('drops repeats ignoring case, keeping the first in its order', () => {
    expect(cleanTags(['Quick', 'BBQ', 'quick', ' bbq '], [])).toEqual(['Quick', 'BBQ']);
  });

  it('adopts the spelling of a tag already in use', () => {
    expect(cleanTags(['bbq', 'Soup'], ['BBQ', 'quick'])).toEqual(['BBQ', 'Soup']);
  });

  it('adopts an in-use spelling even when given with spaces', () => {
    expect(cleanTags([' bbq '], ['BBQ'])).toEqual(['BBQ']);
  });

  it('keeps new tags as typed', () => {
    expect(cleanTags(['Picnic'], ['BBQ'])).toEqual(['Picnic']);
  });

  it('does not truncate or enforce the limits', () => {
    const long = 'x'.repeat(MAX_TAG_LENGTH + 5);
    const many = Array.from({ length: MAX_RECIPE_TAGS + 2 }, (_, i) => `tag ${i}`);
    expect(cleanTags([long], [])).toEqual([long]);
    expect(cleanTags(many, [])).toHaveLength(MAX_RECIPE_TAGS + 2);
  });

  it('does not change its arguments', () => {
    const tags = [' bbq '];
    const inUse = ['BBQ'];
    cleanTags(tags, inUse);
    expect(tags).toEqual([' bbq ']);
    expect(inUse).toEqual(['BBQ']);
  });
});
