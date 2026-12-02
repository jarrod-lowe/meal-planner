import { describe, expect, it } from 'vitest';
import common from '#data/common-ingredients.json';
import { SHOP_SECTIONS } from '#lib/model/sections.js';
import { COMMON_UNITS } from './search.js';

const sections: readonly string[] = SHOP_SECTIONS;

/** The create form's units, plus the pack sizes the list also uses. */
const units: readonly string[] = [
  ...COMMON_UNITS,
  'bag',
  'box',
  'jar',
  'loaf',
  'punnet',
  'roll',
  'tube'
];

function find(name: string) {
  return common.filter((e) => e.name === name);
}

describe('data/common-ingredients.json', () => {
  it('has about 220 entries', () => {
    expect(common.length).toBeGreaterThanOrEqual(180);
    expect(common.length).toBeLessThanOrEqual(260);
  });

  it.each(common.map((entry, i) => [i, entry] as const))('entry %i is valid', (_, entry) => {
    expect(Object.keys(entry).sort()).toEqual(['name', 'shopSection', 'unit']);
    expect(entry.name.trim()).toBe(entry.name);
    expect(entry.name.length).toBeGreaterThanOrEqual(1);
    expect(entry.name.length).toBeLessThanOrEqual(100);
    expect(units).toContain(entry.unit);
    expect(sections).toContain(entry.shopSection);
  });

  it('has no duplicate name + unit pairs', () => {
    const keys = common.map((e) => `${e.name.toLowerCase()}\u0000${e.unit.toLowerCase()}`);
    expect(new Set(keys).size).toBe(keys.length);
  });

  it('is sorted by shop section, then name, then unit', () => {
    const sorted = [...common].sort(
      (a, b) =>
        sections.indexOf(a.shopSection) - sections.indexOf(b.shopSection) ||
        a.name.localeCompare(b.name) ||
        a.unit.localeCompare(b.unit)
    );
    expect(common).toEqual(sorted);
  });

  it.each([
    ['Chickpeas', 'pantry'],
    ['Red lentils', 'pantry'],
    ['Black beans', 'pantry'],
    ['Quinoa', 'pantry'],
    ['Cashews', 'pantry'],
    ['Oat milk', 'dairy'],
    ['Eggs', 'dairy'],
    ['Tofu', 'chilled'],
    ['Tempeh', 'chilled'],
    ['Halloumi', 'chilled'],
    ['Paneer', 'chilled'],
    ['Fresh pasta', 'chilled'],
    ['Plant-based mince', 'chilled'],
    ['Aubergine', 'produce'],
    ['Silverbeet', 'produce']
  ])('has the vegetarian staple %s, in %s', (name, section) => {
    const entries = find(name);
    expect(entries.length).toBeGreaterThanOrEqual(1);
    for (const entry of entries) expect(entry.shopSection).toBe(section);
  });
});
