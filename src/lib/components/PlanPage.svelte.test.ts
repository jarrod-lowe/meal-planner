import { render, screen } from '@testing-library/svelte';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { t } from '#lib/i18n/en.js';
import { WideViewStore } from '#lib/stores/wide-view.svelte.js';
import { facts, holidayId } from '#lib/test/holiday.js';
import type { WideViewStorage } from '#lib/wide-view.js';
import PlanPage from './PlanPage.svelte';

const KEY = 'meal-planner:wide-view';

function memoryStorage(initial: Record<string, string> = {}): WideViewStorage & {
  items: Map<string, string>;
} {
  const items = new Map(Object.entries(initial));
  return {
    items,
    getItem: (k) => items.get(k) ?? null,
    setItem: (k, v) => void items.set(k, String(v)),
    removeItem: (k) => void items.delete(k)
  };
}

function setup(initial: Record<string, string> = {}) {
  const storage = memoryStorage(initial);
  const view = new WideViewStore(storage);
  render(PlanPage, { holidayId, facts: facts(), recipes: [], shortfalls: [], view });
  return { storage, view, user: userEvent.setup() };
}

const table = () => screen.getByRole('table', { name: t('plan.caption') });
const toggle = () => screen.getByRole('button', { name: t('plan.wideView') });

describe('PlanPage', () => {
  it('has the Plan heading, with the Wide view toggle off', () => {
    setup();

    expect(screen.getByRole('heading', { level: 1, name: t('plan.heading') })).toBeTruthy();
    expect(toggle().getAttribute('aria-pressed')).toBe('false');
    expect(table().classList.contains('wide')).toBe(false);
  });

  it('widens the grid and saves the flag when the toggle is pressed, and back', async () => {
    const { storage, view, user } = setup();

    await user.click(toggle());

    expect(toggle().getAttribute('aria-pressed')).toBe('true');
    expect(table().classList.contains('wide')).toBe(true);
    expect(view.wide).toBe(true);
    expect(storage.items.get(KEY)).toBe('1');

    await user.click(toggle());

    expect(table().classList.contains('wide')).toBe(false);
    expect(storage.items.has(KEY)).toBe(false);
  });

  it('starts in wide view with a saved flag', () => {
    setup({ [KEY]: '1' });

    expect(toggle().getAttribute('aria-pressed')).toBe('true');
    expect(table().classList.contains('wide')).toBe(true);
  });
});
