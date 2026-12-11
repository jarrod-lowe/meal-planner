import { describe, expect, it } from 'vitest';
import { MealDrafts, mealDraftKey, type MealStash } from './meal-drafts.js';

const stash: MealStash = {
  id: 'meal-1',
  draft: {
    name: 'Feast',
    slot: 'dinner',
    several: true,
    date: '2027-01-01',
    to: '2027-01-02',
    time: '19:00',
    recipeId: null,
    mealtimes: [
      {
        id: 'mealtime-1',
        at: '2027-01-01T19:00',
        attendeeIds: ['a'],
        cookIds: [],
        helpYourself: false
      },
      {
        id: 'mealtime-2',
        at: '2027-01-02T19:00',
        attendeeIds: [],
        cookIds: [],
        helpYourself: false
      }
    ],
    removedDays: []
  },
  timeEdited: true,
  base: { version: undefined, fields: '{}' }
};

describe('MealDrafts', () => {
  it('gives a stashed draft back once', () => {
    const drafts = new MealDrafts();
    drafts.put('k', stash);
    expect(drafts.take('k')).toEqual(stash);
    expect(drafts.take('k')).toBeUndefined();
  });

  it('keeps a copy, so later edits to the draft don’t change it', () => {
    const drafts = new MealDrafts();
    const mealtimes = stash.draft.mealtimes.map((m) => ({ ...m, attendeeIds: [...m.attendeeIds] }));
    const draft = { ...stash.draft, mealtimes };
    drafts.put('k', { ...stash, draft });
    mealtimes[1]?.attendeeIds.push('b');
    draft.name = 'Changed';
    expect(drafts.take('k')?.draft).toEqual(stash.draft);
  });

  it('gives a draft kept from before cooks back with no cooks', () => {
    const drafts = new MealDrafts();
    const withoutCooks = (mealtime: (typeof stash.draft.mealtimes)[number]) => {
      const copy: Partial<typeof mealtime> = { ...mealtime };
      delete copy.cookIds;
      return copy;
    };
    const old = {
      ...stash,
      draft: {
        ...stash.draft,
        mealtimes: stash.draft.mealtimes.map(withoutCooks),
        removedDays: [withoutCooks({ ...stash.draft.mealtimes[0]!, id: 'mealtime-0' })]
      }
    } as unknown as MealStash;
    drafts.put('k', old);
    const draft = drafts.take('k')?.draft;
    expect(draft?.mealtimes.map((m) => m.cookIds)).toEqual([[], []]);
    expect(draft?.removedDays.map((m) => m.cookIds)).toEqual([[]]);
  });

  it('keeps a draft’s cooks', () => {
    const drafts = new MealDrafts();
    const mealtimes = stash.draft.mealtimes.map((m) => ({
      ...m,
      cookIds: ['a'],
      helpYourself: false
    }));
    drafts.put('k', { ...stash, draft: { ...stash.draft, mealtimes } });
    expect(drafts.take('k')?.draft.mealtimes.map((m) => m.cookIds)).toEqual([['a'], ['a']]);
  });

  it('gives a draft kept from before help yourself back with it false', () => {
    const drafts = new MealDrafts();
    const without = (mealtime: (typeof stash.draft.mealtimes)[number]) => {
      const copy: Partial<typeof mealtime> = { ...mealtime };
      delete copy.helpYourself;
      return copy;
    };
    const old = {
      ...stash,
      draft: {
        ...stash.draft,
        mealtimes: stash.draft.mealtimes.map(without),
        removedDays: [without({ ...stash.draft.mealtimes[0]!, id: 'mealtime-0' })]
      }
    } as unknown as MealStash;
    drafts.put('k', old);
    const draft = drafts.take('k')?.draft;
    expect(draft?.mealtimes.map((m) => m.helpYourself)).toEqual([false, false]);
    expect(draft?.removedDays.map((m) => m.helpYourself)).toEqual([false]);
  });

  it('keeps a draft’s help yourself', () => {
    const drafts = new MealDrafts();
    const mealtimes = stash.draft.mealtimes.map((m) => ({ ...m, helpYourself: true }));
    drafts.put('k', { ...stash, draft: { ...stash.draft, mealtimes } });
    expect(drafts.take('k')?.draft.mealtimes.map((m) => m.helpYourself)).toEqual([true, true]);
  });

  it('clears a stash', () => {
    const drafts = new MealDrafts();
    drafts.put('k', stash);
    drafts.clear('k');
    expect(drafts.take('k')).toBeUndefined();
  });

  it('keys by holiday and meal, and a new meal also by its date and slot', () => {
    expect(mealDraftKey('h', 'm', '2027-01-01', 'lunch')).toBe(mealDraftKey('h', 'm', null, null));
    expect(mealDraftKey('h', 'm', null, null)).not.toBe(mealDraftKey('h', 'n', null, null));
    expect(mealDraftKey('h', 'm', null, null)).not.toBe(mealDraftKey('g', 'm', null, null));
    expect(mealDraftKey('h', 'new', '2027-01-01', 'lunch')).not.toBe(
      mealDraftKey('h', 'new', '2027-01-02', 'lunch')
    );
    expect(mealDraftKey('h', 'new', '2027-01-01', 'lunch')).not.toBe(
      mealDraftKey('h', 'new', '2027-01-01', 'dinner')
    );
    expect(mealDraftKey('h', 'new', '2027-01-01', 'lunch')).toBe(
      mealDraftKey('h', 'new', '2027-01-01', 'lunch')
    );
  });
});
