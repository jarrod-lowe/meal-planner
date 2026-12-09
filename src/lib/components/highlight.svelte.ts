// The planner's highlighted attendee (PERSON_ICON_HIGHLIGHT.md): hovering a
// person icon with a mouse highlights that attendee, fading the chips they
// aren't eating at and ringing their icons. PlannerGrid provides it; outside
// the planner there's no provider, so icons leave it alone.
import { getContext, setContext } from 'svelte';

const KEY = Symbol('highlight');

/** Whose mealtimes the planner highlights: an attendee ID, or null for no one. */
export class Highlight {
  id = $state<string | null>(null);

  set(id: string) {
    this.id = id;
  }

  clear() {
    this.id = null;
  }
}

/** Gives this component and its children a highlight, with no one highlighted. Call at setup. */
export function provideHighlight(): Highlight {
  return setContext(KEY, new Highlight());
}

/** The highlight provided above this component, or undefined when there's none. Call at setup. */
export function readHighlight(): Highlight | undefined {
  return getContext<Highlight | undefined>(KEY);
}

/** A context map holding a highlight, for mounting a component inside one (as in tests). */
export function highlightContext(highlight: Highlight): Map<symbol, Highlight> {
  // eslint-disable-next-line svelte/prefer-svelte-reactivity -- a context map, built once and never changed
  return new Map([[KEY, highlight]]);
}
