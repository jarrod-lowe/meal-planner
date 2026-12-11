import { describe, expect, it } from 'vitest';
import { maxRangeDays, rangeErrors, rangeOf, regenerate, type Mealtime } from './mealtimes.js';

const everyone = ['ann', 'bob', 'cat'];

function ids() {
  let n = 0;
  return () => `new${++n}`;
}

const five: Mealtime[] = [
  {
    id: 'm1',
    at: '2027-01-01T12:00',
    attendeeIds: ['ann', 'bob'],
    cookIds: [],
    helpYourself: false
  },
  { id: 'm2', at: '2027-01-02T12:00', attendeeIds: ['ann'], cookIds: [], helpYourself: false },
  { id: 'm3', at: '2027-01-03T12:00', attendeeIds: ['bob'], cookIds: [], helpYourself: false },
  { id: 'm4', at: '2027-01-04T12:00', attendeeIds: ['cat'], cookIds: [], helpYourself: false },
  {
    id: 'm5',
    at: '2027-01-05T12:00',
    attendeeIds: ['ann', 'cat'],
    cookIds: [],
    helpYourself: false
  }
];

describe('regenerate', () => {
  it('keeps every day when the range is unchanged', () => {
    expect(
      regenerate(five, { from: '2027-01-01', to: '2027-01-05', time: '12:00' }, everyone, ids())
    ).toEqual(five);
  });

  it('extends the end, copying the last day', () => {
    const result = regenerate(
      five,
      { from: '2027-01-01', to: '2027-01-07', time: '12:00' },
      everyone,
      ids()
    );
    expect(result.slice(0, 5)).toEqual(five);
    expect(result.slice(5)).toEqual([
      {
        id: 'new1',
        at: '2027-01-06T12:00',
        attendeeIds: ['ann', 'cat'],
        cookIds: [],
        helpYourself: false
      },
      {
        id: 'new2',
        at: '2027-01-07T12:00',
        attendeeIds: ['ann', 'cat'],
        cookIds: [],
        helpYourself: false
      }
    ]);
  });

  it('extends the start, copying the first day, sorted by date', () => {
    const result = regenerate(
      five,
      { from: '2026-12-30', to: '2027-01-05', time: '12:00' },
      everyone,
      ids()
    );
    expect(result.map((m) => m.at)).toEqual([
      '2026-12-30T12:00',
      '2026-12-31T12:00',
      '2027-01-01T12:00',
      '2027-01-02T12:00',
      '2027-01-03T12:00',
      '2027-01-04T12:00',
      '2027-01-05T12:00'
    ]);
    expect(result[0]).toEqual({
      id: 'new1',
      at: '2026-12-30T12:00',
      attendeeIds: ['ann', 'bob'],
      cookIds: [],
      helpYourself: false
    });
    expect(result[1]?.attendeeIds).toEqual(['ann', 'bob']);
    expect(result.slice(2)).toEqual(five);
  });

  it('shrinks at both ends, keeping the IDs and attendees of the days left', () => {
    expect(
      regenerate(five, { from: '2027-01-02', to: '2027-01-04', time: '12:00' }, everyone, ids())
    ).toEqual(five.slice(1, 4));
  });

  it('copies the nearest day, the earlier one on a tie', () => {
    const gap: Mealtime[] = [
      { id: 'a', at: '2027-01-01T12:00', attendeeIds: ['ann'], cookIds: [], helpYourself: false },
      { id: 'b', at: '2027-01-05T12:00', attendeeIds: ['bob'], cookIds: [], helpYourself: false }
    ];
    const result = regenerate(
      gap,
      { from: '2027-01-01', to: '2027-01-05', time: '12:00' },
      everyone,
      ids()
    );
    expect(result.map((m) => m.attendeeIds)).toEqual([['ann'], ['ann'], ['ann'], ['bob'], ['bob']]);
  });

  it('copies the nearest day even when it has left the range', () => {
    const result = regenerate(
      five,
      { from: '2027-01-08', to: '2027-01-09', time: '12:00' },
      everyone,
      ids()
    );
    expect(result).toEqual([
      {
        id: 'new1',
        at: '2027-01-08T12:00',
        attendeeIds: ['ann', 'cat'],
        cookIds: [],
        helpYourself: false
      },
      {
        id: 'new2',
        at: '2027-01-09T12:00',
        attendeeIds: ['ann', 'cat'],
        cookIds: [],
        helpYourself: false
      }
    ]);
  });

  it('gives everyone to new days when there are no mealtimes', () => {
    expect(
      regenerate([], { from: '2027-01-01', to: '2027-01-02', time: '08:00' }, everyone, ids())
    ).toEqual([
      {
        id: 'new1',
        at: '2027-01-01T08:00',
        attendeeIds: everyone,
        cookIds: [],
        helpYourself: false
      },
      {
        id: 'new2',
        at: '2027-01-02T08:00',
        attendeeIds: everyone,
        cookIds: [],
        helpYourself: false
      }
    ]);
  });

  it('applies a new time to every day', () => {
    const result = regenerate(
      five,
      { from: '2027-01-01', to: '2027-01-05', time: '13:30' },
      everyone,
      ids()
    );
    expect(result).toEqual(five.map((m) => ({ ...m, at: `${m.at.slice(0, 10)}T13:30` })));
  });

  it('keeps the first mealtime per date of an uneven meal', () => {
    const uneven: Mealtime[] = [
      {
        id: 'late',
        at: '2027-01-01T18:00',
        attendeeIds: ['cat'],
        cookIds: [],
        helpYourself: false
      },
      {
        id: 'early',
        at: '2027-01-01T12:00',
        attendeeIds: ['ann'],
        cookIds: [],
        helpYourself: false
      },
      { id: 'next', at: '2027-01-02T13:00', attendeeIds: ['bob'], cookIds: [], helpYourself: false }
    ];
    expect(
      regenerate(uneven, { from: '2027-01-01', to: '2027-01-02', time: '12:00' }, everyone, ids())
    ).toEqual([
      {
        id: 'early',
        at: '2027-01-01T12:00',
        attendeeIds: ['ann'],
        cookIds: [],
        helpYourself: false
      },
      { id: 'next', at: '2027-01-02T12:00', attendeeIds: ['bob'], cookIds: [], helpYourself: false }
    ]);
  });

  it('doesn’t share attendee arrays with its input', () => {
    const [kept, added] = regenerate(
      five.slice(0, 1),
      { from: '2027-01-01', to: '2027-01-02', time: '12:00' },
      everyone,
      ids()
    );
    expect(kept?.attendeeIds).not.toBe(five[0]?.attendeeIds);
    expect(added?.attendeeIds).not.toBe(five[0]?.attendeeIds);
  });

  it('leaves the mealtimes as they are, sorted, for a range with errors', () => {
    const reversed = [...five].reverse();
    expect(
      regenerate(reversed, { from: '2027-01-05', to: '2027-01-01', time: '12:00' }, everyone, ids())
    ).toEqual(five);
  });
  it('gives a new day no cooks, and keeps a kept day’s cooks as a copy', () => {
    const cooked: Mealtime[] = [
      {
        id: 'a',
        at: '2027-01-01T12:00',
        attendeeIds: ['ann'],
        cookIds: ['bob', 'cat'],
        helpYourself: false
      },
      {
        id: 'b',
        at: '2027-01-02T12:00',
        attendeeIds: ['bob'],
        cookIds: ['ann'],
        helpYourself: false
      }
    ];
    const result = regenerate(
      cooked,
      { from: '2027-01-01', to: '2027-01-03', time: '18:00' },
      everyone,
      ids()
    );
    expect(result.map((m) => [m.id, m.attendeeIds, m.cookIds])).toEqual([
      ['a', ['ann'], ['bob', 'cat']],
      ['b', ['bob'], ['ann']],
      ['new1', ['bob'], []]
    ]);
    expect(result[0]?.cookIds).not.toBe(cooked[0]?.cookIds);
  });

  it('keeps the cooks, as copies, for a range with errors', () => {
    const cooked: Mealtime[] = [
      { id: 'a', at: '2027-01-01T12:00', attendeeIds: [], cookIds: ['bob'], helpYourself: false }
    ];
    const result = regenerate(cooked, { from: '', to: '', time: '' }, everyone, ids());
    expect(result).toEqual(cooked);
    expect(result[0]?.cookIds).not.toBe(cooked[0]?.cookIds);
  });

  it('gives a new day the nearest day’s help yourself and no cooks, and keeps a kept day’s', () => {
    const marked: Mealtime[] = [
      { id: 'a', at: '2027-01-01T12:00', attendeeIds: ['ann'], cookIds: [], helpYourself: false },
      {
        id: 'b',
        at: '2027-01-02T12:00',
        attendeeIds: ['bob'],
        cookIds: ['ann'],
        helpYourself: true
      }
    ];
    const result = regenerate(
      marked,
      { from: '2026-12-31', to: '2027-01-03', time: '18:00' },
      everyone,
      ids()
    );
    expect(result.map((m) => [m.id, m.cookIds, m.helpYourself])).toEqual([
      ['new1', [], false],
      ['a', [], false],
      ['b', ['ann'], true],
      ['new2', [], true]
    ]);
  });

  it('gives a new day no help yourself when there are no other days', () => {
    const result = regenerate(
      [],
      { from: '2027-01-01', to: '2027-01-01', time: '18:00' },
      everyone,
      ids()
    );
    expect(result.map((m) => m.helpYourself)).toEqual([false]);
  });

  it('keeps help yourself for a range with errors', () => {
    const marked: Mealtime[] = [
      { id: 'a', at: '2027-01-01T12:00', attendeeIds: [], cookIds: [], helpYourself: true }
    ];
    expect(regenerate(marked, { from: '', to: '', time: '' }, everyone, ids())).toEqual(marked);
  });
});

describe('rangeOf', () => {
  it('is null without mealtimes', () => {
    expect(rangeOf([])).toBeNull();
  });

  it('gives the first and last dates and the time', () => {
    expect(rangeOf(five)).toEqual({ from: '2027-01-01', to: '2027-01-05', time: '12:00' });
  });

  it('uses the first mealtime’s time for an uneven meal', () => {
    expect(
      rangeOf([
        { id: 'b', at: '2027-01-02T13:00', attendeeIds: [], cookIds: [], helpYourself: false },
        { id: 'a', at: '2027-01-01T18:00', attendeeIds: [], cookIds: [], helpYourself: false },
        { id: 'c', at: '2027-01-01T12:00', attendeeIds: [], cookIds: [], helpYourself: false }
      ])
    ).toEqual({ from: '2027-01-01', to: '2027-01-02', time: '12:00' });
  });
});

describe('rangeErrors', () => {
  const range = { from: '2027-01-01', to: '2027-01-05', time: '12:00' };

  it('accepts a valid range, including one day', () => {
    expect(rangeErrors(range)).toEqual({});
    expect(rangeErrors({ ...range, to: range.from })).toEqual({});
  });

  it('needs real dates and a time', () => {
    expect(rangeErrors({ from: '', to: '2027-02-30', time: '24:00' })).toEqual({
      from: 'dateRequired',
      to: 'dateRequired',
      time: 'timeRequired'
    });
  });

  it('needs the to date on or after the from date', () => {
    expect(rangeErrors({ ...range, to: '2026-12-31' })).toEqual({ to: 'toBeforeFrom' });
  });

  it('allows at most 100 days', () => {
    expect(maxRangeDays).toBe(100);
    expect(rangeErrors({ ...range, to: '2027-04-10' })).toEqual({});
    expect(rangeErrors({ ...range, to: '2027-04-11' })).toEqual({ to: 'tooManyDays' });
  });
});

describe('regenerate, with away dates', () => {
  const attendees = [
    { id: 'ann', name: 'Ann', awayDates: [] },
    { id: 'bob', name: 'Bob', awayDates: [{ from: '2027-01-02', to: '2027-01-03' }] },
    { id: 'cat', name: 'Cat', awayDates: [] }
  ];

  it('leaves attendees away on a new day out of it', () => {
    expect(
      regenerate(
        [],
        { from: '2027-01-01', to: '2027-01-04', time: '12:00' },
        everyone,
        ids(),
        attendees
      )
    ).toEqual([
      {
        id: 'new1',
        at: '2027-01-01T12:00',
        attendeeIds: ['ann', 'bob', 'cat'],
        cookIds: [],
        helpYourself: false
      },
      {
        id: 'new2',
        at: '2027-01-02T12:00',
        attendeeIds: ['ann', 'cat'],
        cookIds: [],
        helpYourself: false
      },
      {
        id: 'new3',
        at: '2027-01-03T12:00',
        attendeeIds: ['ann', 'cat'],
        cookIds: [],
        helpYourself: false
      },
      {
        id: 'new4',
        at: '2027-01-04T12:00',
        attendeeIds: ['ann', 'bob', 'cat'],
        cookIds: [],
        helpYourself: false
      }
    ]);
  });

  it('leaves them out of a new day copied from the nearest', () => {
    const one: Mealtime[] = [
      {
        id: 'm1',
        at: '2027-01-01T12:00',
        attendeeIds: ['ann', 'bob'],
        cookIds: [],
        helpYourself: false
      }
    ];
    expect(
      regenerate(
        one,
        { from: '2027-01-01', to: '2027-01-02', time: '12:00' },
        everyone,
        ids(),
        attendees
      )
    ).toEqual([
      one[0],
      { id: 'new1', at: '2027-01-02T12:00', attendeeIds: ['ann'], cookIds: [], helpYourself: false }
    ]);
  });

  it('doesn’t change a day that already exists', () => {
    const kept: Mealtime[] = [
      {
        id: 'm1',
        at: '2027-01-02T12:00',
        attendeeIds: ['ann', 'bob'],
        cookIds: [],
        helpYourself: false
      }
    ];
    expect(
      regenerate(
        kept,
        { from: '2027-01-02', to: '2027-01-02', time: '12:00' },
        everyone,
        ids(),
        attendees
      )
    ).toEqual(kept);
  });
});
