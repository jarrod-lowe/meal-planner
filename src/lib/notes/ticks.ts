/**
 * The tick-boxes in a parsed note, for the cooking view. Each tick-box item
 * has a key, `note:<scope>:<n>:<item text>`, kept with the mealtime's
 * ingredient ticks in `cook-ticks.ts`. The scope is `recipe` or an attendee
 * ID, and `<n>` counts earlier tick-box items in the note with the same text,
 * so editing other lines keeps a tick.
 *
 * A stored key flips the written state: an item written `[x]` shows ticked
 * until the cook unticks it, and clearing the ticks puts it back as written.
 */
import { parseNote, type NoteBlock, type NoteInline, type NoteItem } from './parse';

/**
 * The key of each tick-box item in `blocks`, by item node, in document order.
 * Items without a tick-box have none. Look items up with the same tree that
 * was rendered, as the map is keyed by node.
 */
export function noteTickKeys(
  blocks: readonly NoteBlock[],
  scope: string
): ReadonlyMap<NoteItem, string> {
  const keys = new Map<NoteItem, string>();
  const counts = new Map<string, number>();

  function visit(nodes: readonly NoteBlock[]): void {
    for (const block of nodes) {
      if (block.type !== 'list') continue;
      for (const item of block.items) {
        if (item.checked !== null) {
          const text = itemText(item);
          const n = counts.get(text) ?? 0;
          counts.set(text, n + 1);
          keys.set(item, `note:${scope}:${n}:${text}`);
        }
        visit(item.children);
      }
    }
  }

  visit(blocks);
  return keys;
}

/**
 * Whether an item shows ticked: its written state, flipped if its key is
 * stored.
 */
export function isTicked(item: NoteItem, key: string, stored: ReadonlySet<string>): boolean {
  return (item.checked === true) !== stored.has(key);
}

/**
 * An item's own text, flattened to plain text on one line and trimmed. Nested
 * lists are left out, as their items are keyed on their own.
 */
export function itemText(item: NoteItem): string {
  const parts: string[] = [];
  for (const block of item.children) {
    if (block.type === 'paragraph') parts.push(inlineText(block.children));
    else if (block.type === 'source') parts.push(block.text);
  }
  return parts.join(' ').replace(/\s+/g, ' ').trim();
}

function inlineText(inlines: readonly NoteInline[]): string {
  return inlines
    .map((inline) => {
      switch (inline.type) {
        case 'text':
        case 'code':
        case 'source':
          return inline.text;
        case 'break':
          return ' ';
        case 'emphasis':
        case 'strong':
          return inlineText(inline.children);
      }
    })
    .join('');
}

/**
 * The keys of every tick-box item in several notes, each parsed and keyed in
 * its own scope. The cooking view uses it to tell which stored keys still
 * belong to a note shown.
 */
export function allNoteTickKeys(
  notes: readonly { scope: string; text: string }[]
): ReadonlySet<string> {
  const all = new Set<string>();
  for (const { scope, text } of notes) {
    for (const key of noteTickKeys(parseNote(text), scope).values()) all.add(key);
  }
  return all;
}
