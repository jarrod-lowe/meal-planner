import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { en } from '#lib/i18n/en.js';
import { DIETARY_NEEDS, SUITABILITIES, withNeed } from './diet.js';

// A string enum as written in openapi.yaml, in order.
function openapiEnum(name: string): string[] {
  const spec = readFileSync('terraform/module/meal-planner/openapi.yaml', 'utf8');
  const block = new RegExp(
    `^ {4}${name}:\\n(?:^ {6}.*\\n)*?^ {6}enum:\\n((?:^ {8}- .*\\n)+)`,
    'm'
  ).exec(spec);
  if (!block?.[1]) throw new Error(`${name} enum not found in openapi.yaml`);
  return block[1]
    .trim()
    .split('\n')
    .map((line) => line.replace(/^\s*- /, '').trim());
}

describe('DIETARY_NEEDS', () => {
  it('matches the openapi DietaryNeed enum', () => {
    expect([...DIETARY_NEEDS]).toEqual(openapiEnum('DietaryNeed'));
  });

  it('has a display name for each need', () => {
    expect(Object.keys(en.dietaryNeeds)).toEqual([...DIETARY_NEEDS]);
  });
});

describe('SUITABILITIES', () => {
  it('matches the openapi Suitability enum', () => {
    expect([...SUITABILITIES]).toEqual(openapiEnum('Suitability'));
  });
});

describe('withNeed', () => {
  it('adds a need, in DIETARY_NEEDS order', () => {
    expect(withNeed(['lactose-intolerant'], 'vegetarian', true)).toEqual([
      'vegetarian',
      'lactose-intolerant'
    ]);
  });

  it('doesn’t repeat a need already there', () => {
    expect(withNeed(['vegetarian'], 'vegetarian', true)).toEqual(['vegetarian']);
  });

  it('removes a need', () => {
    expect(withNeed(['vegetarian', 'lactose-intolerant'], 'vegetarian', false)).toEqual([
      'lactose-intolerant'
    ]);
  });

  it('treats missing needs as none', () => {
    expect(withNeed(undefined, 'vegetarian', true)).toEqual(['vegetarian']);
  });
});
