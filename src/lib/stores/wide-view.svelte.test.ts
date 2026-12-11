import { describe, expect, it } from 'vitest';
import type { WideViewStorage } from '#lib/wide-view.js';
import { WideViewStore } from './wide-view.svelte.js';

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

describe('WideViewStore', () => {
  it('starts off without a saved flag', () => {
    expect(new WideViewStore(memoryStorage()).wide).toBe(false);
  });

  it('starts on with a saved flag', () => {
    expect(new WideViewStore(memoryStorage({ 'meal-planner:wide-view': '1' })).wide).toBe(true);
  });

  it('saves each change', () => {
    const storage = memoryStorage();
    const view = new WideViewStore(storage);

    view.wide = true;
    expect(view.wide).toBe(true);
    expect(new WideViewStore(storage).wide).toBe(true);

    view.wide = false;
    expect(view.wide).toBe(false);
    expect(storage.items.size).toBe(0);
  });

  it('works for the page’s lifetime without storage', () => {
    const view = new WideViewStore(undefined);

    expect(view.wide).toBe(false);
    view.wide = true;
    expect(view.wide).toBe(true);
  });
});
