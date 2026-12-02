import type { components } from '#lib/api/types.js';

export type DietaryNeed = components['schemas']['DietaryNeed'];

/** The dietary needs an attendee can have (DESIGN §2.1). */
export const DIETARY_NEEDS = [
  'vegetarian',
  'lactose-intolerant'
] as const satisfies readonly DietaryNeed[];

// Fails to compile if the openapi enum gains a need missing from the list.
type Missing = Exclude<DietaryNeed, (typeof DIETARY_NEEDS)[number]>;
const allNeedsListed: [Missing] extends [never] ? true : Missing = true;
void allNeedsListed;

export type Suitability = components['schemas']['Suitability'];

/** How well a recipe suits a dietary need (DESIGN §2.1). A need left out of
 *  a recipe's suitability is not set. */
export const SUITABILITIES = [
  'suits',
  'adaptable',
  'unsuitable'
] as const satisfies readonly Suitability[];

// Fails to compile if the openapi enum gains a suitability missing from the list.
type MissingSuitability = Exclude<Suitability, (typeof SUITABILITIES)[number]>;
const allSuitabilitiesListed: [MissingSuitability] extends [never] ? true : MissingSuitability =
  true;
void allSuitabilitiesListed;

/** A recipe's suitability for each dietary need; a need left out is not set. */
export type RecipeSuitability = components['schemas']['RecipeSuitability'];

/**
 * `needs` with `need` added (`on`) or removed, in `DIETARY_NEEDS` order and
 * with none repeated: what an attendee saves when a need is ticked or unticked.
 */
export function withNeed(
  needs: readonly DietaryNeed[] | undefined,
  need: DietaryNeed,
  on: boolean
): DietaryNeed[] {
  const next = new Set(needs ?? []);
  if (on) next.add(need);
  else next.delete(need);
  return DIETARY_NEEDS.filter((n) => next.has(n));
}

/** `suitability` with its set needs in `DIETARY_NEEDS` order; a missing one has none set. */
export function orderedSuitability(suitability: RecipeSuitability | undefined): RecipeSuitability {
  const ordered: RecipeSuitability = {};
  for (const need of DIETARY_NEEDS) {
    const value = suitability?.[need];
    if (value !== undefined) ordered[need] = value;
  }
  return ordered;
}

/**
 * `suitability` with `need` set to `value`, or left out when `value` is
 * undefined (not set), in `DIETARY_NEEDS` order.
 */
export function withSuitability(
  suitability: RecipeSuitability | undefined,
  need: DietaryNeed,
  value: Suitability | undefined
): RecipeSuitability {
  return orderedSuitability({ ...suitability, [need]: value });
}
