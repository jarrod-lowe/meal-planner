import { describe, expect, it } from 'vitest';
import type { Schemas } from '#lib/api/client.js';
import {
  draftFromChange,
  hasErrors,
  newDraft,
  stockChangeErrors,
  stockChangeFields,
  type StockChangeDraft
} from './stock-change-draft.js';

const beans = '0190a0b0-0000-7000-8000-0000000000f1';

const valid = (overrides: Partial<StockChangeDraft> = {}): StockChangeDraft => ({
  ...newDraft('add', '2026-12-26T09:41', beans),
  quantity: 2,
  ...overrides
});

describe('newDraft', () => {
  it('starts at the given now, with no quantity or note', () => {
    expect(newDraft('remove', '2026-12-26T09:41')).toEqual({
      kind: 'remove',
      ingredientId: null,
      quantity: null,
      date: '2026-12-26',
      time: '09:41',
      note: ''
    });
  });

  it('can start with an ingredient', () => {
    expect(newDraft('add', '2026-12-26T09:41', beans).ingredientId).toBe(beans);
  });
});

describe('draftFromChange', () => {
  it('seeds every field from the stored change', () => {
    const change: Schemas['StockChange'] = {
      id: '0190a0b0-0000-7000-8000-0000000000e1',
      kind: 'remove',
      ingredientId: beans,
      quantity: 3,
      at: '2026-12-27T18:05',
      note: 'Spilt',
      version: 2,
      updatedAt: '',
      updatedBy: ''
    };

    expect(draftFromChange(change)).toEqual({
      kind: 'remove',
      ingredientId: beans,
      quantity: 3,
      date: '2026-12-27',
      time: '18:05',
      note: 'Spilt'
    });
    expect(draftFromChange({ ...change, note: undefined }).note).toBe('');
  });
});

describe('stockChangeErrors', () => {
  it('passes a complete draft', () => {
    expect(hasErrors(stockChangeErrors(valid()))).toBe(false);
  });

  it('needs an ingredient', () => {
    expect(stockChangeErrors(valid({ ingredientId: null }))).toEqual({
      ingredient: 'ingredientRequired'
    });
  });

  it.each([
    ['empty', null, 'quantityRequired'],
    ['not a number', Number.NaN, 'quantityRequired'],
    ['0', 0, 'quantityPositive'],
    ['negative', -1, 'quantityPositive'],
    ['infinite', Number.POSITIVE_INFINITY, 'quantityRequired']
  ] as const)('rejects a quantity that is %s', (_, quantity, error) => {
    expect(stockChangeErrors(valid({ quantity }))).toEqual({ quantity: error });
  });

  it('needs a real date and time', () => {
    expect(stockChangeErrors(valid({ date: '', time: '' }))).toEqual({
      date: 'dateRequired',
      time: 'timeRequired'
    });
    expect(stockChangeErrors(valid({ date: '2027-02-30', time: '24:00' }))).toEqual({
      date: 'dateRequired',
      time: 'timeRequired'
    });
  });

  it('limits the note to 10,000 characters', () => {
    expect(stockChangeErrors(valid({ note: 'x'.repeat(10_000) }))).toEqual({});
    expect(stockChangeErrors(valid({ note: 'x'.repeat(10_001) }))).toEqual({
      note: 'noteTooLong'
    });
  });
});

describe('stockChangeFields', () => {
  it('is the PUT body without its version', () => {
    expect(stockChangeFields(valid({ note: '  Brought from home ' }))).toEqual({
      kind: 'add',
      ingredientId: beans,
      quantity: 2,
      at: '2026-12-26T09:41',
      note: 'Brought from home'
    });
  });

  it('sends an empty note as "", so an edit clears it', () => {
    expect(stockChangeFields(valid({ note: '   ' }))).toEqual({
      kind: 'add',
      ingredientId: beans,
      quantity: 2,
      at: '2026-12-26T09:41',
      note: ''
    });
  });
});
