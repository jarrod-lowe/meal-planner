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
