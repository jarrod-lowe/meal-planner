import { render, screen } from '@testing-library/svelte';
import { describe, expect, it } from 'vitest';
import { t } from '#lib/i18n/en.js';
import PersonIconOverflow from './PersonIconOverflow.svelte';

const hidden = ['Ann', 'Bob'].map((name, n) => ({
  id: `0190a0b0-0000-7000-8000-0000000000c${n}`,
  name
}));
const names = t('people.icon.overflow', { names: 'Ann, Bob' });
const adaptable = {
  suitability: 'adaptable',
  text: 'Ann (lactose intolerant): Lasagne is adaptable, see notes'
} as const;
const unsuitable = {
  suitability: 'unsuitable',
  text: 'Bob (vegetarian): Lasagne doesn’t suit'
} as const;

describe('PersonIconOverflow diet notes', () => {
  it.each([undefined, []])(
    'has no badge, and names only the attendees, with no notes (%j)',
    (notes) => {
      render(PersonIconOverflow, { attendees: hidden, notes });

      const icon = screen.getByRole('img', { name: names });
      expect(icon.title).toBe(names);
      expect(icon.querySelector('.diet-badge')).toBeNull();
      expect(icon.classList).not.toContain('badged');
    }
  );

  it('draws the outlined badge when its hidden attendees’ notes are all adaptable', () => {
    render(PersonIconOverflow, { attendees: hidden, notes: [adaptable] });

    const icon = screen.getByRole('img');
    const badge = icon.querySelector('.diet-badge');
    expect(badge?.getAttribute('data-suitability')).toBe('adaptable');
    expect(badge?.getAttribute('aria-hidden')).toBe('true');
    expect(icon.classList).toContain('badged');
  });

  it('draws the filled badge when any hidden note doesn’t suit', () => {
    render(PersonIconOverflow, { attendees: hidden, notes: [adaptable, unsuitable] });

    const badges = screen.getByRole('img').querySelectorAll('.diet-badge');
    expect(badges).toHaveLength(1);
    expect(badges[0]?.getAttribute('data-suitability')).toBe('unsuitable');
  });

  it('adds the notes to its accessible name and title', () => {
    render(PersonIconOverflow, { attendees: hidden, notes: [adaptable, unsuitable] });

    const sep = t('dietNotes.separator');
    const label = [names, adaptable.text, unsuitable.text].join(sep);
    const icon = screen.getByRole('img', { name: label });
    expect(icon.title).toBe(label);
    expect(icon.querySelector('[aria-hidden="true"]')?.textContent).toBe('+2');
  });
});
