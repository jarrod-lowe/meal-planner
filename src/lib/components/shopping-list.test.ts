import { describe, expect, it } from 'vitest';
import type { ShoppingListLine } from '#lib/engine/index.js';
import { t } from '#lib/i18n/en.js';
import { ingredient } from '#lib/test/catalogue.js';
import { listSizeText, shoppingListGroups, tripSectionsText } from './shopping-list.js';

const line = (ingredientId: string, listQuantity: number): ShoppingListLine => ({
  ingredientId,
  listQuantity,
  recordedQuantity: 0
});

const names = (groups: ReturnType<typeof shoppingListGroups>) =>
  groups.map((group) => [
    group.section,
    group.lines.map((row) => `${row.ingredient.name} · ${row.ingredient.unit}`)
  ]);

describe('shoppingListGroups', () => {
  it('groups lines in SHOP_SECTIONS order, leaving out empty sections', () => {
    const milk = ingredient('Milk', 'l', { shopSection: 'dairy' });
    const apples = ingredient('Apples', 'each', { shopSection: 'produce' });
    const beans = ingredient('Beans', 'can', { shopSection: 'pantry' });
    const peas = ingredient('Peas', 'g', { shopSection: 'frozen' });

    const groups = shoppingListGroups(
      [line(beans.id, 4), line(milk.id, 2), line(peas.id, 500), line(apples.id, 6)],
      [milk, apples, beans, peas]
    );

    expect(names(groups)).toEqual([
      ['produce', ['Apples · each']],
      ['dairy', ['Milk · l']],
      ['frozen', ['Peas · g']],
      ['pantry', ['Beans · can']]
    ]);
  });

  it('sorts by name, then unit, then ID, so same-named ingredients sit side by side', () => {
    const cerealKg = ingredient('Cereal', 'kg');
    const cerealBox = ingredient('Cereal', 'box');
    const beans = ingredient('Beans', 'can');
    const rice = ingredient('rice', 'kg');
    const twinA = ingredient('Pasta', 'g', { id: '0190a0b0-0000-7000-8000-0000000009a2' });
    const twinB = ingredient('Pasta', 'g', { id: '0190a0b0-0000-7000-8000-0000000009a1' });

    const groups = shoppingListGroups(
      [cerealKg, rice, twinA, beans, cerealBox, twinB].map((item) => line(item.id, 1)),
      [cerealKg, cerealBox, beans, rice, twinA, twinB]
    );

    expect(names(groups)).toEqual([
      [
        'pantry',
        ['Beans · can', 'Cereal · box', 'Cereal · kg', 'Pasta · g', 'Pasta · g', 'rice · kg']
      ]
    ]);
    expect(groups[0]?.lines.slice(3, 5).map((row) => row.ingredient.id)).toEqual([
      twinB.id,
      twinA.id
    ]);
  });

  it('gives each line its quantity in the display format, with its unit', () => {
    const flour = ingredient('Flour', 'kg');
    const eggs = ingredient('Eggs', 'each', { shopSection: 'dairy' });

    const groups = shoppingListGroups([line(flour.id, 1 / 3), line(eggs.id, 12)], [flour, eggs]);

    expect(groups.flatMap((group) => group.lines.map((row) => row.quantity))).toEqual([
      '12 each',
      '0.33 kg'
    ]);
  });

  it('leaves out lines whose ingredient the catalogue no longer has', () => {
    const beans = ingredient('Beans', 'can');

    expect(names(shoppingListGroups([line('gone', 2), line(beans.id, 1)], [beans]))).toEqual([
      ['pantry', ['Beans · can']]
    ]);
  });

  it('is empty with no lines', () => {
    expect(shoppingListGroups([], [])).toEqual([]);
  });
});

describe('tripSectionsText', () => {
  it('says "All sections" when the trip covers every section', () => {
    expect(
      tripSectionsText([
        'other',
        'produce',
        'bakery',
        'meat-fish',
        'dairy',
        'frozen',
        'pantry',
        'drinks',
        'household'
      ])
    ).toBe(t('trip.allSections'));
  });

  it('names the sections in SHOP_SECTIONS order', () => {
    expect(tripSectionsText(['dairy', 'bakery'])).toBe('Bakery, Dairy');
  });
});

describe('listSizeText', () => {
  it('counts the lines', () => {
    expect(listSizeText(4)).toBe('4 items');
  });

  it('says "1 item" for one line', () => {
    expect(listSizeText(1)).toBe('1 item');
  });

  it('says "Nothing to buy" with no lines', () => {
    expect(listSizeText(0)).toBe('Nothing to buy');
  });
});
