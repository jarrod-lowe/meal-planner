/**
 * The cooking view's ticks: which lines the cook has ticked off, kept on this
 * device only. Each mealtime has one storage entry, `{ touched, keys }`: when
 * its ticks last changed (epoch milliseconds) and the ticked keys. A key is a
 * plain string, such as an ingredient ID.
 *
 * Storage failures are quiet: missing storage, a full quota or an unreadable
 * entry never throw, and ticks still work in memory for the page's lifetime.
 */

/** The part of `Storage` this module uses; `localStorage` fits. */
export type TickStorage = Pick<Storage, 'length' | 'key' | 'getItem' | 'setItem' | 'removeItem'>;

/** One mealtime's ticks. */
export interface CookTicks {
  /** The ticked keys. */
  readonly ticks: ReadonlySet<string>;
  /** Ticks or unticks `key`, saving with `now` as the touched time. */
  toggle(key: string, now: number): ReadonlySet<string>;
  /** Unticks every key and removes the mealtime's entry. */
  clear(): void;
}

const PREFIX = 'meal-planner:cook-ticks:';
const MAX_AGE_MS = 48 * 60 * 60 * 1000;

type Entry = { touched: number; keys: string[] };

function parse(raw: string | null): Entry | undefined {
  if (raw === null) return undefined;
  let value: unknown;
  try {
    value = JSON.parse(raw);
  } catch {
    return undefined;
  }
  if (typeof value !== 'object' || value === null) return undefined;
  const { touched, keys } = value as Partial<Entry>;
  if (typeof touched !== 'number' || !Number.isFinite(touched)) return undefined;
  if (!Array.isArray(keys) || !keys.every((k) => typeof k === 'string')) return undefined;
  return { touched, keys };
}

// Runs a storage call, swallowing anything it throws.
function quietly<T>(call: () => T): T | undefined {
  try {
    return call();
  } catch {
    return undefined;
  }
}

/**
 * Loads a mealtime's ticks from `storage`, which may be missing.
 */
export function cookTicks(storage: TickStorage | null | undefined, mealtimeId: string): CookTicks {
  const name = PREFIX + mealtimeId;
  let ticks: ReadonlySet<string> = new Set(
    parse(quietly(() => storage?.getItem(name)) ?? null)?.keys
  );

  return {
    get ticks() {
      return ticks;
    },
    toggle(key, now) {
      const next = new Set(ticks);
      if (!next.delete(key)) next.add(key);
      ticks = next;
      if (next.size === 0) {
        quietly(() => storage?.removeItem(name));
      } else {
        const entry: Entry = { touched: now, keys: [...next] };
        quietly(() => storage?.setItem(name, JSON.stringify(entry)));
      }
      return ticks;
    },
    clear() {
      ticks = new Set();
      quietly(() => storage?.removeItem(name));
    }
  };
}

/**
 * Deletes this module's entries untouched for over 48 hours before `now`, and
 * any it can't read. Other keys in `storage` are left alone.
 */
export function pruneTicks(storage: TickStorage | null | undefined, now: number): void {
  if (!storage) return;
  quietly(() => {
    const names: string[] = [];
    for (let i = 0; i < storage.length; i++) {
      const name = storage.key(i);
      if (name?.startsWith(PREFIX)) names.push(name);
    }
    for (const name of names) {
      const entry = parse(quietly(() => storage.getItem(name)) ?? null);
      if (!entry || now - entry.touched > MAX_AGE_MS) {
        quietly(() => storage.removeItem(name));
      }
    }
  });
}
