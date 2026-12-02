import { describe, expect, it } from 'vitest';
import { t } from '#lib/i18n/en.js';
import { dietMarkText, dietNoteText } from './diet-notes.js';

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

describe('dietMarkText', () => {
  it('gives each eater once, doesn’t suit over adaptable, in note order', () => {
    expect(
      dietMarkText([
        { attendee: ann, need: 'vegetarian', suitability: 'adaptable' },
        { attendee: bob, need: 'vegetarian', suitability: 'adaptable' },
        { attendee: ann, need: 'lactose-intolerant', suitability: 'unsuitable' }
      ])
    ).toBe(
      [t('plan.diet.unsuitable', { name: 'Ann' }), t('plan.diet.adaptable', { name: 'Bob' })].join(
        t('plan.diet.separator')
      )
    );
  });

  it('reads like DESIGN’s examples', () => {
    expect(
      dietMarkText([
        { attendee: ann, need: 'vegetarian', suitability: 'unsuitable' },
        { attendee: bob, need: 'vegetarian', suitability: 'adaptable' }
      ])
    ).toBe('Ann: doesn’t suit, Bob: adaptable');
  });

  it('is empty with no notes', () => {
    expect(dietMarkText([])).toBe('');
  });
});
