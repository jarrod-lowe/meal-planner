import { describe, expect, it } from 'vitest';
import {
  afterSave,
  mealErrors,
  mealFields,
  severalDays,
  toSeveralDays,
  withRange,
  type MealDraft
} from './meal-draft.js';

const draft: MealDraft = {
  name: ' Feast ',
  slot: 'dinner',
  several: false,
  date: '2027-01-01',
  to: '2027-01-01',
  time: '18:30',
  recipeId: null,
  mealtimes: [{ id: 'm1', at: '2027-01-01T18:30', attendeeIds: ['b', 'gone', 'a'], cookIds: [] }],
  removedDays: []
};

const series: MealDraft = {
  ...draft,
  name: '1–3 Jan Dinner',
  several: true,
  to: '2027-01-03',
  mealtimes: [
    { id: 'm1', at: '2027-01-01T18:30', attendeeIds: ['a', 'b'], cookIds: [] },
    { id: 'm2', at: '2027-01-02T18:30', attendeeIds: ['a'], cookIds: [] },
    { id: 'm3', at: '2027-01-03T18:30', attendeeIds: ['b'], cookIds: [] }
  ]
};

let n = 0;
const newId = () => `new-${String(++n)}`;

describe('severalDays', () => {
  it('takes a stored series’ range, its first mealtime per date and the first time', () => {
    const mealtimes = [
      { id: 'b', at: '2027-01-03T12:00', attendeeIds: ['x'], cookIds: [] },
      { id: 'a', at: '2027-01-01T12:30', attendeeIds: ['y'], cookIds: [] },
      { id: 'a2', at: '2027-01-01T13:00', attendeeIds: [], cookIds: [] }
    ];
    // Uneven: a gap day is filled from the nearest day, the earlier on a tie.
    expect(severalDays(mealtimes, ['x', 'y'], newId)).toEqual({
      several: true,
      date: '2027-01-01',
      to: '2027-01-03',
      time: '12:30',
      mealtimes: [
        { id: 'a', at: '2027-01-01T12:30', attendeeIds: ['y'], cookIds: [] },
        {
          id: expect.stringMatching(/^new-/u) as string,
          at: '2027-01-02T12:30',
          attendeeIds: ['y'],
          cookIds: []
        },
        { id: 'b', at: '2027-01-03T12:30', attendeeIds: ['x'], cookIds: [] }
      ]
    });
  });
});

describe('withRange', () => {
  it('regenerates the mealtimes for the range, keeping days still in it', () => {
    const next = withRange({ ...series, to: '2027-01-04', time: '19:00' }, ['a', 'b'], newId);
    expect(next.mealtimes.map((m) => [m.id, m.at, m.attendeeIds])).toEqual([
      ['m1', '2027-01-01T19:00', ['a', 'b']],
      ['m2', '2027-01-02T19:00', ['a']],
      ['m3', '2027-01-03T19:00', ['b']],
      [expect.stringMatching(/^new-/u), '2027-01-04T19:00', ['b']]
    ]);
  });

  it('leaves the mealtimes alone while the range is unfinished', () => {
    expect(withRange({ ...series, to: '' }, ['a', 'b'], newId)).toEqual({
      mealtimes: series.mealtimes,
      removedDays: []
    });
    expect(withRange({ ...series, to: '2026-12-31' }, ['a', 'b'], newId).mealtimes).toEqual(
      series.mealtimes
    );
  });

  it('brings back a day that a shorter range removed earlier, as it was', () => {
    // Typing a to date can pass through a shorter range on its way.
    const shorter = withRange({ ...series, to: '2027-01-01' }, ['a', 'b'], newId);
    expect(shorter.mealtimes.map((m) => m.id)).toEqual(['m1']);
    expect(shorter.removedDays.map((m) => m.id)).toEqual(['m2', 'm3']);

    const back = withRange({ ...series, ...shorter, to: '2027-01-04' }, ['a', 'b'], newId);
    expect(back.mealtimes.map((m) => [m.id, m.attendeeIds])).toEqual([
      ['m1', ['a', 'b']],
      ['m2', ['a']],
      ['m3', ['b']],
      [expect.stringMatching(/^new-/u), ['b']]
    ]);
    expect(back.removedDays).toEqual([]);
  });
  it('brings back a removed day with its cooks, and gives a new day none', () => {
    const cooking = {
      ...series,
      mealtimes: series.mealtimes.map((m, i) => ({ ...m, cookIds: [i === 2 ? 'a' : 'b'] }))
    };
    const shorter = withRange({ ...cooking, to: '2027-01-01' }, ['a', 'b'], newId);
    const back = withRange({ ...cooking, ...shorter, to: '2027-01-04' }, ['a', 'b'], newId);
    expect(back.mealtimes.map((m) => [m.id, m.cookIds])).toEqual([
      ['m1', ['b']],
      ['m2', ['b']],
      ['m3', ['a']],
      [expect.stringMatching(/^new-/u), []]
    ]);
  });
});

describe('mealErrors', () => {
  it('needs a real date and a time, but not a name', () => {
    expect(mealErrors(draft)).toEqual({});
    expect(mealErrors({ ...draft, name: '' })).toEqual({});
    expect(mealErrors({ ...draft, name: ' ', date: '2027-02-30', time: '24:00' })).toEqual({
      date: 'dateRequired',
      time: 'timeRequired'
    });
  });

  it('rejects a name of more than 100 characters', () => {
    expect(mealErrors({ ...draft, name: 'x'.repeat(100) })).toEqual({});
    expect(mealErrors({ ...draft, name: 'x'.repeat(101) })).toEqual({ name: 'nameTooLong' });
  });

  it('checks the range in Several days', () => {
    expect(mealErrors(series)).toEqual({});
    expect(mealErrors({ ...series, date: '', to: '', time: '' })).toEqual({
      date: 'dateRequired',
      to: 'dateRequired',
      time: 'timeRequired'
    });
    expect(mealErrors({ ...series, to: '2026-12-31' })).toEqual({ to: 'toBeforeFrom' });
    expect(mealErrors({ ...series, to: '2027-04-11' })).toEqual({ to: 'tooManyDays' });
  });

  it('ignores the to date in One day', () => {
    expect(mealErrors({ ...draft, to: '' })).toEqual({});
  });
});

describe('mealFields', () => {
  it('trims the name and keeps known attendees in the holiday’s order', () => {
    expect(mealFields(draft, [{ id: 'a' }, { id: 'b' }])).toEqual({
      name: 'Feast',
      slot: 'dinner',
      recipeId: null,
      mealtimes: [{ id: 'm1', at: '2027-01-01T18:30', attendeeIds: ['a', 'b'], cookIds: [] }]
    });
  });

  it('sends no name as "", and a blank one trimmed to ""', () => {
    expect(mealFields({ ...draft, name: '' }, []).name).toBe('');
    expect(mealFields({ ...draft, name: '   ' }, []).name).toBe('');
  });

  it('sends every mealtime in Several days', () => {
    expect(mealFields(series, [{ id: 'a' }, { id: 'b' }]).mealtimes).toEqual([
      { id: 'm1', at: '2027-01-01T18:30', attendeeIds: ['a', 'b'], cookIds: [] },
      { id: 'm2', at: '2027-01-02T18:30', attendeeIds: ['a'], cookIds: [] },
      { id: 'm3', at: '2027-01-03T18:30', attendeeIds: ['b'], cookIds: [] }
    ]);
  });

  it('sends only the first mealtime in One day, at its date and time', () => {
    const one = { ...series, several: false, date: '2027-01-02', time: '12:00' };
    expect(mealFields(one, [{ id: 'a' }, { id: 'b' }]).mealtimes).toEqual([
      { id: 'm1', at: '2027-01-02T12:00', attendeeIds: ['a', 'b'], cookIds: [] }
    ]);
  });
  it('sends cooks in the holiday’s order, each once, without IDs that are not attendees', () => {
    const cooking = {
      ...draft,
      mealtimes: [
        { id: 'm1', at: '2027-01-01T18:30', attendeeIds: ['a'], cookIds: ['b', 'gone', 'a', 'b'] }
      ]
    };
    expect(mealFields(cooking, [{ id: 'a' }, { id: 'b' }]).mealtimes).toEqual([
      { id: 'm1', at: '2027-01-01T18:30', attendeeIds: ['a'], cookIds: ['a', 'b'] }
    ]);
  });

  it('sends a cook who isn’t eating without adding them to the eaters', () => {
    const cooking = {
      ...series,
      mealtimes: series.mealtimes.map((m) => ({ ...m, cookIds: ['c'] }))
    };
    expect(mealFields(cooking, [{ id: 'a' }, { id: 'b' }, { id: 'c' }]).mealtimes).toEqual([
      { id: 'm1', at: '2027-01-01T18:30', attendeeIds: ['a', 'b'], cookIds: ['c'] },
      { id: 'm2', at: '2027-01-02T18:30', attendeeIds: ['a'], cookIds: ['c'] },
      { id: 'm3', at: '2027-01-03T18:30', attendeeIds: ['b'], cookIds: ['c'] }
    ]);
  });
});

describe('afterSave', () => {
  it('forgets the days removed before the save', () => {
    const shorter = {
      ...series,
      ...withRange({ ...series, to: '2027-01-02' }, ['a', 'b'], newId)
    };
    expect(shorter.removedDays.map((m) => m.id)).toEqual(['m3']);

    const next = { ...shorter, ...afterSave(shorter, mealFields(shorter, [])) };
    expect(next.removedDays).toEqual([]);

    // A day added back after the save is a new one, from the nearest day.
    const longer = withRange({ ...next, to: '2027-01-03' }, ['a', 'b'], newId);
    expect(longer.mealtimes.map((m) => m.id)).toEqual([
      'm1',
      'm2',
      expect.stringMatching(/^new-/u)
    ]);
    expect(longer.mealtimes[2]?.attendeeIds).toEqual(['a']);
  });

  it('keeps the days removed while the save was in flight', () => {
    const sent = mealFields(series, []);
    const shorter = {
      ...series,
      ...withRange({ ...series, to: '2027-01-01' }, ['a', 'b'], newId)
    };

    expect(afterSave(shorter, sent).removedDays.map((m) => m.id)).toEqual(['m2', 'm3']);
  });
});

describe('toSeveralDays', () => {
  it('starts the series at the date and time, keeping the mealtime’s id and attendees', () => {
    expect(toSeveralDays({ ...draft, date: '2027-01-02', time: '12:00' })).toEqual({
      several: true,
      to: '2027-01-02',
      mealtimes: [
        { id: 'm1', at: '2027-01-02T12:00', attendeeIds: ['b', 'gone', 'a'], cookIds: [] }
      ]
    });
  });

  it('keeps the mealtime as it was while the date or time is unfinished', () => {
    for (const unfinished of [
      { date: '', time: '18:30' },
      { date: '2027-02-30', time: '18:30' },
      { date: '2027-01-02', time: '' }
    ]) {
      expect(toSeveralDays({ ...draft, ...unfinished })).toEqual({
        several: true,
        to: unfinished.date,
        mealtimes: draft.mealtimes
      });
    }
  });

  it('has no mealtimes while neither the date nor the mealtime has a valid one', () => {
    const never = {
      ...draft,
      date: '',
      mealtimes: [{ id: 'm1', at: '', attendeeIds: ['a'], cookIds: [] }]
    };
    expect(toSeveralDays(never).mealtimes).toEqual([]);
  });
});

describe('away dates', () => {
  const attendees = [
    { id: 'a', name: 'Ann', awayDates: [] },
    { id: 'b', name: 'Bob', awayDates: [{ from: '2027-01-04', to: '2027-01-04' }] }
  ];

  it('withRange leaves attendees away on a new day out of it', () => {
    const next = withRange({ ...series, to: '2027-01-05' }, ['a', 'b'], newId, attendees);
    expect(next.mealtimes.slice(3).map((m) => [m.at, m.attendeeIds])).toEqual([
      ['2027-01-04T18:30', []],
      ['2027-01-05T18:30', ['b']]
    ]);
  });

  it('severalDays leaves them out of a gap day it fills', () => {
    const mealtimes = [
      { id: 'x', at: '2027-01-03T12:00', attendeeIds: ['a', 'b'], cookIds: [] },
      { id: 'y', at: '2027-01-05T12:00', attendeeIds: ['a', 'b'], cookIds: [] }
    ];
    expect(severalDays(mealtimes, ['a', 'b'], newId, attendees).mealtimes[1]?.attendeeIds).toEqual([
      'a'
    ]);
  });
});
