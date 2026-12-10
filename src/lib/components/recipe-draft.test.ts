import { describe, expect, it } from 'vitest';
import { addTag, recipeErrors, recipeFields, type RecipeDraft } from './recipe-draft.js';

const draft = (overrides: Partial<RecipeDraft> = {}): RecipeDraft => ({
  name: ' Pancakes ',
  servings: 4,
  notes: 'Mix.',
  suitability: { vegetarian: 'suits', 'lactose-intolerant': 'adaptable' },
  tags: [],
  lines: [
    { key: 'a', ingredientId: 'flour', quantity: 200 },
    { key: 'b', ingredientId: 'eggs', quantity: 2 }
  ],
  ...overrides
});

describe('recipeErrors', () => {
  it('accepts a good draft', () => {
    expect(recipeErrors(draft())).toEqual({ lines: {} });
  });

  it('needs a name of up to 100 characters', () => {
    expect(recipeErrors(draft({ name: '  ' })).name).toBe('nameRequired');
    expect(recipeErrors(draft({ name: 'a'.repeat(101) })).name).toBe('nameTooLong');
  });

  it('needs servings above 0', () => {
    expect(recipeErrors(draft({ servings: null })).servings).toBe('servingsRequired');
    expect(recipeErrors(draft({ servings: 0 })).servings).toBe('servingsRequired');
    expect(recipeErrors(draft({ servings: 0.5 })).servings).toBeUndefined();
  });

  it('limits notes to 10,000 characters', () => {
    expect(recipeErrors(draft({ notes: 'n'.repeat(10_000) })).notes).toBeUndefined();
    expect(recipeErrors(draft({ notes: 'n'.repeat(10_001) })).notes).toBe('notesTooLong');
  });

  it('needs an ingredient and a quantity above 0 on each line, ignoring blank lines', () => {
    const errors = recipeErrors(
      draft({
        lines: [
          { key: 'a', ingredientId: null, quantity: 2 },
          { key: 'b', ingredientId: 'eggs', quantity: 0 },
          { key: 'c', ingredientId: 'milk', quantity: null },
          { key: 'd', ingredientId: null, quantity: null }
        ]
      })
    );
    expect(errors.lines).toEqual({
      a: { ingredient: 'ingredientRequired' },
      b: { quantity: 'quantityRequired' },
      c: { quantity: 'quantityRequired' }
    });
  });

  it('allows up to 200 lines', () => {
    const lines = (count: number) =>
      Array.from({ length: count }, (_, i) => ({
        key: `${i}`,
        ingredientId: `i${i}`,
        quantity: 1
      }));
    expect(recipeErrors(draft({ lines: lines(200) })).tooManyLines).toBeUndefined();
    expect(recipeErrors(draft({ lines: lines(201) })).tooManyLines).toBe(true);
  });
});

describe('recipeFields', () => {
  it('trims the name and drops blank lines, keeping the suitability', () => {
    expect(
      recipeFields(
        draft({ lines: [...draft().lines, { key: 'c', ingredientId: null, quantity: null }] }),
        false,
        []
      )
    ).toEqual({
      name: 'Pancakes',
      servings: 4,
      notes: 'Mix.',
      lines: [
        { ingredientId: 'flour', quantity: 200 },
        { ingredientId: 'eggs', quantity: 2 }
      ],
      suitability: { vegetarian: 'suits', 'lactose-intolerant': 'adaptable' },
      tags: [],
      deleted: false
    });
  });

  it('lists the suitability in DIETARY_NEEDS order, so a draft’s edits compare alike', () => {
    const fields = recipeFields(
      draft({ suitability: { 'lactose-intolerant': 'unsuitable', vegetarian: 'adaptable' } }),
      false,
      []
    );
    expect(Object.keys(fields.suitability)).toEqual(['vegetarian', 'lactose-intolerant']);
  });

  it('keeps the recipe hidden if it was', () => {
    expect(recipeFields(draft(), true, []).deleted).toBe(true);
  });

  it('sends the draft’s tags, cleaned against the tags in use', () => {
    expect(recipeFields(draft({ tags: [' bbq ', 'Quick', 'quick'] }), false, ['BBQ']).tags).toEqual(
      ['BBQ', 'Quick']
    );
  });
});

describe('addTag', () => {
  it('trims the text and adds it at the end', () => {
    expect(addTag(['Quick'], '  Spicy ', [])).toEqual({ tags: ['Quick', 'Spicy'] });
  });

  it('adopts an in-use spelling ignoring case', () => {
    expect(addTag([], 'bbq', ['BBQ', 'Quick'])).toEqual({ tags: ['BBQ'] });
  });

  it('leaves the tags alone for blank text', () => {
    expect(addTag(['Quick'], '   ', [])).toEqual({ tags: ['Quick'] });
  });

  it('refuses a tag already there, ignoring case', () => {
    expect(addTag(['BBQ'], 'bbq', [])).toEqual({ error: 'tagAlreadyThere' });
  });

  it('refuses a 31st character', () => {
    expect(addTag([], 'a'.repeat(30), [])).toEqual({ tags: ['a'.repeat(30)] });
    expect(addTag([], ` ${'a'.repeat(31)} `, [])).toEqual({ error: 'tagTooLong' });
  });

  it('refuses an 11th tag', () => {
    const ten = Array.from({ length: 10 }, (_, i) => `t${i}`);
    expect(addTag(ten.slice(0, 9), 'last', [])).toEqual({ tags: [...ten.slice(0, 9), 'last'] });
    expect(addTag(ten, 'more', [])).toEqual({ error: 'tooManyTags' });
  });
});
