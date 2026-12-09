// The planner's highlighted attendee: the chips they aren't eating at fade and
// their icons are ringed. It holds two values (PERSON_HIGHLIGHT_CONTROL.md):
// the selection, chosen in the planner's "Highlight person" control and kept
// until changed, and the hover, set while a mouse is over a person icon
// (PERSON_ICON_HIGHLIGHT.md). A hover shows over the selection; once it ends,
// the selection shows again. PlannerGrid provides it; outside the planner
// there's no provider, so icons leave it alone.
import { getContext, setContext } from 'svelte';

const KEY = Symbol('highlight');

/** Whose mealtimes the planner highlights: a selected attendee, and a hovered one shown over it. */
export class Highlight {
  /** The attendee chosen in the planner's control, or null for no one. Kept until changed. */
  selected = $state<string | null>(null);

  /** The attendee whose icon the mouse is over, or null. */
  hovered = $state<string | null>(null);

  /** The attendee shown as highlighted: the hovered one, else the selected one, else null. */
  get id(): string | null {
    return this.hovered ?? this.selected;
  }

  /** Selects an attendee. */
  select(id: string) {
    this.selected = id;
  }

  /** Selects an attendee, or clears the selection if they're already selected. */
  toggle(id: string) {
    this.selected = this.selected === id ? null : id;
  }

  /** Clears the selection. */
  clearSelection() {
    this.selected = null;
  }

  /** Shows an attendee over the selection while the mouse is over their icon. */
  hover(id: string) {
    this.hovered = id;
  }

  /** Ends the hover, showing the selection again. */
  unhover() {
    this.hovered = null;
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
