import { describe, expect, it } from 'vitest';
import { t } from '#lib/i18n/en.js';
import {
  dietNoteText,
  iconNotesByAttendee,
  iconNotesLabel,
  worstSuitability
} from './diet-notes.js';

const ann = { id: 'ann', name: 'Ann' };
const bob = { id: 'bob', name: 'Bob' };

describe('dietNoteText', () => {
  it('says the recipe doesn’t suit', () => {
    expect(
      dietNoteText({ attendee: ann, need: 'vegetarian', suitability: 'unsuitable' }, 'Lasagne')
    ).toBe('Ann (vegetarian): Lasagne doesn’t suit');
  });

  it('says the recipe is adaptable', () => {
    expect(
      dietNoteText(
        { attendee: ann, need: 'lactose-intolerant', suitability: 'adaptable' },
        'Lasagne'
      )
    ).toBe('Ann (lactose intolerant): Lasagne is adaptable, see notes');
  });
});

describe('worstSuitability', () => {
  it('is doesn’t suit if any note doesn’t suit', () => {
    expect(
      worstSuitability([
        { suitability: 'adaptable' },
        { suitability: 'unsuitable' },
        { suitability: 'adaptable' }
      ])
    ).toBe('unsuitable');
  });

  it('is adaptable if every note is adaptable', () => {
    expect(worstSuitability([{ suitability: 'adaptable' }, { suitability: 'adaptable' }])).toBe(
      'adaptable'
    );
  });

  it('is undefined with no notes', () => {
    expect(worstSuitability([])).toBeUndefined();
  });
});

describe('iconNotesByAttendee', () => {
  it('gives each attendee their notes’ suitability and text, in note order', () => {
    const notes = iconNotesByAttendee(
      [
        { attendee: ann, need: 'vegetarian', suitability: 'adaptable' },
        { attendee: bob, need: 'vegetarian', suitability: 'unsuitable' },
        { attendee: ann, need: 'lactose-intolerant', suitability: 'unsuitable' }
      ],
      'Lasagne'
    );

    expect(notes.get('ann')).toEqual([
      { suitability: 'adaptable', text: 'Ann (vegetarian): Lasagne is adaptable, see notes' },
      { suitability: 'unsuitable', text: 'Ann (lactose intolerant): Lasagne doesn’t suit' }
    ]);
    expect(notes.get('bob')).toEqual([
      { suitability: 'unsuitable', text: 'Bob (vegetarian): Lasagne doesn’t suit' }
    ]);
    expect(notes.get('cy')).toBeUndefined();
  });

  it('is empty with no notes', () => {
    expect(iconNotesByAttendee([], 'Lasagne').size).toBe(0);
  });
});

describe('iconNotesLabel', () => {
  it('joins the notes’ text with the separator', () => {
    expect(
      iconNotesLabel([
        { suitability: 'unsuitable', text: 'Ann (vegetarian): Lasagne doesn’t suit' },
        {
          suitability: 'adaptable',
          text: 'Ann (lactose intolerant): Lasagne is adaptable, see notes'
        }
      ])
    ).toBe(
      'Ann (vegetarian): Lasagne doesn’t suit; Ann (lactose intolerant): Lasagne is adaptable, see notes'
    );
    expect(t('dietNotes.separator')).toBe('; ');
  });
});
