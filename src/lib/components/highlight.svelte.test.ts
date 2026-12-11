import { render } from '@testing-library/svelte';
import { flushSync } from 'svelte';
import { describe, expect, it } from 'vitest';
import HighlightProbe from '#lib/test/HighlightProbe.svelte';
import {
  cookTarget,
  HELP_YOURSELF,
  matchesTarget,
  NO_COOK,
  personTarget,
  sameTarget,
  type Highlight,
  type HighlightTarget
} from './highlight.svelte.js';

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

const A = '0190a0b0-0000-7000-8000-0000000000a1';
const B = '0190a0b0-0000-7000-8000-0000000000a2';
const C = '0190a0b0-0000-7000-8000-0000000000a3';

describe('highlight context', () => {
  it('reads as undefined without a provider', () => {
    expect(probe(false)).toBeUndefined();
  });

  it('starts with nothing highlighted', () => {
    const highlight = probe(true);
    expect(highlight?.shown).toBeNull();
    expect(highlight?.ringed).toBeNull();
  });

  describe('selection and hover', () => {
    function provided(): Highlight {
      const highlight = probe(true);
      if (!highlight) throw new Error('no highlight context');
      return highlight;
    }

    it('shows a selected person to readers', () => {
      const highlight = provided();

      highlight.select(personTarget(A));
      flushSync();
      expect(highlight.selected).toEqual(personTarget(A));
      expect(highlight.shown).toEqual(personTarget(A));
    });

    it.each<[string, HighlightTarget]>([
      ['a cook', cookTarget(A)],
      ['help yourself', HELP_YOURSELF],
      ['no cook', NO_COOK]
    ])('shows %s when selected', (_, target) => {
      const highlight = provided();

      highlight.select(target);
      flushSync();
      expect(highlight.selected).toEqual(target);
      expect(highlight.shown).toEqual(target);
    });

    it('replaces a selected person with a cook, and the reverse', () => {
      const highlight = provided();

      highlight.select(personTarget(A));
      highlight.toggle(cookTarget(A));
      flushSync();
      expect(highlight.shown).toEqual(cookTarget(A));

      highlight.toggle(personTarget(B));
      flushSync();
      expect(highlight.shown).toEqual(personTarget(B));

      highlight.toggle(HELP_YOURSELF);
      flushSync();
      expect(highlight.shown).toEqual(HELP_YOURSELF);

      highlight.toggle(NO_COOK);
      flushSync();
      expect(highlight.shown).toEqual(NO_COOK);

      highlight.toggle(cookTarget(B));
      flushSync();
      expect(highlight.shown).toEqual(cookTarget(B));

      highlight.select(NO_COOK);
      highlight.toggle(personTarget(C));
      flushSync();
      expect(highlight.shown).toEqual(personTarget(C));
    });

    it('clears the selection on toggling the selected person', () => {
      const highlight = provided();

      highlight.toggle(personTarget(A));
      flushSync();
      expect(highlight.shown).toEqual(personTarget(A));

      highlight.toggle(personTarget(A));
      flushSync();
      expect(highlight.selected).toBeNull();
      expect(highlight.shown).toBeNull();
    });

    it.each<[string, () => HighlightTarget]>([
      ['a cook', () => cookTarget(A)],
      ['help yourself', () => ({ kind: 'helpYourself' })],
      ['no cook', () => ({ kind: 'noCook' })]
    ])('clears the selection on toggling %s, compared by value', (_, target) => {
      const highlight = provided();

      highlight.toggle(target());
      highlight.toggle(target());
      flushSync();
      expect(highlight.selected).toBeNull();
    });

    it('switches the selection on toggling another person', () => {
      const highlight = provided();

      highlight.select(personTarget(A));
      highlight.toggle(personTarget(B));
      flushSync();
      expect(highlight.shown).toEqual(personTarget(B));
    });

    it('clears the selection', () => {
      const highlight = provided();

      highlight.select(cookTarget(A));
      highlight.clearSelection();
      flushSync();
      expect(highlight.shown).toBeNull();
    });

    it('shows a hover over the selection, and the selection again once unhovered', () => {
      const highlight = provided();

      highlight.select(cookTarget(A));
      highlight.hover(personTarget(B));
      flushSync();
      expect(highlight.hovered).toEqual(personTarget(B));
      expect(highlight.shown).toEqual(personTarget(B));

      highlight.unhover();
      flushSync();
      expect(highlight.hovered).toBeNull();
      expect(highlight.shown).toEqual(cookTarget(A));
    });

    it('shows a hover with no selection, and nothing once unhovered', () => {
      const highlight = provided();

      highlight.hover(personTarget(B));
      flushSync();
      expect(highlight.shown).toEqual(personTarget(B));

      highlight.unhover();
      flushSync();
      expect(highlight.shown).toBeNull();
    });

    it('rings only a person target’s attendee', () => {
      const highlight = provided();

      highlight.select(personTarget(A));
      flushSync();
      expect(highlight.ringed).toBe(A);

      highlight.select(cookTarget(A));
      flushSync();
      expect(highlight.ringed).toBeNull();

      highlight.select(HELP_YOURSELF);
      flushSync();
      expect(highlight.ringed).toBeNull();

      highlight.select(NO_COOK);
      flushSync();
      expect(highlight.ringed).toBeNull();

      highlight.hover(personTarget(B));
      flushSync();
      expect(highlight.ringed).toBe(B);
    });

    it('fades a chip that doesn’t match the shown target, and none with nothing shown', () => {
      const highlight = provided();
      const chip = { eaters: [eater(A)], cooks: [eater(B)], helpYourself: false };

      expect(highlight.fades(chip)).toBe(false);

      highlight.select(personTarget(A));
      flushSync();
      expect(highlight.fades(chip)).toBe(false);

      highlight.select(cookTarget(A));
      flushSync();
      expect(highlight.fades(chip)).toBe(true);

      highlight.hover(cookTarget(B));
      flushSync();
      expect(highlight.fades(chip)).toBe(false);
    });
  });
});

function eater(id: string) {
  return { attendee: { id } };
}

describe('sameTarget', () => {
  it('compares targets by value', () => {
    expect(sameTarget(personTarget(A), personTarget(A))).toBe(true);
    expect(sameTarget(personTarget(A), personTarget(B))).toBe(false);
    expect(sameTarget(personTarget(A), cookTarget(A))).toBe(false);
    expect(sameTarget(cookTarget(A), { kind: 'cook', id: A })).toBe(true);
    expect(sameTarget(HELP_YOURSELF, { kind: 'helpYourself' })).toBe(true);
    expect(sameTarget(HELP_YOURSELF, null)).toBe(false);
    expect(sameTarget(NO_COOK, { kind: 'noCook' })).toBe(true);
    expect(sameTarget(NO_COOK, HELP_YOURSELF)).toBe(false);
    expect(sameTarget(HELP_YOURSELF, NO_COOK)).toBe(false);
    expect(sameTarget(NO_COOK, cookTarget(A))).toBe(false);
    expect(sameTarget(NO_COOK, null)).toBe(false);
    expect(sameTarget(null, null)).toBe(true);
  });
});

describe('matchesTarget', () => {
  const chip = {
    eaters: [eater(A), eater(B)],
    cooks: [eater(C)],
    helpYourself: false
  };

  it('matches a person by the chip’s eaters', () => {
    expect(matchesTarget(personTarget(A), chip)).toBe(true);
    expect(matchesTarget(personTarget(C), chip)).toBe(false);
  });

  it('matches a cook by the chip’s cooks, not its eaters', () => {
    expect(matchesTarget(cookTarget(C), chip)).toBe(true);
    expect(matchesTarget(cookTarget(A), chip)).toBe(false);
  });

  it('matches help yourself only on a help yourself chip', () => {
    expect(matchesTarget(HELP_YOURSELF, chip)).toBe(false);
    expect(matchesTarget(HELP_YOURSELF, { ...chip, helpYourself: true })).toBe(true);
  });
});

describe('matchesTarget with no cook', () => {
  const unassigned = { eaters: [eater(A)], cooks: [], helpYourself: false };

  it('matches a chip with no cooks that isn’t help yourself', () => {
    expect(matchesTarget(NO_COOK, unassigned)).toBe(true);
  });

  it('matches a chip with no cooks and no eaters', () => {
    expect(matchesTarget(NO_COOK, { ...unassigned, eaters: [] })).toBe(true);
  });

  it('doesn’t match a chip with a cook', () => {
    expect(matchesTarget(NO_COOK, { ...unassigned, cooks: [eater(B)] })).toBe(false);
  });

  it('doesn’t match a help yourself chip, with or without cooks', () => {
    expect(matchesTarget(NO_COOK, { ...unassigned, helpYourself: true })).toBe(false);
    expect(matchesTarget(NO_COOK, { ...unassigned, cooks: [eater(B)], helpYourself: true })).toBe(
      false
    );
  });
});
