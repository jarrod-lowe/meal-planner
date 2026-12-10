import { describe, expect, it } from 'vitest';
import { parseNote, type NoteBlock, type NoteItem } from './parse';
import { allNoteTickKeys, isTicked, itemText, noteTickKeys } from './ticks';

// The note's items in document order, nested ones included.
function items(blocks: readonly NoteBlock[]): NoteItem[] {
  return blocks.flatMap((b) =>
    b.type === 'list' ? b.items.flatMap((i) => [i, ...items(i.children)]) : []
  );
}

// The keys of a note's tick-box items, in document order.
function keys(note: string, scope = 'recipe'): string[] {
  return [...noteTickKeys(parseNote(note), scope).values()];
}

describe('itemText', () => {
  it('flattens the inline content and trims it', () => {
    const [item] = items(parseNote('- [ ]  fry *gently* in **`oil`**  ')) as [NoteItem];
    expect(itemText(item)).toBe('fry gently in oil');
  });

  it('joins lines with a space and leaves out nested lists', () => {
    const [item] = items(parseNote('- [ ] chop\n  finely\n  - [ ] onions')) as [NoteItem];
    expect(itemText(item)).toBe('chop finely');
  });
});

describe('noteTickKeys', () => {
  it('keys each tick-box item by scope, count and text', () => {
    expect(keys('- [ ] chop\n- plain\n- [x] fry')).toEqual([
      'note:recipe:0:chop',
      'note:recipe:0:fry'
    ]);
  });

  it('maps each tick-box item node to its key', () => {
    const blocks = parseNote('- [ ] chop\n- plain\n- [x] fry');
    const map = noteTickKeys(blocks, 'recipe');
    const [chop, plain, fry] = items(blocks) as [NoteItem, NoteItem, NoteItem];
    expect(map.get(chop)).toBe('note:recipe:0:chop');
    expect(map.has(plain)).toBe(false);
    expect(map.get(fry)).toBe('note:recipe:0:fry');
  });

  it('gives repeated texts different keys', () => {
    expect(keys('- [ ] stir\n- [ ] wait\n- [ ] stir')).toEqual([
      'note:recipe:0:stir',
      'note:recipe:0:wait',
      'note:recipe:1:stir'
    ]);
  });

  it('keeps keys stable when other lines change', () => {
    const before = keys('Method:\n1. [ ] chop\n2. [ ] fry\n3. [ ] serve');
    const after = keys('Method, for six:\n1. [ ] chop finely\n2. [ ] fry\n\nEnjoy!\n\n- [ ] serve');
    expect(after).toContain(before[1]);
    expect(after).toContain(before[2]);
  });

  it('keys nested tick-box items', () => {
    expect(keys('- [ ] mix\n  - [ ] flour\n- [ ] bake')).toEqual([
      'note:recipe:0:mix',
      'note:recipe:0:flour',
      'note:recipe:0:bake'
    ]);
  });

  it('keeps scopes apart', () => {
    const note = '- [ ] chop';
    const recipe = keys(note, 'recipe');
    const ann = keys(note, 'a1b2');
    const bob = keys(note, 'c3d4');
    expect(ann).toEqual(['note:a1b2:0:chop']);
    expect(new Set([...recipe, ...ann, ...bob]).size).toBe(3);
  });

  it('has no keys for a note without tick-boxes', () => {
    expect(keys('just text\n- a list')).toEqual([]);
    expect(keys('')).toEqual([]);
  });
});

describe('isTicked', () => {
  const blocks = parseNote('- [ ] chop\n- [x] fry');
  const map = noteTickKeys(blocks, 'recipe');
  const [chop, fry] = items(blocks) as [NoteItem, NoteItem];

  it('shows an unticked item as unticked until its key is stored', () => {
    expect(isTicked(chop, map.get(chop)!, new Set())).toBe(false);
    expect(isTicked(chop, map.get(chop)!, new Set(['note:recipe:0:chop']))).toBe(true);
  });

  it('shows an item written [x] as ticked until its key is stored', () => {
    expect(isTicked(fry, map.get(fry)!, new Set())).toBe(true);
    expect(isTicked(fry, map.get(fry)!, new Set(['note:recipe:0:fry']))).toBe(false);
  });

  it('ignores keys from other scopes', () => {
    expect(isTicked(chop, map.get(chop)!, new Set(['note:a1b2:0:chop']))).toBe(false);
  });
});

describe('allNoteTickKeys', () => {
  it('collects the tick-box keys of several notes, each in its own scope', () => {
    const all = allNoteTickKeys([
      { scope: 'recipe', text: '- [ ] chop\n- [x] fry' },
      { scope: 'a1b2', text: 'plain\n- [ ] chop' },
      { scope: 'c3d4', text: '' }
    ]);
    expect([...all].sort()).toEqual([
      'note:a1b2:0:chop',
      'note:recipe:0:chop',
      'note:recipe:0:fry'
    ]);
  });

  it('is empty with no notes, or none with tick-boxes', () => {
    expect(allNoteTickKeys([]).size).toBe(0);
    expect(allNoteTickKeys([{ scope: 'recipe', text: '- a list' }]).size).toBe(0);
  });
});
