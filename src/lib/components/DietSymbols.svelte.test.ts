import { render } from '@testing-library/svelte';
import { describe, expect, it } from 'vitest';
import { t } from '#lib/i18n/en.js';
import type { DietaryNeed, RecipeSuitability, Suitability } from '#lib/model/diet.js';
import DietSymbols from './DietSymbols.svelte';

const label = (need: DietaryNeed, suitability: Suitability) =>
  t('recipes.suitabilityBadge', {
    need: t(`dietaryNeeds.${need}`),
    suitability: t(`recipes.suitability.${suitability}`)
  });
/** A symbol's text, leaving out its aria-hidden glyphs. */
const spoken = (symbol: HTMLElement) => {
  const copy = symbol.cloneNode(true) as HTMLElement;
  for (const hidden of copy.querySelectorAll('[aria-hidden="true"]')) hidden.remove();
  return copy.textContent?.trim();
};
const show = (suitability: RecipeSuitability) => {
  const { container } = render(DietSymbols, { suitability });
  return {
    container,
    symbols: [...container.querySelectorAll<HTMLElement>('[data-suitability]')]
  };
};

describe('DietSymbols', () => {
  it('shows each set need as a symbol, in DIETARY_NEEDS order, with its meaning as text', () => {
    const { symbols } = show({ 'lactose-intolerant': 'unsuitable', vegetarian: 'adaptable' });

    expect(symbols.map((s) => [s.dataset.need, s.dataset.suitability])).toEqual([
      ['vegetarian', 'adaptable'],
      ['lactose-intolerant', 'unsuitable']
    ]);
    expect(symbols.map(spoken)).toEqual([
      label('vegetarian', 'adaptable'),
      label('lactose-intolerant', 'unsuitable')
    ]);
    expect(symbols.map((s) => s.title)).toEqual([
      label('vegetarian', 'adaptable'),
      label('lactose-intolerant', 'unsuitable')
    ]);
    expect(label('vegetarian', 'adaptable')).toBe('Vegetarian: adaptable');
    for (const s of symbols) {
      expect(s.querySelector('svg')?.getAttribute('aria-hidden')).toBe('true');
    }
  });

  it('marks adaptable with an aria-hidden * drawn in the icon, and strikes doesn’t suit', () => {
    const { symbols } = show({ vegetarian: 'adaptable', 'lactose-intolerant': 'unsuitable' });
    const [adaptable, unsuitable] = symbols as [HTMLElement, HTMLElement];

    const mark = adaptable.querySelector('.adaptable-mark');
    expect(mark?.closest('svg')).not.toBeNull();
    expect(mark?.closest('[aria-hidden="true"]')).not.toBeNull();
    expect(adaptable.querySelector('.strike')).toBeNull();
    expect(unsuitable.querySelector('.strike')).not.toBeNull();
    expect(unsuitable.querySelector('.adaptable-mark')).toBeNull();
  });

  it('shows suits as the icon alone', () => {
    const [suits] = show({ 'lactose-intolerant': 'suits' }).symbols as [HTMLElement];

    expect(suits.dataset.need).toBe('lactose-intolerant');
    expect(spoken(suits)).toBe(label('lactose-intolerant', 'suits'));
    expect(suits.querySelector('.strike')).toBeNull();
    expect(suits.querySelector('.adaptable-mark')).toBeNull();
  });

  it('renders nothing when no need is set', () => {
    const { container, symbols } = show({});

    expect(symbols).toEqual([]);
    expect(container.querySelector('.diet')).toBeNull();
  });
});
