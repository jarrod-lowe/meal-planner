// How diet notes (DESIGN §2.3, `dietNotes`) read: as a badge on a person icon,
// named by the notes' text, in the planner, on Overview, in the cooking view
// and in the meal editor (DIET_NOTE_BADGES.md, PERSON_EMBLEMS_MORE.md); the
// cooking view also lists them in full. Notes only, never warnings.
import { t } from '#lib/i18n/en.js';
import type { DietNote } from '#lib/model/diet.js';

type Named = DietNote<{ readonly id: string; readonly name: string }>;

/** "Ann (vegetarian): Lasagne doesn’t suit", or "… is adaptable, see notes". */
export function dietNoteText(note: Named, recipeName: string): string {
  return t(`dietNotes.${note.suitability}`, {
    name: note.attendee.name,
    need: t(`dietNotes.needs.${note.need}`),
    recipe: recipeName
  });
}

/** A diet note as a person icon shows it (DIET_NOTE_BADGES.md): its badge and its text. */
export interface IconNote {
  readonly suitability: DietNote['suitability'];
  readonly text: string;
}

/**
 * The worst of some notes' suitabilities: doesn’t suit if any doesn’t, else
 * adaptable; undefined with none. One badge shows it.
 */
export function worstSuitability(
  notes: readonly { readonly suitability: DietNote['suitability'] }[]
): DietNote['suitability'] | undefined {
  if (notes.length === 0) return undefined;
  return notes.some((note) => note.suitability === 'unsuitable') ? 'unsuitable' : 'adaptable';
}

/** Each attendee's notes, by attendee ID, as their icon shows them, in the notes' order. */
export function iconNotesByAttendee(
  notes: readonly Named[],
  recipeName: string
): Map<string, IconNote[]> {
  const byAttendee = new Map<string, IconNote[]>();
  for (const note of notes) {
    const icon = { suitability: note.suitability, text: dietNoteText(note, recipeName) };
    const seen = byAttendee.get(note.attendee.id);
    if (seen) seen.push(icon);
    else byAttendee.set(note.attendee.id, [icon]);
  }
  return byAttendee;
}

/** Notes' text as one accessible name: "Ann (vegetarian): Lasagne doesn’t suit; …". */
export function iconNotesLabel(notes: readonly IconNote[]): string {
  return notes.map((note) => note.text).join(t('dietNotes.separator'));
}
