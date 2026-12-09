import { render } from '@testing-library/svelte';
import { flushSync } from 'svelte';
import { describe, expect, it } from 'vitest';
import HighlightProbe from '#lib/test/HighlightProbe.svelte';
import type { Highlight } from './highlight.svelte.js';

function probe(provide: boolean): Highlight | undefined {
  let read: Highlight | undefined;
  render(HighlightProbe, {
    provide,
    onread: (highlight: Highlight | undefined) => {
      read = highlight;
    }
  });
  return read;
}

describe('highlight context', () => {
  it('reads as undefined without a provider', () => {
    expect(probe(false)).toBeUndefined();
  });

  it('starts with no one highlighted', () => {
    expect(probe(true)?.id).toBeNull();
  });

  describe('selection and hover', () => {
    const A = '0190a0b0-0000-7000-8000-0000000000a1';
    const B = '0190a0b0-0000-7000-8000-0000000000a2';

    function provided(): Highlight {
      const highlight = probe(true);
      if (!highlight) throw new Error('no highlight context');
      return highlight;
    }

    it('shows a selected ID to readers', () => {
      const highlight = provided();

      highlight.select(A);
      flushSync();
      expect(highlight.selected).toBe(A);
      expect(highlight.id).toBe(A);
    });

    it('clears the selection on toggling the selected ID', () => {
      const highlight = provided();

      highlight.toggle(A);
      flushSync();
      expect(highlight.id).toBe(A);

      highlight.toggle(A);
      flushSync();
      expect(highlight.selected).toBeNull();
      expect(highlight.id).toBeNull();
    });

    it('switches the selection on toggling another ID', () => {
      const highlight = provided();

      highlight.select(A);
      highlight.toggle(B);
      flushSync();
      expect(highlight.id).toBe(B);
    });

    it('clears the selection', () => {
      const highlight = provided();

      highlight.select(A);
      highlight.clearSelection();
      flushSync();
      expect(highlight.id).toBeNull();
    });

    it('shows a hover over the selection, and the selection again once unhovered', () => {
      const highlight = provided();

      highlight.select(A);
      highlight.hover(B);
      flushSync();
      expect(highlight.hovered).toBe(B);
      expect(highlight.id).toBe(B);

      highlight.unhover();
      flushSync();
      expect(highlight.hovered).toBeNull();
      expect(highlight.id).toBe(A);
    });

    it('shows a hover with no selection, and no one once unhovered', () => {
      const highlight = provided();

      highlight.hover(B);
      flushSync();
      expect(highlight.id).toBe(B);

      highlight.unhover();
      flushSync();
      expect(highlight.id).toBeNull();
    });
  });
});
