// Who's eating at a mealtime, for the eaters row (PERSON_ICONS_MORE.md): each
// attendee once, in the holiday's attendee order, with their index in it (for
// their person colour).
import type { components } from '#lib/api/types.js';

/** An attendee eating at a mealtime, with their index in the holiday's attendee order (for their colour). */
export interface Eater<A = components['schemas']['Attendee']> {
  readonly attendee: A;
  readonly index: number;
}

/** A mealtime's eaters, each once, in attendee order, with their indexes; an ID that isn't an attendee is left out. */
export function eatersOf<A extends { readonly id: string }>(
  mealtime: { readonly attendeeIds: readonly string[] },
  attendees: readonly A[]
): Eater<A>[] {
  const eating = new Set(mealtime.attendeeIds);
  return attendees.flatMap((attendee, index) =>
    eating.has(attendee.id) ? [{ attendee, index }] : []
  );
}

/**
 * A mealtime's cooks (COOKS.md), as `eatersOf` gives its eaters: each once, in
 * attendee order, with their indexes; an ID that isn't an attendee is left out.
 */
export function cooksOf<A extends { readonly id: string }>(
  mealtime: { readonly cookIds: readonly string[] },
  attendees: readonly A[]
): Eater<A>[] {
  const cooking = new Set(mealtime.cookIds);
  return attendees.flatMap((attendee, index) =>
    cooking.has(attendee.id) ? [{ attendee, index }] : []
  );
}
