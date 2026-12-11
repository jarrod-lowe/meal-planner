import { readFileSync } from 'node:fs';
import { render } from '@testing-library/svelte';
import { describe, expect, it } from 'vitest';
import type { Schemas } from '#lib/api/client.js';
import { t } from '#lib/i18n/en.js';
import { meta } from '#lib/test/holiday.js';
import CookList from './CookList.svelte';

const NAMES = ['Ann', 'Bob', 'Cat'];
const people: Schemas['Attendee'][] = NAMES.map((name, n) => ({
  id: `0190a0b0-0000-7000-8000-0000000000b${n}`,
  name,
  awayDates: [],
  dietaryNeeds: [],
  note: '',
  version: 1,
  ...meta
}));

/** The given attendees as cooks, with their indexes in `people`. */
const cooks = (...ns: number[]) =>
  ns.map((index) => ({ attendee: people[index] as Schemas['Attendee'], index }));

const text = (element: Element | null) => element?.textContent.replace(/\s+/g, ' ').trim() ?? '';

function show(props: { cooks: ReturnType<typeof cooks>; helpYourself?: boolean; icons?: boolean }) {
  const { container } = render(CookList, { helpYourself: false, ...props });
  return container;
}

describe('CookList', () => {
  it('says who’s cooking, in the order given', () => {
    const container = show({ cooks: cooks(0, 1) });

    expect(text(container)).toBe(t('cooks.label', { names: 'Ann, Bob' }));
    expect(text(container)).toBe('Cooking: Ann, Bob');
  });

  it('says help yourself alone', () => {
    const container = show({ cooks: [], helpYourself: true });

    expect(text(container)).toBe(t('cooks.helpYourself'));
    expect(text(container)).toBe('Help yourself');
  });

  it('says cooks and help yourself together', () => {
    const container = show({ cooks: cooks(0), helpYourself: true });

    expect(text(container)).toBe(t('cooks.withHelpYourself', { names: 'Ann' }));
    expect(text(container)).toBe('Cooking: Ann, help yourself');
  });

  it('renders nothing with no cooks and no help yourself', () => {
    const container = show({ cooks: [] });

    expect(container.querySelector('.cooks')).toBeNull();
    expect(text(container)).toBe('');
  });

  it('has no icons unless asked', () => {
    const container = show({ cooks: cooks(0, 1), helpYourself: true });

    expect(container.querySelector('.icons')).toBeNull();
    expect(container.querySelector('svg')).toBeNull();
  });

  it('shows decorative icons when asked, a person icon per cook and the help yourself icon', () => {
    const container = show({ cooks: cooks(0, 2), helpYourself: true, icons: true });

    const icons = container.querySelector('.icons');
    expect(icons?.getAttribute('aria-hidden')).toBe('true');
    expect(icons?.querySelectorAll('.icon')).toHaveLength(2);
    expect(icons?.querySelector('.help-yourself-icon')).not.toBeNull();
    // The person colours follow the attendee order.
    expect(icons?.querySelector('.icon')?.classList).toContain('person-1');
    expect(icons?.querySelectorAll('.icon')[1]?.classList).toContain('person-3');
    // The words are still there, once, for everyone.
    expect(text(container.querySelector('.text'))).toBe('Cooking: Ann, Cat, help yourself');
  });

  it('shows no help yourself icon without help yourself', () => {
    const container = show({ cooks: cooks(1), icons: true });

    expect(container.querySelector('.help-yourself-icon')).toBeNull();
    expect(container.querySelectorAll('.icons .icon')).toHaveLength(1);
  });

  it('takes its colours only from theme variables', () => {
    const source = readFileSync('src/lib/components/CookList.svelte', 'utf8');
    const style = source.slice(source.indexOf('<style>'));
    const colours = [
      ...style.matchAll(/(?:^|[\s;{])(?:color|background|border[\w-]*):\s*([^;]+);/g)
    ];

    expect(colours.length).toBeGreaterThan(0);
    for (const [, value] of colours) expect(value).toMatch(/^var\(--color-[\w-]+\)$/);
  });
});
