import { cleanup, render, screen } from '@testing-library/svelte';
import userEvent from '@testing-library/user-event';
import fc from 'fast-check';
import { describe, expect, it, vi } from 'vitest';
import NoteText from './NoteText.svelte';

const ALLOWED_TAGS = new Set([
  'DIV',
  'SPAN',
  'P',
  'UL',
  'OL',
  'LI',
  'EM',
  'STRONG',
  'CODE',
  'BR',
  'LABEL',
  'INPUT'
]);

// Every element the note rendered, the wrapper included.
function elements(container: HTMLElement): Element[] {
  return [...container.querySelectorAll('*')];
}

// The problems with the rendered DOM: tags or attributes outside the allowlist.
function problems(container: HTMLElement): string[] {
  const found: string[] = [];
  for (const el of elements(container)) {
    if (!ALLOWED_TAGS.has(el.tagName)) found.push(`tag ${el.tagName}`);
    for (const attr of el.attributes) {
      const name = attr.name.toLowerCase();
      if (['href', 'src', 'srcset', 'style'].includes(name) || name.startsWith('on')) {
        found.push(`attribute ${name} on ${el.tagName}`);
      }
    }
    if (el.tagName === 'INPUT' && el.getAttribute('type') !== 'checkbox') {
      found.push(`input type ${el.getAttribute('type')}`);
    }
  }
  return found;
}

function show(text: string) {
  return render(NoteText, { text });
}

describe('NoteText', () => {
  it('renders plain text in a paragraph inside a styleable wrapper', () => {
    const { container } = show('hates mushrooms');

    const wrapper = container.querySelector('.note-text');
    expect(wrapper).not.toBeNull();
    expect(wrapper?.querySelector('p')?.textContent).toBe('hates mushrooms');
  });

  it('renders nothing but the wrapper for a blank note', () => {
    const { container } = show('  \n ');

    expect(container.querySelector('.note-text')?.children.length).toBe(0);
  });

  it('keeps single line breaks as <br>', () => {
    const { container } = show('one\ntwo\nthree');

    const p = container.querySelector('p');
    expect(p?.querySelectorAll('br').length).toBe(2);
    expect(p?.textContent).toBe('onetwothree');
  });

  it('renders bulleted and nested lists', () => {
    const { container } = show('- one\n- two\n  - inner');

    const outer = container.querySelector('.note-text > ul');
    expect(outer).not.toBeNull();
    expect(outer?.querySelectorAll(':scope > li').length).toBe(2);
    expect(outer?.querySelector('li ul li')?.textContent).toBe('inner');
  });

  it('renders numbered lists, setting start only when it is not 1', () => {
    const { container } = show('1. a\n2. b\n\nText\n\n3. c\n4. d');

    const [first, second, ...more] = container.querySelectorAll('ol');
    expect(more).toEqual([]);
    expect(first?.hasAttribute('start')).toBe(false);
    expect(second?.getAttribute('start')).toBe('3');
    expect(second?.querySelectorAll('li').length).toBe(2);
  });

  it('renders emphasis, strong emphasis and inline code', () => {
    const { container } = show('*soft* and **hard** with `code`');

    expect(container.querySelector('em')?.textContent).toBe('soft');
    expect(container.querySelector('strong')?.textContent).toBe('hard');
    expect(container.querySelector('code')?.textContent).toBe('code');
  });

  it('shows other markdown as the text typed, keeping its line breaks', () => {
    const { container } = show('# Heading\n\n```\nline one\nline two\n```');

    expect(container.querySelector('h1')).toBeNull();
    expect(container.querySelector('pre')).toBeNull();
    expect(container.textContent).toContain('# Heading');
    expect(container.textContent).toContain('```\nline one\nline two\n```');
  });

  describe('with unsafe input', () => {
    const corpus: { input: string; visible?: string; absent: string }[] = [
      { input: '<script>alert(1)</script>', absent: 'script' },
      { input: '<img src=x onerror=alert(1)>', absent: 'img' },
      { input: '[x](javascript:alert(1))', absent: 'a' },
      { input: '<a href="javascript:alert(1)">x</a>', absent: 'a' },
      { input: '&lt;b&gt;bold&lt;/b&gt;', visible: '<b>bold</b>', absent: 'b' },
      { input: '<svg onload=alert(1)>', absent: 'svg' },
      { input: '<https://example.com>', absent: 'a' },
      { input: '![i](x)', absent: 'img' },
      { input: 'Text with <b onclick="alert(1)">inline html</b> in it', absent: 'b' },
      { input: '- [ ] <img src=x onerror=alert(1)>', absent: 'img' }
    ];

    it.each(corpus)('shows $input as text', ({ input, visible, absent }) => {
      const { container } = show(input);

      expect(container.querySelector(absent)).toBeNull();
      expect(problems(container)).toEqual([]);
      expect(container.textContent).toContain(visible ?? input.replace(/^- \[ \] /, ''));
    });
  });

  it('renders only allowed tags and attributes for any input', () => {
    const markdownish = fc
      .array(
        fc.oneof(
          fc.constantFrom(
            '- ',
            '* ',
            '1. ',
            '3) ',
            '- [ ] ',
            '- [x] ',
            '  ',
            '\n',
            '\n\n',
            '*',
            '**',
            '_',
            '`',
            '```',
            '#',
            '>',
            '<',
            '>',
            '<img src=x onerror=alert(1)>',
            '<script>',
            '</script>',
            '[a](javascript:alert(1))',
            '![i](x)',
            '<https://x.test>',
            '&lt;',
            '&#60;',
            '|a|b|\n|-|-|',
            '\\'
          ),
          fc.string({ maxLength: 8 })
        ),
        { maxLength: 20 }
      )
      .map((parts) => parts.join(''));

    fc.assert(
      fc.property(fc.oneof(fc.string(), markdownish), (input) => {
        const { container } = render(NoteText, { text: input });
        try {
          expect(problems(container)).toEqual([]);
        } finally {
          cleanup();
        }
      }),
      { numRuns: 200 }
    );
  });

  describe('tick-boxes', () => {
    const note = '1. [ ] Chop *onions*\n2. [x] Fry\n3. Rest';

    function live(stored: ReadonlySet<string> = new Set()) {
      const toggle = vi.fn();
      render(NoteText, { text: note, ticks: { scope: 'recipe', stored, toggle } });
      return { toggle, user: userEvent.setup() };
    }

    it('are named by their item text, and only on tick-box items', () => {
      live();

      expect(screen.getAllByRole('checkbox').length).toBe(2);
      expect(screen.getByRole('checkbox', { name: 'Chop onions' })).toBeTruthy();
      expect(screen.getByRole('checkbox', { name: 'Fry' })).toBeTruthy();
    });

    it('show the written state with nothing stored', () => {
      live();

      const chop = screen.getByRole<HTMLInputElement>('checkbox', { name: 'Chop onions' });
      const fry = screen.getByRole<HTMLInputElement>('checkbox', { name: 'Fry' });
      expect(chop.checked).toBe(false);
      expect(chop.disabled).toBe(false);
      expect(fry.checked).toBe(true);
      expect(fry.closest('li')?.classList.contains('ticked')).toBe(true);
    });

    it('show a stored key as flipping the written state', () => {
      live(new Set(['note:recipe:0:Fry', 'note:recipe:0:Chop onions']));

      const chop = screen.getByRole<HTMLInputElement>('checkbox', { name: 'Chop onions' });
      const fry = screen.getByRole<HTMLInputElement>('checkbox', { name: 'Fry' });
      expect(chop.checked).toBe(true);
      expect(chop.closest('li')?.classList.contains('ticked')).toBe(true);
      expect(fry.checked).toBe(false);
      expect(fry.closest('li')?.classList.contains('ticked')).toBe(false);
    });

    it('toggle by click on the item text, with its key', async () => {
      const { toggle, user } = live();

      await user.click(screen.getByText('Fry'));

      expect(toggle).toHaveBeenCalledExactlyOnceWith('note:recipe:0:Fry');
    });

    it('toggle by keyboard', async () => {
      const { toggle, user } = live();

      await user.tab();
      expect(document.activeElement).toBe(screen.getByRole('checkbox', { name: 'Chop onions' }));
      await user.keyboard(' ');

      expect(toggle).toHaveBeenCalledExactlyOnceWith('note:recipe:0:Chop onions');
    });

    it('key nested items and repeated texts separately', async () => {
      const toggle = vi.fn();
      render(NoteText, {
        text: '- [ ] Stir\n  - [ ] Stir',
        ticks: { scope: 'a1', stored: new Set<string>(), toggle }
      });
      const user = userEvent.setup();

      const [outer, inner, ...more] = screen.getAllByRole('checkbox', { name: 'Stir' });
      expect(outer).toBeDefined();
      expect(more).toEqual([]);
      await user.click(inner!);

      expect(toggle).toHaveBeenCalledExactlyOnceWith('note:a1:1:Stir');
    });

    it('are disabled, showing the written state, without ticks', () => {
      show(note);

      const chop = screen.getByRole<HTMLInputElement>('checkbox', { name: 'Chop onions' });
      const fry = screen.getByRole<HTMLInputElement>('checkbox', { name: 'Fry' });
      expect(chop.disabled).toBe(true);
      expect(chop.checked).toBe(false);
      expect(fry.disabled).toBe(true);
      expect(fry.checked).toBe(true);
    });
  });
});
