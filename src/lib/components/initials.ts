// An attendee's initials and person colour (PERSON_INITIALS.md, Decisions).
// Initials are custom if set, else automatic: the first letter or digit of the
// first and last words that have one, ignoring bracketed notes such as
// "(kid)". Custom initials are 1–2 letters or
// digits in any script, checked the same way as the Go backend.

const letterOrDigit = /[\p{L}\p{N}]/u;
const customInitials = /^[\p{L}\p{N}]{1,2}$/u;
/** A bracketed note in a name, like "(kid)" or "[guest]": not part of the initials. */
const bracketed = /\([^)]*\)|\[[^\]]*\]/gu;

/** The number of person colours in theme.css (`--color-person-1` to `-8`). */
export const personColours = 8;

/** The initials an attendee's icon shows: custom ones in upper case, else automatic ones. */
export function initialsOf(attendee: { name: string; initials?: string }): string {
  const custom = attendee.initials?.trim();
  if (custom) return custom.toUpperCase();

  const words = attendee.name
    .replace(bracketed, ' ')
    .split(/\s+/u)
    .filter((word) => letterOrDigit.test(word));
  const first = words[0];
  const last = words.at(-1);
  if (first === undefined || last === undefined) return '?';
  const initial = (word: string) => letterOrDigit.exec(word)?.[0] ?? '';
  const initials = words.length === 1 ? initial(first) : initial(first) + initial(last);
  return initials.toUpperCase();
}

/** The `people.*` message for bad initials. */
export type InitialsError = 'initialsInvalid';

/** Typed initials, trimmed: `undefined` if blank (automatic), or an error key. */
export function normaliseInitials(
  text: string
): { value: string | undefined } | { error: InitialsError } {
  const trimmed = text.trim();
  if (!trimmed) return { value: undefined };
  return customInitials.test(trimmed) ? { value: trimmed } : { error: 'initialsInvalid' };
}

/** The person colour, 1–8, for an attendee at this index in the holiday's attendee order. */
export function personColour(index: number): number {
  return (((index % personColours) + personColours) % personColours) + 1;
}
