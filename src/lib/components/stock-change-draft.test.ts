import { describe, expect, it } from 'vitest';
import type { Schemas } from '#lib/api/client.js';
import type { StockEntry } from '#lib/engine/index.js';
import {
  draftFromChange,
  hasErrors,
  newDraft,
  removeFromQuery,
  removeQuery,
  stockChangeErrors,
  stockBefore,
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

describe('stockBefore', () => {
  const removal = '0190a0b0-0000-7000-8000-0000000000e5';
  const earlier = '0190a0b0-0000-7000-8000-0000000000e1';
  const later = '0190a0b0-0000-7000-8000-0000000000e9';
  const manual = (
    stockChangeId: string,
    at: string,
    delta: number,
    balance: number
  ): StockEntry => ({
    at,
    source: { type: 'manual', stockChangeId },
    delta,
    balance
  });
  const mealtime = (at: string, delta: number, balance: number): StockEntry => ({
    at,
    source: { type: 'mealtime', mealtimeId: 'mt', mealId: 'm' },
    delta,
    balance
  });
  const trip = (at: string, delta: number, balance: number): StockEntry => ({
    at,
    source: { type: 'trip', tripId: 't', assumed: true },
    delta,
    balance
  });

  it('is 0 before any event, and with no timeline', () => {
    expect(
      stockBefore([manual(earlier, '2026-12-26T08:00', 5, 5)], '2026-12-26T07:00', removal)
    ).toBe(0);
    expect(stockBefore(undefined, '2026-12-26T07:00', removal)).toBe(0);
  });

  it('leaves out a mealtime at the same time, which comes after manual changes', () => {
    // 5 cans, and a meal consuming 3 at 18:00.
    const entries = [
      manual(earlier, '2026-12-26T08:00', 5, 5),
      mealtime('2026-12-26T18:00', -3, 2)
    ];
    expect(stockBefore(entries, '2026-12-26T18:00', removal)).toBe(5);
    expect(stockBefore(entries, '2026-12-26T18:01', removal)).toBe(2);
  });

  it('leaves out a trip at the same time, which comes after manual changes', () => {
    const entries = [manual(earlier, '2026-12-26T08:00', 5, 5), trip('2026-12-26T18:00', 4, 9)];
    expect(stockBefore(entries, '2026-12-26T18:00', removal)).toBe(5);
  });

  it('orders manual changes at the same time by id, as the engine does', () => {
    const entries = [
      manual(earlier, '2026-12-26T18:00', 5, 5),
      manual(later, '2026-12-26T18:00', 2, 7)
    ];
    expect(stockBefore(entries, '2026-12-26T18:00', removal)).toBe(5);
    expect(stockBefore(entries, '2026-12-26T18:00', later.replace('e9', 'ff'))).toBe(7);
    expect(stockBefore(entries, '2026-12-26T18:00', earlier.replace('e1', 'e0'))).toBe(0);
  });

  it('leaves out the change being edited', () => {
    const entries = [
      manual(earlier, '2026-12-26T08:00', 5, 5),
      manual(removal, '2026-12-26T09:00', -1, 4)
    ];
    expect(stockBefore(entries, '2026-12-26T12:00', removal)).toBe(5);
  });
});

describe('removeQuery', () => {
  it('writes a removal’s ingredient, quantity, time and note as query parameters', () => {
    expect(
      removeQuery({
        ingredientId: beans,
        quantity: 1.5,
        at: '2026-12-16T00:00',
        note: 'Thrown out: may have gone off'
      })
    ).toBe(
      `remove=${beans}&quantity=1.5&at=2026-12-16T00%3A00&note=Thrown+out%3A+may+have+gone+off`
    );
  });

  it('leaves out what it isn’t given', () => {
    expect(removeQuery({ ingredientId: beans })).toBe(`remove=${beans}`);
  });
});

describe('removeFromQuery', () => {
  const parse = (query: string) => removeFromQuery(new URLSearchParams(query));

  it('reads what removeQuery writes', () => {
    const fields = {
      ingredientId: beans,
      quantity: 1 / 3,
      at: '2026-12-16T00:00',
      note: 'Thrown out: may have gone off'
    };

    expect(parse(removeQuery(fields))).toEqual(fields);
  });

  it('is none without an ingredient', () => {
    expect(parse('quantity=2')).toBeNull();
    expect(parse('remove=')).toBeNull();
  });

  it('drops a quantity that isn’t a positive number, and a time that isn’t one', () => {
    for (const quantity of ['', 'abc', '0', '-1', 'Infinity', '1e400']) {
      expect(parse(`remove=${beans}&quantity=${quantity}`)).toEqual({ ingredientId: beans });
    }
    for (const at of ['', '2026-12-16', '2026-12-16T24:00', '2026-02-30T10:00', 'soon']) {
      expect(parse(`remove=${beans}&at=${at}`)).toEqual({ ingredientId: beans });
    }
  });

  it('drops an empty note', () => {
    expect(parse(`remove=${beans}&note=`)).toEqual({ ingredientId: beans });
  });
});
