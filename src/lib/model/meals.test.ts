import { describe, expect, it } from 'vitest';
import { eaters, servings } from './meals.js';

describe('servings', () => {
  it('counts the attendees who still exist, once each', () => {
    const attendees = [{ id: 'a' }, { id: 'b' }];
    expect(servings({ attendeeIds: ['a', 'b', 'gone', 'a'] }, attendees)).toBe(2);
    expect(servings({ attendeeIds: [] }, attendees)).toBe(0);
  });
});

describe('eaters', () => {
  it('lists the attendees who still exist, once each, in the holiday’s order', () => {
    const attendees = [
      { id: 'a', name: 'Ann' },
      { id: 'b', name: 'Bob' },
      { id: 'c', name: 'Cat' }
    ];
    expect(eaters({ attendeeIds: ['c', 'gone', 'a', 'c'] }, attendees)).toEqual([
      { id: 'a', name: 'Ann' },
      { id: 'c', name: 'Cat' }
    ]);
    expect(eaters({ attendeeIds: [] }, attendees)).toEqual([]);
  });
});
