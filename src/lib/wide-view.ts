/**
 * The planner's wide view: one flag kept on this device only, shared by every
 * holiday. The entry holds `1` when wide view is on, and is removed when off.
 *
 * Storage failures are quiet: missing storage, a full quota or an unreadable
 * entry never throw, and read as normal view.
 */

/** The part of `Storage` this module uses; `localStorage` fits. */
export type WideViewStorage = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

const KEY = 'meal-planner:wide-view';
const ON = '1';

// Runs a storage call, swallowing anything it throws.
function quietly<T>(call: () => T): T | undefined {
  try {
    return call();
  } catch {
    return undefined;
  }
}

/** Whether wide view is on in `storage`, which may be missing. */
export function readWideView(storage: WideViewStorage | null | undefined): boolean {
  return quietly(() => storage?.getItem(KEY)) === ON;
}

/** Saves whether wide view is on in `storage`, which may be missing. */
export function writeWideView(storage: WideViewStorage | null | undefined, wide: boolean): void {
  if (wide) {
    quietly(() => storage?.setItem(KEY, ON));
  } else {
    quietly(() => storage?.removeItem(KEY));
  }
}
