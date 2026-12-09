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

  it('shows readers an ID once set, and null once cleared', () => {
    const highlight = probe(true);
    if (!highlight) throw new Error('no highlight context');

    highlight.set('0190a0b0-0000-7000-8000-0000000000a1');
    flushSync();
    expect(highlight.id).toBe('0190a0b0-0000-7000-8000-0000000000a1');

    highlight.clear();
    flushSync();
    expect(highlight.id).toBeNull();
  });
});
