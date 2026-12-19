import { describe, expect, it } from 'vitest';
import type { TripViewStorage } from '#lib/trip-view.js';
import { TripViewStore } from './trip-view.svelte.js';

const KEY = 'meal-planner:trip-view';

function memoryStorage(initial: Record<string, string> = {}): TripViewStorage & {
  items: Map<string, string>;
} {
  const items = new Map(Object.entries(initial));
  return {
    items,
    getItem: (k) => items.get(k) ?? null,
    setItem: (k, v) => void items.set(k, String(v))
  };
}

describe('TripViewStore', () => {
  it('starts on To get and Sections without a saved choice', () => {
    const view = new TripViewStore(memoryStorage());
    expect(view.showGot).toBe(false);
    expect(view.bySection).toBe(true);
  });

  it('starts from a saved choice', () => {
    const view = new TripViewStore(
      memoryStorage({ [KEY]: JSON.stringify({ showGot: true, bySection: false }) })
    );
    expect(view.showGot).toBe(true);
    expect(view.bySection).toBe(false);
  });

  it('saves each change', () => {
    const storage = memoryStorage();
    const view = new TripViewStore(storage);

    view.showGot = true;
    expect(view.showGot).toBe(true);
    expect(new TripViewStore(storage).showGot).toBe(true);
    expect(new TripViewStore(storage).bySection).toBe(true);

    view.bySection = false;
    expect(view.bySection).toBe(false);
    const reloaded = new TripViewStore(storage);
    expect(reloaded.showGot).toBe(true);
    expect(reloaded.bySection).toBe(false);
  });

  it('works for the page’s lifetime without storage', () => {
    const view = new TripViewStore(undefined);

    view.showGot = true;
    view.bySection = false;
    expect(view.showGot).toBe(true);
    expect(view.bySection).toBe(false);
  });
});
