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
