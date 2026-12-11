import { describe, expect, it } from 'vitest';
import { readWideView, writeWideView, type WideViewStorage } from './wide-view';

const KEY = 'meal-planner:wide-view';

// An in-memory Storage, enough of the real one for the module.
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

// A storage that throws on every call, as a blocked or full localStorage can.
const throwingStorage: WideViewStorage = {
  getItem() {
    throw new DOMException('denied', 'SecurityError');
  },
  setItem() {
    throw new DOMException('full', 'QuotaExceededError');
  },
  removeItem() {
    throw new DOMException('denied', 'SecurityError');
  }
};

describe('readWideView', () => {
  it('is off by default', () => {
    expect(readWideView(memoryStorage())).toBe(false);
  });

  it.each([
    ['missing', undefined],
    ['null', null],
    ['throwing', throwingStorage]
  ])('is off when storage is %s', (_, storage) => {
    expect(readWideView(storage)).toBe(false);
  });

  it.each([['true'], ['0'], ['yes'], [''], ['{"wide":true}']])(
    'is off when the flag holds %j',
    (value) => {
      expect(readWideView(memoryStorage({ [KEY]: value }))).toBe(false);
    }
  );
});

describe('writeWideView', () => {
  it('turns wide view on, then off', () => {
    const storage = memoryStorage();

    writeWideView(storage, true);
    expect(readWideView(storage)).toBe(true);

    writeWideView(storage, false);
    expect(readWideView(storage)).toBe(false);
    expect(storage.items.has(KEY)).toBe(false);
  });

  it('leaves other keys alone', () => {
    const storage = memoryStorage({ 'meal-planner:auth': 'token' });
    writeWideView(storage, true);
    writeWideView(storage, false);
    expect([...storage.items.entries()]).toEqual([['meal-planner:auth', 'token']]);
  });

  it('overwrites a junk flag', () => {
    const storage = memoryStorage({ [KEY]: 'junk' });
    writeWideView(storage, true);
    expect(readWideView(storage)).toBe(true);
  });

  it.each([
    ['missing', undefined],
    ['null', null],
    ['throwing', throwingStorage]
  ])("doesn't throw when storage is %s", (_, storage) => {
    expect(() => writeWideView(storage, true)).not.toThrow();
    expect(() => writeWideView(storage, false)).not.toThrow();
  });
});
