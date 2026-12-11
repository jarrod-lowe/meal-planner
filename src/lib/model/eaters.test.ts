import { describe, expect, it } from 'vitest';
import { cooksOf, eatersOf } from './eaters.js';

describe('eatersOf', () => {
  const attendees = [
    { id: 'a', name: 'Ann' },
    { id: 'b', name: 'Bob' },
    { id: 'c', name: 'Cat' }
  ];

  it('lists the eaters in attendee order, each once, with their indexes', () => {
    expect(eatersOf({ attendeeIds: ['c', 'a', 'c'] }, attendees)).toEqual([
      { attendee: attendees[0], index: 0 },
      { attendee: attendees[2], index: 2 }
    ]);
  });

  it('leaves out IDs that are not attendees', () => {
    expect(eatersOf({ attendeeIds: ['gone', 'b'] }, attendees)).toEqual([
      { attendee: attendees[1], index: 1 }
    ]);
    expect(eatersOf({ attendeeIds: [] }, attendees)).toEqual([]);
  });
});

describe('cooksOf', () => {
  const attendees = [
    { id: 'a', name: 'Ann' },
    { id: 'b', name: 'Bob' },
    { id: 'c', name: 'Cat' }
  ];

  it('lists the cooks in attendee order, each once, with their indexes', () => {
    expect(cooksOf({ cookIds: ['c', 'a', 'c'] }, attendees)).toEqual([
      { attendee: attendees[0], index: 0 },
      { attendee: attendees[2], index: 2 }
    ]);
  });

  it('leaves out IDs that are not attendees', () => {
    expect(cooksOf({ cookIds: ['gone', 'b'] }, attendees)).toEqual([
      { attendee: attendees[1], index: 1 }
    ]);
    expect(cooksOf({ cookIds: ['gone'] }, attendees)).toEqual([]);
    expect(cooksOf({ cookIds: [] }, attendees)).toEqual([]);
  });

  it('ignores who is eating', () => {
    const mealtime = { attendeeIds: ['a'], cookIds: ['b'] };
    expect(cooksOf(mealtime, attendees)).toEqual([{ attendee: attendees[1], index: 1 }]);
  });
});
