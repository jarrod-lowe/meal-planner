import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import { parseNote, type NoteBlock, type NoteInline, type NoteItem } from './parse';

const text = (t: string): NoteInline => ({ type: 'text', text: t });
const br: NoteInline = { type: 'break' };
const para = (...children: NoteInline[]): NoteBlock => ({ type: 'paragraph', children });

describe('parseNote', () => {
  it('reads an empty or blank note as no blocks', () => {
    expect(parseNote('')).toEqual([]);
    expect(parseNote('   ')).toEqual([]);
    expect(parseNote('\n\n  \t\n')).toEqual([]);
  });

  it('reads plain text as a paragraph', () => {
    expect(parseNote('hates mushrooms')).toEqual([para(text('hates mushrooms'))]);
  });

  it('keeps single line breaks', () => {
    expect(parseNote('one\ntwo\nthree')).toEqual([
      para(text('one'), br, text('two'), br, text('three'))
    ]);
  });

  it('keeps hard line breaks as one break', () => {
    expect(parseNote('one  \ntwo')).toEqual([para(text('one'), br, text('two'))]);
    expect(parseNote('one\\\ntwo')).toEqual([para(text('one'), br, text('two'))]);
  });

  it('splits paragraphs at blank lines', () => {
    expect(parseNote('one\n\ntwo')).toEqual([para(text('one')), para(text('two'))]);
  });

  it('keeps line breaks inside emphasis', () => {
    expect(parseNote('*a\nb*')).toEqual([
      para({ type: 'emphasis', children: [text('a'), br, text('b')] })
    ]);
  });

  it('reads emphasis, strong emphasis and inline code', () => {
    expect(parseNote('*soft* and **firm** with `salt`')).toEqual([
      para(
        { type: 'emphasis', children: [text('soft')] },
        text(' and '),
        { type: 'strong', children: [text('firm')] },
        text(' with '),
        { type: 'code', text: 'salt' }
      )
    ]);
    expect(parseNote('_soft_ __firm__')).toEqual([
      para({ type: 'emphasis', children: [text('soft')] }, text(' '), {
        type: 'strong',
        children: [text('firm')]
      })
    ]);
  });

  it('nests emphasis inside strong emphasis', () => {
    expect(parseNote('**very *hot***')).toEqual([
      para({
        type: 'strong',
        children: [text('very '), { type: 'emphasis', children: [text('hot')] }]
      })
    ]);
  });

  it('reads a bulleted list', () => {
    expect(parseNote('- one\n- two')).toEqual([
      {
        type: 'list',
        ordered: false,
        items: [
          { type: 'item', checked: null, children: [para(text('one'))] },
          { type: 'item', checked: null, children: [para(text('two'))] }
        ]
      }
    ]);
  });

  it('reads a numbered list with its start', () => {
    expect(parseNote('1. one\n2. two')).toEqual([
      {
        type: 'list',
        ordered: true,
        start: 1,
        items: [
          { type: 'item', checked: null, children: [para(text('one'))] },
          { type: 'item', checked: null, children: [para(text('two'))] }
        ]
      }
    ]);
    expect(parseNote('3. three\n4. four')).toEqual([
      expect.objectContaining({ type: 'list', ordered: true, start: 3 })
    ]);
  });

  it('reads nested lists', () => {
    expect(parseNote('1. mix\n   - flour\n   - water\n2. bake')).toEqual([
      {
        type: 'list',
        ordered: true,
        start: 1,
        items: [
          {
            type: 'item',
            checked: null,
            children: [
              para(text('mix')),
              {
                type: 'list',
                ordered: false,
                items: [
                  { type: 'item', checked: null, children: [para(text('flour'))] },
                  { type: 'item', checked: null, children: [para(text('water'))] }
                ]
              }
            ]
          },
          { type: 'item', checked: null, children: [para(text('bake'))] }
        ]
      }
    ]);
  });

  it('reads tick-boxes unticked and ticked', () => {
    const [list] = parseNote('- [ ] one\n- [x] two\n- [X] three\n- four');
    expect(list).toMatchObject({ type: 'list' });
    const items = (list as { items: readonly NoteItem[] }).items;
    expect(items.map((i) => i.checked)).toEqual([false, true, true, null]);
    expect(items[0]?.children).toEqual([para(text('one'))]);
  });

  it('reads tick-boxes in a numbered list', () => {
    const [list] = parseNote('1. [ ] chop\n2. [x] fry');
    expect(list).toMatchObject({ type: 'list', ordered: true, start: 1 });
    const items = (list as { items: readonly NoteItem[] }).items;
    expect(items.map((i) => i.checked)).toEqual([false, true]);
  });

  it('shows a paragraph then a list after a single line break', () => {
    expect(parseNote('Method:\n- [ ] chop')).toEqual([
      para(text('Method:')),
      {
        type: 'list',
        ordered: false,
        items: [{ type: 'item', checked: false, children: [para(text('chop'))] }]
      }
    ]);
  });

  describe('everything else is source text', () => {
    const blockCases: [string, string][] = [
      ['an HTML block', '<script>alert(1)</script>'],
      ['an HTML block with attributes', '<div onclick="x()">hi</div>'],
      ['an ATX heading', '# Title'],
      ['a setext heading', 'Title\n==='],
      ['a block quote', '> quoted\n> more'],
      ['a fenced code block', '```js\nalert(1)\n```'],
      ['an indented code block', '    code here'],
      ['a thematic break', '---'],
      ['a definition', '[a]: https://example.com']
    ];

    it.each(blockCases)('shows %s as typed', (_, input) => {
      expect(parseNote(input)).toEqual([{ type: 'source', text: input }]);
    });

    const inlineCases: [string, string][] = [
      ['inline HTML', '<img src=x onerror=alert(1)>'],
      ['a link', '[click](javascript:alert(1))'],
      ['an autolink', '<https://example.com>'],
      ['an image', '![alt](https://example.com/x.png)']
    ];

    it.each(inlineCases)('shows %s as typed', (_, input) => {
      const note = `before ${input} after`;
      expect(parseNote(note)).toEqual([
        para(text('before '), { type: 'source', text: input }, text(' after'))
      ]);
    });

    it('shows a reference link and its definition as typed', () => {
      expect(parseNote('see [a][b]\n\n[b]: https://example.com')).toEqual([
        para(text('see '), { type: 'source', text: '[a][b]' }),
        { type: 'source', text: '[b]: https://example.com' }
      ]);
    });

    it('leaves brackets with no definition as text', () => {
      expect(parseNote('[a][b]')).toEqual([para(text('[a][b]'))]);
    });

    it('shows a source block between allowed blocks', () => {
      expect(parseNote('one\n\n# two\n\nthree')).toEqual([
        para(text('one')),
        { type: 'source', text: '# two' },
        para(text('three'))
      ]);
    });

    it('shows a heading inside a list item as typed', () => {
      expect(parseNote('- # big')).toEqual([
        {
          type: 'list',
          ordered: false,
          items: [{ type: 'item', checked: null, children: [{ type: 'source', text: '# big' }] }]
        }
      ]);
    });

    it('shows a table as the text typed', () => {
      // Tables aren't parsed at all, so they stay as plain lines.
      expect(parseNote('| a | b |\n|---|---|\n| 1 | 2 |')).toEqual([
        para(text('| a | b |'), br, text('|---|---|'), br, text('| 1 | 2 |'))
      ]);
    });
  });

  describe('properties', () => {
    const blockTypes = new Set(['paragraph', 'list', 'source']);
    const inlineTypes = new Set(['text', 'emphasis', 'strong', 'code', 'break', 'source']);

    // Checks every node is allowed, and every source text is in the input.
    function check(blocks: readonly NoteBlock[], input: string): void {
      for (const block of blocks) {
        expect(blockTypes).toContain(block.type);
        if (block.type === 'source') expect(input).toContain(block.text);
        if (block.type === 'paragraph') checkInlines(block.children, input);
        if (block.type === 'list') {
          for (const item of block.items) {
            expect(item.type).toBe('item');
            expect([true, false, null]).toContain(item.checked);
            check(item.children, input);
          }
        }
      }
    }

    function checkInlines(inlines: readonly NoteInline[], input: string): void {
      for (const inline of inlines) {
        expect(inlineTypes).toContain(inline.type);
        if (inline.type === 'source') expect(input).toContain(inline.text);
        if (inline.type === 'emphasis' || inline.type === 'strong') {
          checkInlines(inline.children, input);
        }
      }
    }

    const markdownish = fc.string({
      unit: fc.constantFrom(
        ...'ab \n\t*_`#>-+[]()!<>/=:|\\&;1.xX~"\''.split(''),
        '- [ ] ',
        '- [x] ',
        '1. ',
        '```',
        '<script>',
        '](javascript:x)',
        '    '
      ),
      maxLength: 60
    });

    it('keeps to allowed nodes and the typed text', () => {
      fc.assert(
        fc.property(fc.oneof(markdownish, fc.string()), (input) => {
          check(parseNote(input), input);
        }),
        { numRuns: 500 }
      );
    });
  });
});
