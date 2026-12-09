import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { en } from '#lib/i18n/en.js';
import {
  attendeeDietNotes,
  DIETARY_NEEDS,
  dietNotes,
  orderedSuitability,
  SUITABILITIES,
  withNeed,
  withSuitability
} from './diet.js';

// A string enum as written in openapi.yaml, in order.
function openapiEnum(name: string): string[] {
  const spec = readFileSync('terraform/module/meal-planner/openapi.yaml', 'utf8');
  const block = new RegExp(
    `^ {4}${name}:\\n(?:^ {6}.*\\n)*?^ {6}enum:\\n((?:^ {8}- .*\\n)+)`,
    'm'
  ).exec(spec);
  if (!block?.[1]) throw new Error(`${name} enum not found in openapi.yaml`);
  return block[1]
    .trim()
    .split('\n')
    .map((line) => line.replace(/^\s*- /, '').trim());
}

describe('DIETARY_NEEDS', () => {
  it('matches the openapi DietaryNeed enum', () => {
    expect([...DIETARY_NEEDS]).toEqual(openapiEnum('DietaryNeed'));
  });

  it('has a display name for each need', () => {
    expect(Object.keys(en.dietaryNeeds)).toEqual([...DIETARY_NEEDS]);
  });
});

describe('SUITABILITIES', () => {
  it('matches the openapi Suitability enum', () => {
    expect([...SUITABILITIES]).toEqual(openapiEnum('Suitability'));
  });
});

describe('withNeed', () => {
  it('adds a need, in DIETARY_NEEDS order', () => {
    expect(withNeed(['lactose-intolerant'], 'vegetarian', true)).toEqual([
      'vegetarian',
      'lactose-intolerant'
    ]);
  });

  it('doesn’t repeat a need already there', () => {
    expect(withNeed(['vegetarian'], 'vegetarian', true)).toEqual(['vegetarian']);
  });

  it('removes a need', () => {
    expect(withNeed(['vegetarian', 'lactose-intolerant'], 'vegetarian', false)).toEqual([
      'lactose-intolerant'
    ]);
  });

  it('treats missing needs as none', () => {
    expect(withNeed(undefined, 'vegetarian', true)).toEqual(['vegetarian']);
  });
});

describe('withSuitability', () => {
  it('sets a need, in DIETARY_NEEDS order', () => {
    const next = withSuitability({ 'lactose-intolerant': 'unsuitable' }, 'vegetarian', 'suits');
    expect(next).toEqual({ vegetarian: 'suits', 'lactose-intolerant': 'unsuitable' });
    expect(Object.keys(next)).toEqual(['vegetarian', 'lactose-intolerant']);
  });

  it('changes a need', () => {
    expect(withSuitability({ vegetarian: 'suits' }, 'vegetarian', 'adaptable')).toEqual({
      vegetarian: 'adaptable'
    });
  });

  it('leaves a need out when it’s not set', () => {
    expect(
      withSuitability(
        { vegetarian: 'suits', 'lactose-intolerant': 'adaptable' },
        'vegetarian',
        undefined
      )
    ).toEqual({ 'lactose-intolerant': 'adaptable' });
  });
});

describe('orderedSuitability', () => {
  it('lists the set needs in DIETARY_NEEDS order', () => {
    expect(
      Object.keys(orderedSuitability({ 'lactose-intolerant': 'suits', vegetarian: 'suits' }))
    ).toEqual(['vegetarian', 'lactose-intolerant']);
  });

  it('treats a missing suitability as none set', () => {
    expect(orderedSuitability(undefined)).toEqual({});
  });
});

describe('dietNotes', () => {
  const ann = { id: 'ann', name: 'Ann', dietaryNeeds: ['vegetarian'] as const };
  const bob = {
    id: 'bob',
    name: 'Bob',
    dietaryNeeds: ['lactose-intolerant', 'vegetarian'] as const
  };
  const cat = { id: 'cat', name: 'Cat', dietaryNeeds: [] as const };
  /** Stored before dietary needs existed. */
  const old = { id: 'old', name: 'Old' };
  const lasagne = {
    suitability: { vegetarian: 'unsuitable', 'lactose-intolerant': 'adaptable' } as const
  };

  it('lists eaters with a need the recipe doesn’t suit or needs adapting for, by attendee then need', () => {
    expect(dietNotes({ attendeeIds: ['bob', 'cat', 'ann'] }, [ann, bob, cat], lasagne)).toEqual([
      { attendee: ann, need: 'vegetarian', suitability: 'unsuitable' },
      { attendee: bob, need: 'vegetarian', suitability: 'unsuitable' },
      { attendee: bob, need: 'lactose-intolerant', suitability: 'adaptable' }
    ]);
  });

  it('gives no note for a need the recipe suits or hasn’t set', () => {
    expect(
      dietNotes({ attendeeIds: ['ann', 'bob'] }, [ann, bob], {
        suitability: { vegetarian: 'suits' }
      })
    ).toEqual([]);
  });

  it('leaves out attendees who aren’t eating, and IDs that aren’t attendees', () => {
    expect(dietNotes({ attendeeIds: ['gone', 'cat'] }, [ann, cat], lasagne)).toEqual([]);
  });

  it('gives none without a recipe, or for a recipe stored before suitability', () => {
    expect(dietNotes({ attendeeIds: ['ann'] }, [ann], undefined)).toEqual([]);
    expect(dietNotes({ attendeeIds: ['ann'] }, [ann], {})).toEqual([]);
  });

  it('treats an attendee stored before dietary needs as having none', () => {
    expect(dietNotes({ attendeeIds: ['old'] }, [old], lasagne)).toEqual([]);
  });
});

describe('attendeeDietNotes', () => {
  const ann = { id: 'ann', name: 'Ann', dietaryNeeds: ['vegetarian'] as const };
  const bob = {
    id: 'bob',
    name: 'Bob',
    dietaryNeeds: ['lactose-intolerant', 'vegetarian'] as const
  };
  const cat = { id: 'cat', name: 'Cat', dietaryNeeds: [] as const };
  /** Stored before dietary needs existed. */
  const old = { id: 'old', name: 'Old' };
  const lasagne = {
    suitability: { vegetarian: 'unsuitable', 'lactose-intolerant': 'adaptable' } as const
  };

  it('lists every attendee with a need the recipe doesn’t suit or needs adapting for, by attendee then need', () => {
    expect(attendeeDietNotes([cat, bob, ann], lasagne)).toEqual([
      { attendee: bob, need: 'vegetarian', suitability: 'unsuitable' },
      { attendee: bob, need: 'lactose-intolerant', suitability: 'adaptable' },
      { attendee: ann, need: 'vegetarian', suitability: 'unsuitable' }
    ]);
  });

  it('gives a note for an adaptable need on its own', () => {
    expect(attendeeDietNotes([ann], { suitability: { vegetarian: 'adaptable' } })).toEqual([
      { attendee: ann, need: 'vegetarian', suitability: 'adaptable' }
    ]);
  });

  it('gives no note for a need the recipe suits or hasn’t set', () => {
    expect(attendeeDietNotes([ann, bob], { suitability: { vegetarian: 'suits' } })).toEqual([]);
  });

  it('gives none without a recipe, or for a recipe stored before suitability', () => {
    expect(attendeeDietNotes([ann, bob], undefined)).toEqual([]);
    expect(attendeeDietNotes([ann, bob], {})).toEqual([]);
  });

  it('treats an attendee stored before dietary needs as having none', () => {
    expect(attendeeDietNotes([old, cat], lasagne)).toEqual([]);
  });
});
