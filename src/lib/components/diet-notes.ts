// How diet notes (DESIGN §2.3, `dietNotes`) read: in full in the meal editor
// and on Overview, and as a short mark on the planner's chips. Notes only,
// never warnings.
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

/**
 * A chip's mark: "Ann: doesn’t suit, Bob: adaptable". Each eater once, in the
 * notes' order, saying doesn’t suit if any of their needs doesn’t.
 */
export function dietMarkText(notes: readonly Named[]): string {
  const worst = new Map<string, Named>();
  for (const note of notes) {
    const seen = worst.get(note.attendee.id);
    if (!seen) worst.set(note.attendee.id, note);
    else if (note.suitability === 'unsuitable')
      worst.set(note.attendee.id, { ...seen, suitability: 'unsuitable' });
  }
  return [...worst.values()]
    .map((note) => t(`plan.diet.${note.suitability}`, { name: note.attendee.name }))
    .join(t('plan.diet.separator'));
}
