// Meal helpers shared by the planner and the meal editor (DESIGN §2.2, §3.3).

/**
 * A mealtime's eaters: its attendees who still exist, each once, in the
 * holiday's attendee order (the order the app lists them in).
 */
export function eaters<A extends { readonly id: string }>(
  mealtime: { readonly attendeeIds: readonly string[] },
  attendees: readonly A[]
): A[] {
  const eating = new Set(mealtime.attendeeIds);
  return attendees.filter((attendee) => eating.has(attendee.id));
}

/** A mealtime's servings: its attendees who still exist, each counted once. */
export function servings(
  mealtime: { readonly attendeeIds: readonly string[] },
  attendees: readonly { readonly id: string }[]
): number {
  return eaters(mealtime, attendees).length;
}
