import { describe, expect, it } from 'vitest';
import { cookTicks, pruneTicks, type TickStorage } from './cook-ticks';

const HOUR = 60 * 60 * 1000;
const NOW = Date.UTC(2026, 11, 10, 18, 0);

// An in-memory Storage, enough of the real one for the module.
function memoryStorage(initial: Record<string, string> = {}): TickStorage & {
  items: Map<string, string>;
} {
  const items = new Map(Object.entries(initial));
  return {
    items,
    get length() {
      return items.size;
    },
    key: (i) => [...items.keys()][i] ?? null,
    getItem: (k) => items.get(k) ?? null,
    setItem: (k, v) => void items.set(k, String(v)),
    removeItem: (k) => void items.delete(k)
  };
}

// A storage that throws on every call, as a blocked or full localStorage can.
const throwingStorage: TickStorage = {
  get length(): number {
    throw new DOMException('denied', 'SecurityError');
  },
  key() {
    throw new DOMException('denied', 'SecurityError');
  },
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

const entry = (id: string) => `meal-planner:cook-ticks:${id}`;
const stored = (storage: ReturnType<typeof memoryStorage>, id: string) =>
  JSON.parse(storage.items.get(entry(id)) ?? 'null') as unknown;

describe('cookTicks', () => {
  it('has no ticks for an unknown mealtime', () => {
    expect(cookTicks(memoryStorage(), 'mt1').ticks.size).toBe(0);
  });

  it('toggles a key on and off, and records when', () => {
    const storage = memoryStorage();
    const ticks = cookTicks(storage, 'mt1');

    expect([...ticks.toggle('ing1', NOW)]).toEqual(['ing1']);
    expect(stored(storage, 'mt1')).toEqual({ touched: NOW, keys: ['ing1'] });

    ticks.toggle('note:3', NOW + 1000);
    expect(stored(storage, 'mt1')).toEqual({ touched: NOW + 1000, keys: ['ing1', 'note:3'] });

    expect([...ticks.toggle('ing1', NOW + 2000)]).toEqual(['note:3']);
    expect(stored(storage, 'mt1')).toEqual({ touched: NOW + 2000, keys: ['note:3'] });
    expect([...ticks.ticks]).toEqual(['note:3']);
  });

  it('reads ticks saved earlier', () => {
    const storage = memoryStorage();
    cookTicks(storage, 'mt1').toggle('ing1', NOW);
    expect([...cookTicks(storage, 'mt1').ticks]).toEqual(['ing1']);
  });

  it('keeps ticks per mealtime', () => {
    const storage = memoryStorage();
    cookTicks(storage, 'mt1').toggle('ing1', NOW);
    cookTicks(storage, 'mt2').toggle('ing2', NOW);
    expect([...cookTicks(storage, 'mt1').ticks]).toEqual(['ing1']);
    expect([...cookTicks(storage, 'mt2').ticks]).toEqual(['ing2']);
  });

  it('removes the entry when the last tick is untoggled', () => {
    const storage = memoryStorage();
    const ticks = cookTicks(storage, 'mt1');
    ticks.toggle('ing1', NOW);
    ticks.toggle('ing1', NOW);
    expect(storage.items.has(entry('mt1'))).toBe(false);
  });

  it("clears the mealtime's entry and only that", () => {
    const storage = memoryStorage();
    const ticks = cookTicks(storage, 'mt1');
    ticks.toggle('ing1', NOW);
    ticks.toggle('note:3', NOW);
    cookTicks(storage, 'mt2').toggle('ing2', NOW);

    ticks.clear();

    expect(ticks.ticks.size).toBe(0);
    expect(storage.items.has(entry('mt1'))).toBe(false);
    expect(cookTicks(storage, 'mt1').ticks.size).toBe(0);
    expect([...cookTicks(storage, 'mt2').ticks]).toEqual(['ing2']);
  });

  it.each([
    ['unreadable JSON', '{not json'],
    ['a non-object', '"ing1"'],
    ['null', 'null'],
    ['keys that are not an array', JSON.stringify({ touched: NOW, keys: 'ing1' })],
    ['non-string keys', JSON.stringify({ touched: NOW, keys: [1, 2] })],
    ['a missing touched time', JSON.stringify({ keys: ['ing1'] })]
  ])('reads %s as no ticks', (_, value) => {
    const storage = memoryStorage({ [entry('mt1')]: value });
    expect(cookTicks(storage, 'mt1').ticks.size).toBe(0);
  });

  it('toggles over an unreadable entry', () => {
    const storage = memoryStorage({ [entry('mt1')]: '{not json' });
    cookTicks(storage, 'mt1').toggle('ing1', NOW);
    expect(stored(storage, 'mt1')).toEqual({ touched: NOW, keys: ['ing1'] });
  });

  it.each([
    ['missing', undefined],
    ['null', null],
    ['throwing', throwingStorage]
  ])('keeps ticks in memory when storage is %s', (_, storage) => {
    const ticks = cookTicks(storage, 'mt1');
    expect(ticks.ticks.size).toBe(0);
    expect([...ticks.toggle('ing1', NOW)]).toEqual(['ing1']);
    expect([...ticks.toggle('ing2', NOW)]).toEqual(['ing1', 'ing2']);
    expect([...ticks.ticks]).toEqual(['ing1', 'ing2']);
    expect(() => ticks.clear()).not.toThrow();
    expect(ticks.ticks.size).toBe(0);
  });
});

describe('pruneTicks', () => {
  it('deletes entries untouched for over 48 hours, and keeps the rest', () => {
    const at = (touched: number) => JSON.stringify({ touched, keys: ['ing1'] });
    const storage = memoryStorage({
      [entry('old')]: at(NOW - 48 * HOUR - 1),
      [entry('older')]: at(NOW - 30 * 24 * HOUR),
      [entry('edge')]: at(NOW - 48 * HOUR),
      [entry('new')]: at(NOW - HOUR),
      'other-app:thing': at(NOW - 30 * 24 * HOUR),
      'meal-planner:auth': 'token'
    });

    pruneTicks(storage, NOW);

    expect([...storage.items.keys()].sort()).toEqual(
      [entry('edge'), entry('new'), 'meal-planner:auth', 'other-app:thing'].sort()
    );
  });

  it('deletes its own unreadable entries', () => {
    const storage = memoryStorage({ [entry('bad')]: '{not json' });
    pruneTicks(storage, NOW);
    expect(storage.items.size).toBe(0);
  });

  it.each([
    ['missing', undefined],
    ['null', null],
    ['throwing', throwingStorage]
  ])("doesn't throw when storage is %s", (_, storage) => {
    expect(() => pruneTicks(storage, NOW)).not.toThrow();
  });
});
