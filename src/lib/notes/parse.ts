/**
 * Notes as a small, safe subset of markdown. A note is parsed into its own
 * tree of plain data, for a component to render, so every piece of text goes
 * through the renderer's escaping: no markup is ever produced as a string.
 *
 * Allowed: paragraphs, line breaks, bulleted and numbered lists, list items
 * with or without a tick-box, emphasis, strong emphasis and inline code.
 * Anything else, such as HTML, a link or a heading, becomes `source`: the
 * text exactly as typed, newlines included, so nothing is lost or hidden.
 *
 * Unlike CommonMark, a single line break inside a paragraph is kept.
 */
import { fromMarkdown } from 'mdast-util-from-markdown';
import { gfmTaskListItemFromMarkdown } from 'mdast-util-gfm-task-list-item';
import { gfmTaskListItem } from 'micromark-extension-gfm-task-list-item';

/** Text exactly as typed, for anything the subset doesn't allow. */
export interface NoteSource {
  readonly type: 'source';
  /** The typed text, which may span lines. */
  readonly text: string;
}

/** A paragraph of inline content. */
export interface NoteParagraph {
  readonly type: 'paragraph';
  readonly children: readonly NoteInline[];
}

/** A bulleted list. */
export interface NoteBulletList {
  readonly type: 'list';
  readonly ordered: false;
  readonly items: readonly NoteItem[];
}

/** A numbered list, counting from `start`. */
export interface NoteNumberedList {
  readonly type: 'list';
  readonly ordered: true;
  readonly start: number;
  readonly items: readonly NoteItem[];
}

/** A list. */
export type NoteList = NoteBulletList | NoteNumberedList;

/** One item of a list. */
export interface NoteItem {
  readonly type: 'item';
  /** Whether the tick-box is written ticked; `null` when there's none. */
  readonly checked: boolean | null;
  /** The item's content, which may include a nested list. */
  readonly children: readonly NoteBlock[];
}

/** A block: a paragraph, a list or source text. */
export type NoteBlock = NoteParagraph | NoteList | NoteSource;

/** Plain text, with no line breaks. */
export interface NoteText {
  readonly type: 'text';
  readonly text: string;
}

/** Emphasis, usually italic. */
export interface NoteEmphasis {
  readonly type: 'emphasis';
  readonly children: readonly NoteInline[];
}

/** Strong emphasis, usually bold. */
export interface NoteStrong {
  readonly type: 'strong';
  readonly children: readonly NoteInline[];
}

/** Inline code. */
export interface NoteCode {
  readonly type: 'code';
  readonly text: string;
}

/** A line break. */
export interface NoteBreak {
  readonly type: 'break';
}

/** Inline content. */
export type NoteInline = NoteText | NoteEmphasis | NoteStrong | NoteCode | NoteBreak | NoteSource;

type MdRoot = ReturnType<typeof fromMarkdown>;
type MdNode = MdRoot['children'][number];
type MdPosition = { start: { offset?: number }; end: { offset?: number } };

/**
 * Parses a note into blocks. A blank note has none.
 */
export function parseNote(text: string): NoteBlock[] {
  if (text.trim() === '') return [];
  const root = fromMarkdown(text, {
    extensions: [gfmTaskListItem()],
    mdastExtensions: [gfmTaskListItemFromMarkdown()]
  });

  // The typed text of a node, or undefined if it has no offsets.
  function source(node: { position?: MdPosition }): NoteSource | undefined {
    const start = node.position?.start.offset;
    const end = node.position?.end.offset;
    if (start === undefined || end === undefined) return undefined;
    return { type: 'source', text: text.slice(start, end) };
  }

  function blocks(nodes: readonly MdNode[]): NoteBlock[] {
    return nodes.flatMap((node): NoteBlock[] => {
      switch (node.type) {
        case 'paragraph':
          return [{ type: 'paragraph', children: inlines(node.children) }];
        case 'list': {
          const items = node.children.map((item): NoteItem => ({
            type: 'item',
            checked: item.checked ?? null,
            children: blocks(item.children)
          }));
          return [
            node.ordered
              ? { type: 'list', ordered: true, start: node.start ?? 1, items }
              : { type: 'list', ordered: false, items }
          ];
        }
        default: {
          const typed = source(node);
          return typed ? [typed] : [];
        }
      }
    });
  }

  function inlines(nodes: readonly MdNode[]): NoteInline[] {
    return nodes.flatMap((node): NoteInline[] => {
      switch (node.type) {
        case 'text':
          return lines(node.value);
        case 'emphasis':
          return [{ type: 'emphasis', children: inlines(node.children) }];
        case 'strong':
          return [{ type: 'strong', children: inlines(node.children) }];
        case 'inlineCode':
          return [{ type: 'code', text: node.value }];
        case 'break':
          return [{ type: 'break' }];
        default: {
          const typed = source(node);
          return typed ? [typed] : [];
        }
      }
    });
  }

  return blocks(root.children);
}

// Splits text at its soft line breaks, which CommonMark would join.
function lines(value: string): NoteInline[] {
  return value.split('\n').flatMap((line, i): NoteInline[] => {
    const parts: NoteInline[] = i > 0 ? [{ type: 'break' }] : [];
    if (line !== '') parts.push({ type: 'text', text: line });
    return parts;
  });
}
