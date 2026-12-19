/** The parts of a keydown event the key rule reads. */
export type LetterKeyEvent = Pick<KeyboardEvent, 'key' | 'ctrlKey' | 'altKey' | 'metaKey'> &
  Partial<Pick<KeyboardEvent, 'isComposing'>>;

/** The parts of the event's target the key rule reads, so it works without a DOM. */
export interface LetterKeyTarget {
  tagName?: string;
  isContentEditable?: boolean;
}

export interface LetterKeyContext {
  /** The upper-case letters on offer. */
  offered: readonly string[];
  /** Whether a dialog (the Got it sheet or the letter column) is open. */
  dialogOpen: boolean;
  target: LetterKeyTarget | null;
}

export type LetterKeyAction = { set: string } | { clear: true };

const FIELD_TAGS = new Set(['INPUT', 'SELECT', 'TEXTAREA']);

function inField(target: LetterKeyTarget | null): boolean {
  if (!target) return false;
  if (target.isContentEditable) return true;
  return FIELD_TAGS.has((target.tagName ?? '').toUpperCase());
}

/**
 * What a keydown on the trip page does to the letter filter: a single offered
 * letter (either case) sets it, Escape clears it, and anything else, or any key
 * while a dialog is open, focus is in a field, a modifier is held or an IME is
 * composing, does nothing.
 */
export function letterKey(
  event: LetterKeyEvent,
  context: LetterKeyContext
): LetterKeyAction | null {
  if (context.dialogOpen || inField(context.target)) return null;
  if (event.ctrlKey || event.altKey || event.metaKey || event.isComposing) return null;
  if (event.key === 'Escape') return { clear: true };
  if (!/^[a-z]$/i.test(event.key)) return null;
  const letter = event.key.toUpperCase();
  return context.offered.includes(letter) ? { set: letter } : null;
}
