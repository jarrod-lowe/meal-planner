import { describe, expect, it } from 'vitest';
import { ingredientErrors, ingredientFields } from './ingredient-fields.js';

describe('ingredientErrors', () => {
  it('accepts a trimmed name of 1–100 and unit of 1–20 characters', () => {
    expect(ingredientErrors({ name: ' Sugar ', unit: ' g ' })).toEqual({});
    expect(ingredientErrors({ name: 'a'.repeat(100), unit: 'u'.repeat(20) })).toEqual({});
  });

  it('needs a name and a unit', () => {
    expect(ingredientErrors({ name: '  ', unit: '' })).toEqual({
      name: 'nameRequired',
      unit: 'unitRequired'
    });
  });

  it('limits their lengths', () => {
    expect(ingredientErrors({ name: 'a'.repeat(101), unit: 'u'.repeat(21) })).toEqual({
      name: 'nameTooLong',
      unit: 'unitTooLong'
    });
  });
});

describe('ingredientErrors for the keep time', () => {
  const valid = { name: 'Milk', unit: 'l' };

  it.each([null, undefined, 0, 3, 365])('accepts %s days', (keepsDays) => {
    expect(ingredientErrors({ ...valid, keepsDays })).toEqual({});
  });

  it('needs a whole number of days', () => {
    expect(ingredientErrors({ ...valid, keepsDays: 1.5 })).toEqual({
      keepsDays: 'keepsDaysWhole'
    });
  });

  it.each([-1, 366])('refuses %s days', (keepsDays) => {
    expect(ingredientErrors({ ...valid, keepsDays })).toEqual({ keepsDays: 'keepsDaysRange' });
  });
});

describe('ingredientFields', () => {
  it('trims the name and unit, and leaves out a blank keep time', () => {
    const fields = ingredientFields({
      name: ' Tinned tomatoes ',
      unit: ' each ',
      shopSection: 'pantry',
      keepsDays: null
    });
    expect(fields).toEqual({ name: 'Tinned tomatoes', unit: 'each', shopSection: 'pantry' });
    expect(fields).not.toHaveProperty('keepsDays');
  });

  it.each([0, 3])('keeps a keep time of %i days', (keepsDays) => {
    expect(
      ingredientFields({ name: 'Milk', unit: 'l', shopSection: 'chilled', keepsDays })
    ).toEqual({ name: 'Milk', unit: 'l', shopSection: 'chilled', keepsDays });
  });
});

describe('ingredientErrors for a keep time the field couldn’t read', () => {
  it('asks for a whole number, though the field reads as blank', () => {
    expect(
      ingredientErrors({ name: 'Milk', unit: 'l', keepsDays: null, keepsDaysUnreadable: true })
    ).toEqual({ keepsDays: 'keepsDaysWhole' });
  });
});
