// What the planner highlights (COOK_HIGHLIGHT.md): a person, whose mealtimes
// are the ones they eat at and whose icons are ringed; a cook, whose mealtimes
// are the ones they cook; or help yourself, whose mealtimes are the help
// yourself ones; or no cook, whose mealtimes are the ones nobody cooks and that
// aren't help yourself (UNASSIGNED_HIGHLIGHT.md). Chips that aren't the target's
// fade. It holds two targets (PERSON_HIGHLIGHT_CONTROL.md): the selection,
// chosen in the planner's highlight control and kept until changed, and the
// hover, set while a mouse is over a person icon (PERSON_ICON_HIGHLIGHT.md). A
// hover shows over the selection; once it ends, the selection shows again.
// PlannerGrid provides it; outside the planner there's no provider, so icons
// leave it alone.
import { getContext, setContext } from 'svelte';

const KEY = Symbol('highlight');

/**
 * What can be highlighted: a person (by attendee ID), a cook (by attendee ID),
 * help yourself, or no cook.
 */
export type HighlightTarget =
  | { readonly kind: 'person'; readonly id: string }
  | { readonly kind: 'cook'; readonly id: string }
  | { readonly kind: 'helpYourself' }
  | { readonly kind: 'noCook' };

/** A person target: the mealtimes this attendee eats at. */
export function personTarget(id: string): HighlightTarget {
  return { kind: 'person', id };
}

/** A cook target: the mealtimes this attendee cooks. */
export function cookTarget(id: string): HighlightTarget {
  return { kind: 'cook', id };
}

/** The help yourself target: the mealtimes marked help yourself. */
export const HELP_YOURSELF: HighlightTarget = Object.freeze({ kind: 'helpYourself' });

/** The no cook target: the mealtimes with no cooks that aren't help yourself. */
export const NO_COOK: HighlightTarget = Object.freeze({ kind: 'noCook' });

/** Whether two targets (or no target) are the same, by value. */
export function sameTarget(a: HighlightTarget | null, b: HighlightTarget | null): boolean {
  if (a === null || b === null) return a === b;
  if (a.kind !== b.kind) return false;
  return 'id' in a && 'id' in b ? a.id === b.id : true;
}

/** What a chip says about a highlight: who eats, who cooks, and whether it's help yourself. */
export interface HighlightChip {
  readonly eaters: readonly { readonly attendee: { readonly id: string } }[];
  readonly cooks: readonly { readonly attendee: { readonly id: string } }[];
  readonly helpYourself: boolean;
}

/**
 * Whether a chip is the target's: a person among its eaters (all of them,
 * including any its "+N" hides), a cook among its cooks, a help yourself chip, or
 * a chip with no cooks that isn't help yourself (even one with no eaters).
 */
export function matchesTarget(target: HighlightTarget, chip: HighlightChip): boolean {
  switch (target.kind) {
    case 'person':
      return chip.eaters.some(({ attendee }) => attendee.id === target.id);
    case 'cook':
      return chip.cooks.some(({ attendee }) => attendee.id === target.id);
    case 'helpYourself':
      return chip.helpYourself;
    case 'noCook':
      return chip.cooks.length === 0 && !chip.helpYourself;
  }
}

/** What the planner highlights: a selected target, and a hovered one shown over it. */
export class Highlight {
  /** The target chosen in the planner's control, or null for none. Kept until changed. */
  selected = $state<HighlightTarget | null>(null);

  /** The target whose icon the mouse is over, or null. */
  hovered = $state<HighlightTarget | null>(null);

  /** The target shown as highlighted: the hovered one, else the selected one, else null. */
  get shown(): HighlightTarget | null {
    return this.hovered ?? this.selected;
  }

  /**
   * The attendee whose icons are ringed: the shown target's, when it's a
   * person. A cook, help yourself or no cook rings nothing, as a ringed eater
   * icon would mean "eating".
   */
  get ringed(): string | null {
    const shown = this.shown;
    return shown?.kind === 'person' ? shown.id : null;
  }

  /** Whether a chip fades: something is shown and the chip isn't its. */
  fades(chip: HighlightChip): boolean {
    const shown = this.shown;
    return shown !== null && !matchesTarget(shown, chip);
  }

  /** Selects a target, replacing any other. */
  select(target: HighlightTarget) {
    this.selected = target;
  }

  /** Selects a target, or clears the selection if it's already selected. */
  toggle(target: HighlightTarget) {
    this.selected = sameTarget(this.selected, target) ? null : target;
  }

  /** Clears the selection. */
  clearSelection() {
    this.selected = null;
  }

  /** Shows a target over the selection while the mouse is over its icon. */
  hover(target: HighlightTarget) {
    this.hovered = target;
  }

  /** Ends the hover, showing the selection again. */
  unhover() {
    this.hovered = null;
  }
}

/** Gives this component and its children a highlight, with nothing highlighted. Call at setup. */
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
