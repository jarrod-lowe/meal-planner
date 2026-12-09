import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const css = readFileSync('src/lib/theme.css', 'utf8');

// The custom properties declared in a block of theme.css.
function tokens(block: string): Map<string, string> {
  const found = new Map<string, string>();
  for (const match of block.matchAll(/(--[\w-]+):\s*([^;]+);/g)) {
    found.set(match[1]!, match[2]!.trim());
  }
  return found;
}

const darkStart = css.indexOf('@media (prefers-color-scheme: dark)');
const light = tokens(css.slice(0, darkStart));
const dark = tokens(css.slice(darkStart));

// WCAG 2 relative luminance of a #rrggbb colour.
function luminance(hex: string): number {
  const channels = [1, 3, 5].map((i) => {
    const c = parseInt(hex.slice(i, i + 2), 16) / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * channels[0]! + 0.7152 * channels[1]! + 0.0722 * channels[2]!;
}

function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi! + 0.05) / (lo! + 0.05);
}

const PERSON_COLOURS = [1, 2, 3, 4, 5, 6, 7, 8];

describe.each([
  ['light', light],
  ['dark', dark]
])('person colours (%s)', (_mode, theme) => {
  it.each(PERSON_COLOURS)('person %i has a #rrggbb fill and letter colour', (n) => {
    expect(theme.get(`--color-person-${n}`)).toMatch(/^#[0-9a-f]{6}$/);
    expect(theme.get(`--color-person-${n}-text`)).toMatch(/^#[0-9a-f]{6}$/);
  });

  it.each(PERSON_COLOURS)('person %i letter meets WCAG AA (4.5:1) on its fill', (n) => {
    const fill = theme.get(`--color-person-${n}`) ?? '#000000';
    const text = theme.get(`--color-person-${n}-text`) ?? '#000000';
    expect(contrast(fill, text)).toBeGreaterThanOrEqual(4.5);
  });

  it('has eight different fills', () => {
    const fills = PERSON_COLOURS.map((n) => theme.get(`--color-person-${n}`));
    expect(new Set(fills).size).toBe(8);
  });
});
