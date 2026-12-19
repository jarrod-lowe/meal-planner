import { describe, expect, it } from 'vitest';
import { readTripView, writeTripView, type TripViewStorage } from './trip-view';

const KEY = 'meal-planner:trip-view';
const DEFAULTS = { showGot: false, bySection: true };

// An in-memory Storage, enough of the real one for the module.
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

// A storage that throws on every call, as a blocked or full localStorage can.
const throwingStorage: TripViewStorage = {
  getItem() {
    throw new DOMException('denied', 'SecurityError');
  },
  setItem() {
    throw new DOMException('full', 'QuotaExceededError');
  }
};

describe('readTripView', () => {
  it('is To get and Sections by default', () => {
    expect(readTripView(memoryStorage())).toEqual(DEFAULTS);
  });

  it.each([
    ['missing', undefined],
    ['null', null],
    ['throwing', throwingStorage]
  ])('is the defaults when storage is %s', (_, storage) => {
    expect(readTripView(storage)).toEqual(DEFAULTS);
  });

  it.each([['junk'], [''], ['{'], ['null'], ['true'], ['42'], ['"x"'], ['[true,false]'], ['{}']])(
    'is the defaults when the entry holds %j',
    (value) => {
      expect(readTripView(memoryStorage({ [KEY]: value }))).toEqual(DEFAULTS);
    }
  );

  it('fills a missing or invalid choice from the defaults', () => {
    expect(readTripView(memoryStorage({ [KEY]: '{"showGot":true}' }))).toEqual({
      showGot: true,
      bySection: true
    });
    expect(readTripView(memoryStorage({ [KEY]: '{"showGot":"yes","bySection":false}' }))).toEqual({
      showGot: false,
      bySection: false
    });
  });

  it('returns a fresh object each time', () => {
    const storage = memoryStorage();
    const first = readTripView(storage);
    first.showGot = true;
    expect(readTripView(storage)).toEqual(DEFAULTS);
  });
});

describe('writeTripView', () => {
  it.each([
    [{ showGot: true, bySection: false }],
    [{ showGot: false, bySection: false }],
    [{ showGot: true, bySection: true }],
    [{ showGot: false, bySection: true }]
  ])('reads back %j', (view) => {
    const storage = memoryStorage();
    writeTripView(storage, view);
    expect(readTripView(storage)).toEqual(view);
  });

  it('keeps only the two choices', () => {
    const storage = memoryStorage();
    writeTripView(storage, { showGot: true, bySection: false, extra: 1 } as never);
    expect(JSON.parse(storage.items.get(KEY) ?? '')).toEqual({ showGot: true, bySection: false });
  });

  it('leaves other keys alone', () => {
    const storage = memoryStorage({ 'meal-planner:auth': 'token' });
    writeTripView(storage, { showGot: true, bySection: false });
    expect(storage.items.get('meal-planner:auth')).toBe('token');
  });

  it('overwrites a junk entry', () => {
    const storage = memoryStorage({ [KEY]: 'junk' });
    writeTripView(storage, { showGot: true, bySection: false });
    expect(readTripView(storage)).toEqual({ showGot: true, bySection: false });
  });

  it.each([
    ['missing', undefined],
    ['null', null],
    ['throwing', throwingStorage]
  ])("doesn't throw when storage is %s", (_, storage) => {
    expect(() => writeTripView(storage, { showGot: true, bySection: false })).not.toThrow();
  });
});
