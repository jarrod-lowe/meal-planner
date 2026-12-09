import { render, screen } from '@testing-library/svelte';
import { describe, expect, it } from 'vitest';
import type { Schemas } from '#lib/api/client.js';
import { t } from '#lib/i18n/en.js';
import { meta } from '#lib/test/holiday.js';
import EaterIcons from './EaterIcons.svelte';

const NAMES = ['Ann', 'Bob', 'Cat', 'Dan', 'Eve', 'Fay', 'Gus', 'Hal', 'Ivy'];
const people: Schemas['Attendee'][] = NAMES.map((name, n) => ({
  id: `0190a0b0-0000-7000-8000-0000000000b${n}`,
  name,
  awayDates: [],
  dietaryNeeds: [],
  version: 1,
  ...meta
}));

const eaters = (count: number) =>
  people.slice(0, count).map((attendee, index) => ({ attendee, index }));

const icons = () => screen.queryAllByRole('img');
const overflowText = (count: number) => t('people.icon.overflowCount', { count });

describe('EaterIcons', () => {
  it('shows an icon for each of 6 eaters, with no overflow', () => {
    render(EaterIcons, { eaters: eaters(6) });

    expect(icons().map((icon) => icon.getAttribute('aria-label'))).toEqual(NAMES.slice(0, 6));
    expect(screen.queryByText(/^\+\d+$/)).toBeNull();
  });

  it('shows 5 icons and a +4 for 9 eaters, naming the other 4', () => {
    render(EaterIcons, { eaters: eaters(9) });

    const overflow = screen.getByRole('img', {
      name: t('people.icon.overflow', { names: 'Fay, Gus, Hal, Ivy' })
    });
    expect(overflow.textContent?.trim()).toBe(overflowText(4));
    expect(
      icons()
        .filter((icon) => icon !== overflow)
        .map((icon) => icon.getAttribute('aria-label'))
    ).toEqual(NAMES.slice(0, 5));
  });

  it('shows all 9 icons with no cap, and no overflow', () => {
    render(EaterIcons, { eaters: eaters(9), cap: null });

    expect(icons().map((icon) => icon.getAttribute('aria-label'))).toEqual(NAMES);
    expect(screen.queryByText(/^\+\d+$/)).toBeNull();
  });

  it('takes a smaller cap', () => {
    render(EaterIcons, { eaters: eaters(4), cap: 3 });

    expect(icons().map((icon) => icon.getAttribute('aria-label'))).toEqual([
      'Ann',
      'Bob',
      t('people.icon.overflow', { names: 'Cat, Dan' })
    ]);
  });

  it('puts a hidden comma between icons, so they read as a list', () => {
    const { container } = render(EaterIcons, { eaters: eaters(9) });

    const row = container.querySelector('.eaters');
    const children = [...(row?.children ?? [])];
    const commas = children.filter((child) => child.classList.contains('visually-hidden'));
    expect(commas.map((comma) => comma.textContent)).toEqual([',', ',', ',', ',', ',']);
    // icon, comma, icon, comma, …, comma, +N
    expect(children.map((child) => (child.getAttribute('role') === 'img' ? 'i' : ','))).toEqual([
      'i',
      ',',
      'i',
      ',',
      'i',
      ',',
      'i',
      ',',
      'i',
      ',',
      'i'
    ]);
  });

  it('renders nothing with no eaters', () => {
    const { container } = render(EaterIcons, { eaters: [] });

    expect(icons()).toEqual([]);
    expect(container.querySelector('.eaters')).toBeNull();
  });
});
