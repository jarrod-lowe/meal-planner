/**
 * The shopping trip view (TRIP_VIEW.md): whether to show got lines, and
 * whether to group lines by section or list them A–Z. Kept on this device
 * only, shared by every trip and holiday, as one JSON entry.
 *
 * Storage failures are quiet: missing storage, a full quota or an unreadable
 * entry never throw, and read as the defaults. A choice missing from the entry,
 * or not a boolean, reads as its default.
 */

/** The part of `Storage` this module uses; `localStorage` fits. */
export type TripViewStorage = Pick<Storage, 'getItem' | 'setItem'>;

/** How a shopping trip's lines are shown. */
export type TripView = {
  /** Show got and extra lines too (**All**), not only what's left (**To get**). */
  showGot: boolean;
  /** Group lines under their sections (**Sections**), not one list (**A–Z**). */
  bySection: boolean;
};

const KEY = 'meal-planner:trip-view';

/** **To get** and **Sections**. */
export const DEFAULT_TRIP_VIEW: Readonly<TripView> = Object.freeze({
  showGot: false,
  bySection: true
});

// Runs a storage call, swallowing anything it throws.
function quietly<T>(call: () => T): T | undefined {
  try {
    return call();
  } catch {
    return undefined;
  }
}

// The value as a boolean, or the fallback when it isn't one.
function flag(value: unknown, fallback: boolean): boolean {
  return typeof value === 'boolean' ? value : fallback;
}

/** The trip view saved in `storage`, which may be missing. */
export function readTripView(storage: TripViewStorage | null | undefined): TripView {
  const saved = quietly(() => JSON.parse(storage?.getItem(KEY) ?? 'null') as unknown);
  const entry =
    typeof saved === 'object' && saved !== null && !Array.isArray(saved)
      ? (saved as Record<string, unknown>)
      : {};
  return {
    showGot: flag(entry['showGot'], DEFAULT_TRIP_VIEW.showGot),
    bySection: flag(entry['bySection'], DEFAULT_TRIP_VIEW.bySection)
  };
}

/** Saves the trip view in `storage`, which may be missing. */
export function writeTripView(storage: TripViewStorage | null | undefined, view: TripView): void {
  const entry = JSON.stringify({ showGot: view.showGot, bySection: view.bySection });
  quietly(() => storage?.setItem(KEY, entry));
}
