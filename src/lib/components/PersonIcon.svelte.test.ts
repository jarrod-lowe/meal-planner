import { render, screen } from '@testing-library/svelte';
import { describe, expect, it } from 'vitest';
import { t } from '#lib/i18n/en.js';
import PersonIcon from './PersonIcon.svelte';
import PersonIconOverflow from './PersonIconOverflow.svelte';

describe('PersonIcon', () => {
  it('shows the initials, hidden from assistive technology', () => {
    render(PersonIcon, { attendee: { name: 'Jarrod Lowe' }, index: 0 });

    const icon = screen.getByRole('img', { name: 'Jarrod Lowe' });
    expect(icon.textContent?.trim()).toBe('JL');
    const letters = icon.querySelector('[aria-hidden="true"]');
    expect(letters?.textContent).toBe('JL');
  });

  it('shows custom initials in upper case', () => {
    render(PersonIcon, { attendee: { name: 'Jarrod Lowe', initials: 'jo' }, index: 0 });

    expect(screen.getByRole('img', { name: 'Jarrod Lowe' }).textContent?.trim()).toBe('JO');
  });

  it('has the full name as its accessible name and title', () => {
    render(PersonIcon, { attendee: { name: 'Anne Marie Smith' }, index: 2 });

    const icon = screen.getByRole('img', { name: 'Anne Marie Smith' });
    expect(icon.getAttribute('aria-label')).toBe('Anne Marie Smith');
    expect(icon.title).toBe('Anne Marie Smith');
  });

  it.each([
    [0, 'person-1'],
    [7, 'person-8'],
    [8, 'person-1'],
    [10, 'person-3']
  ])('takes its colour from index %i (%s)', (index, colourClass) => {
    render(PersonIcon, { attendee: { name: 'Mum' }, index });

    const icon = screen.getByRole('img', { name: 'Mum' });
    expect(icon.classList).toContain(colourClass);
    expect([...icon.classList].filter((c) => c.startsWith('person-'))).toEqual([colourClass]);
  });

  describe('decorative', () => {
    it('is hidden from assistive technology, with no role, accessible name or title', () => {
      const { container } = render(PersonIcon, {
        attendee: { name: 'Jarrod Lowe' },
        index: 0,
        decorative: true
      });

      expect(screen.queryByRole('img')).toBeNull();
      expect(screen.queryByLabelText('Jarrod Lowe')).toBeNull();
      expect(screen.queryByTitle('Jarrod Lowe')).toBeNull();
      const icon = container.querySelector('.person-1');
      expect(icon).not.toBeNull();
      expect(icon?.getAttribute('aria-hidden')).toBe('true');
      expect(icon?.hasAttribute('role')).toBe(false);
      expect(icon?.hasAttribute('aria-label')).toBe(false);
      expect(icon?.hasAttribute('title')).toBe(false);
    });

    it('still shows the initials and the colour', () => {
      const { container } = render(PersonIcon, {
        attendee: { name: 'Jarrod Lowe', initials: 'jo' },
        index: 10,
        decorative: true
      });

      const icon = container.querySelector('[aria-hidden="true"]');
      expect(icon?.textContent?.trim()).toBe('JO');
      expect([...(icon?.classList ?? [])].filter((c) => c.startsWith('person-'))).toEqual([
        'person-3'
      ]);
    });
  });
});

describe('PersonIconOverflow', () => {
  const remaining = [{ name: 'Ann' }, { name: 'Bob' }, { name: 'Cy' }, { name: 'Di' }];

  it('shows +N for the remaining attendees, hidden from assistive technology', () => {
    render(PersonIconOverflow, { attendees: remaining });

    const icon = screen.getByRole('img', {
      name: t('people.icon.overflow', { names: 'Ann, Bob, Cy, Di' })
    });
    expect(icon.textContent?.trim()).toBe(t('people.icon.overflowCount', { count: 4 }));
    expect(icon.textContent?.trim()).toBe('+4');
    expect(icon.querySelector('[aria-hidden="true"]')?.textContent).toBe('+4');
  });

  it('lists the remaining names as its accessible name and title', () => {
    render(PersonIconOverflow, { attendees: remaining });

    const label = 'Also: Ann, Bob, Cy, Di';
    const icon = screen.getByRole('img', { name: label });
    expect(icon.title).toBe(label);
    expect([...icon.classList].some((c) => c.startsWith('person-'))).toBe(false);
  });
});
