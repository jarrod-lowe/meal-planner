// The meal editor's unsaved work, kept in memory while the user creates a
// recipe for it (PHASE_4 "Create a recipe from the meal editor").
import type { MealDraft } from '#lib/components/meal-draft.js';
import type { Mealtime } from '#lib/model/mealtimes.js';

/** Everything the meal editor needs to carry on where it left off. */
export interface MealStash {
  /** The meal's id: for a new meal, the one generated for it. */
  id: string;
  /** The draft, with its mealtimes and their ids, in One day or Several days. */
  draft: MealDraft;
  timeEdited: boolean;
  /** The stored version the draft is based on, and what it saved as then. */
  base: { version: number | undefined; fields: string };
}

/**
 * The stash's key. A new meal is also keyed by the date and slot it was
 * opened with, so another empty cell's **+** starts afresh.
 */
export function mealDraftKey(
  holidayId: string,
  mealId: string,
  date: string | null,
  slot: string | null
): string {
  const where = mealId === 'new' ? JSON.stringify([date ?? '', slot ?? '']) : '';
  return `${holidayId}/${mealId}${where}`;
}

export class MealDrafts {
  readonly #stashes = new Map<string, MealStash>();

  put(key: string, stash: MealStash): void {
    this.#stashes.set(key, structuredClone(stash));
  }

  /**
   * The stash, which is then gone: the editor that takes it owns the draft. A
   * draft kept from before cooks or help yourself gets no cooks and
   * `helpYourself: false` on each mealtime.
   */
  take(key: string): MealStash | undefined {
    const stash = this.#stashes.get(key);
    this.#stashes.delete(key);
    if (!stash) return undefined;
    const withCooks = (mealtime: Mealtime): Mealtime => ({
      ...mealtime,
      cookIds: (mealtime as Partial<Mealtime>).cookIds ?? [],
      helpYourself: (mealtime as Partial<Mealtime>).helpYourself ?? false
    });
    return {
      ...stash,
      draft: {
        ...stash.draft,
        mealtimes: stash.draft.mealtimes.map(withCooks),
        removedDays: stash.draft.removedDays.map(withCooks)
      }
    };
  }

  clear(key: string): void {
    this.#stashes.delete(key);
  }
}

export const mealDrafts = new MealDrafts();
