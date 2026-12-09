import { describe, expect, it } from 'vitest';
import { initialsOf, normaliseInitials, personColour } from './initials.js';

describe('initialsOf', () => {
  it.each([
    ['Jarrod Lowe', 'JL'],
    ['Mum', 'M'],
    ['Bob (kid)', 'B'],
    ['& Co', 'C'],
    ['', '?'],
    ['!!', '?'],
    ['anne marie smith', 'AS'],
    ['  élise   über  ', 'ÉÜ'],
    ['𝒜da 𝒵oe', '𝒜𝒵'],
    ['7 Seas', '7S'],
    ['Ann Lee (guest)', 'AL'],
    ['Sam [kid] Jones', 'SJ'],
    ['(kid)', '?']
  ])('gives the automatic initials of %j as %j', (name, initials) => {
    expect(initialsOf({ name })).toBe(initials);
  });

  it('uses custom initials, in upper case, when set', () => {
    expect(initialsOf({ name: 'Jarrod Lowe', initials: 'jl' })).toBe('JL');
    expect(initialsOf({ name: 'Jarrod Lowe', initials: 'Z' })).toBe('Z');
  });

  it('falls back to the automatic initials when custom ones are blank', () => {
    expect(initialsOf({ name: 'Jarrod Lowe', initials: '' })).toBe('JL');
    expect(initialsOf({ name: 'Jarrod Lowe', initials: '  ' })).toBe('JL');
  });
});

describe('normaliseInitials', () => {
  it.each([
    ['J', 'J'],
    ['jl', 'jl'],
    ['É', 'É'],
    ['李', '李'],
    ['7', '7'],
    [' JL ', 'JL']
  ])('accepts %j as %j', (text, value) => {
    expect(normaliseInitials(text)).toEqual({ value });
  });

  it.each(['', '   '])('treats %j as none', (text) => {
    expect(normaliseInitials(text)).toEqual({ value: undefined });
  });

  it.each(['ABC', 'J.', '😀', 'J L'])('refuses %j', (text) => {
    expect(normaliseInitials(text)).toEqual({ error: 'initialsInvalid' });
  });
});

describe('personColour', () => {
  it.each([
    [0, 1],
    [1, 2],
    [7, 8],
    [8, 1],
    [15, 8],
    [16, 1]
  ])('gives index %i colour %i', (index, colour) => {
    expect(personColour(index)).toBe(colour);
  });
});
