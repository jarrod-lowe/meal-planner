/** The parts of a keydown event the key rule reads. */
export type LetterKeyEvent = Pick<KeyboardEvent, 'key' | 'ctrlKey' | 'altKey' | 'metaKey'> &
  Partial<Pick<KeyboardEvent, 'isComposing'>>;

/** The parts of the event's target the key rule reads, so it works without a DOM. */
export interface LetterKeyTarget {
  tagName?: string;
  /** An input's type; a missing or unknown one is text, as in the DOM. */
  type?: string;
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

/** Fields that take typing whatever their type: a select has its own type-ahead. */
const TYPING_TAGS = new Set(['SELECT', 'TEXTAREA']);
/** Input types that take no typing, so a letter there is still the page's. */
const UNTYPED_INPUTS = new Set([
  'radio',
  'checkbox',
  'button',
  'submit',
  'reset',
  'range',
  'color',
  'file',
  'image'
]);

/** Whether a key typed at `target` goes into it, as text or a select's type-ahead. */
function takesTyping(target: LetterKeyTarget | null): boolean {
  if (!target) return false;
  if (target.isContentEditable) return true;
  const tag = (target.tagName ?? '').toUpperCase();
  if (tag === 'INPUT') return !UNTYPED_INPUTS.has((target.type ?? '').toLowerCase());
  return TYPING_TAGS.has(tag);
}

/**
 * What a keydown on the trip page does to the letter filter: a single offered
 * letter (either case) sets it, Escape clears it, and anything else, or any key
 * while a dialog is open, focus is in a field that takes typing, a modifier
 * is held or an IME is composing, does nothing. A radio, checkbox or button
 * takes no typing, so a letter there still filters.
 */
export function letterKey(
  event: LetterKeyEvent,
  context: LetterKeyContext
): LetterKeyAction | null {
  if (context.dialogOpen || takesTyping(context.target)) return null;
  if (event.ctrlKey || event.altKey || event.metaKey || event.isComposing) return null;
  if (event.key === 'Escape') return { clear: true };
  if (!/^[a-z]$/i.test(event.key)) return null;
  const letter = event.key.toUpperCase();
  return context.offered.includes(letter) ? { set: letter } : null;
}
