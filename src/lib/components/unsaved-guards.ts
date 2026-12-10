import { getContext, setContext } from 'svelte';

/** An `UnsavedGuard` as the component that collects it sees it. */
export interface CollectedGuard {
  /** Whether leaving now would lose this guard's edits. */
  readonly unsaved: boolean;
  /** Asks with this guard's message, and runs `onleave` on *Leave*. */
  confirmLeave(onleave: () => void): void;
}

const collecting = Symbol('unsaved guards');

/**
 * Collects the `UnsavedGuard`s rendered inside the calling component (a sheet,
 * for its own way out), while they're rendered. Call it while that component
 * initialises.
 */
export function collectGuards(): ReadonlySet<CollectedGuard> {
  const guards = new Set<CollectedGuard>();
  setContext(collecting, guards);
  return guards;
}

/**
 * Adds a guard to the nearest component collecting them, if any, and returns
 * what takes it out again. Call it while the guard initialises.
 */
export function joinCollected(guard: CollectedGuard): () => void {
  const guards = getContext<Set<CollectedGuard> | undefined>(collecting);
  guards?.add(guard);
  return () => guards?.delete(guard);
}
