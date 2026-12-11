import { describe, expect, it } from 'vitest';
import {
  addAwayDates,
  awayCooks,
  awayEaters,
  awayRangeErrors,
  isAwayOn,
  leaveOutAway,
  removeAwayDates
} from './away.js';

const ann = { id: 'ann', name: 'Ann', awayDates: [] };
const sam = {
  id: 'sam',
  name: 'Sam',
  awayDates: [
    { from: '2026-12-16', to: '2026-12-17' },
    { from: '2026-12-24', to: '2026-12-24' }
  ]
};
/** Stored before away dates existed. */
const old = { id: 'old', name: 'Old' };

describe('isAwayOn', () => {
  it('is true on any day of a range, inclusive', () => {
    expect(isAwayOn(sam, '2026-12-16')).toBe(true);
    expect(isAwayOn(sam, '2026-12-17')).toBe(true);
    expect(isAwayOn(sam, '2026-12-24')).toBe(true);
  });

  it('is false outside every range', () => {
    expect(isAwayOn(sam, '2026-12-15')).toBe(false);
    expect(isAwayOn(sam, '2026-12-18')).toBe(false);
    expect(isAwayOn(ann, '2026-12-16')).toBe(false);
  });

  it('treats missing away dates as none', () => {
    expect(isAwayOn(old, '2026-12-16')).toBe(false);
  });
});

describe('leaveOutAway', () => {
  it('leaves out attendees away on the date, keeping the order', () => {
    expect(leaveOutAway(['sam', 'ann', 'old'], [ann, sam, old], '2026-12-16')).toEqual([
      'ann',
      'old'
    ]);
  });

  it('keeps everyone on a day no one is away', () => {
    expect(leaveOutAway(['sam', 'ann'], [ann, sam], '2026-12-20')).toEqual(['sam', 'ann']);
  });

  it('keeps IDs that aren’t attendees any more', () => {
    expect(leaveOutAway(['gone'], [ann], '2026-12-16')).toEqual(['gone']);
  });
});

describe('awayEaters', () => {
  it('lists the eaters away on the mealtime’s date, in the holiday’s order', () => {
    const bob = { ...sam, id: 'bob', name: 'Bob' };
    expect(
      awayEaters({ at: '2026-12-16T18:30', attendeeIds: ['sam', 'ann', 'bob'] }, [bob, ann, sam])
    ).toEqual([bob, sam]);
  });

  it('is empty when no eater is away', () => {
    expect(awayEaters({ at: '2026-12-16T18:30', attendeeIds: ['ann'] }, [ann, sam])).toEqual([]);
    expect(awayEaters({ at: '2026-12-18T18:30', attendeeIds: ['sam'] }, [ann, sam])).toEqual([]);
  });

  it('ignores an unfinished time', () => {
    expect(awayEaters({ at: '', attendeeIds: ['sam'] }, [sam])).toEqual([]);
  });
});

describe('awayCooks', () => {
  const bob = { ...sam, id: 'bob', name: 'Bob' };
  const at = '2026-12-16T18:30';

  it('lists the cooks away on the mealtime’s date, in the holiday’s order, each once', () => {
    expect(awayCooks({ at, cookIds: ['sam', 'ann', 'bob', 'sam'] }, [bob, ann, sam])).toEqual([
      bob,
      sam
    ]);
  });

  it('flags a cook who isn’t eating, and not an eater who isn’t cooking', () => {
    const mealtime = { at, attendeeIds: ['bob'], cookIds: ['sam'] };
    expect(awayCooks(mealtime, [bob, sam])).toEqual([sam]);
  });

  it('is empty when no cook is away, and leaves out IDs that are not attendees', () => {
    expect(awayCooks({ at, cookIds: ['ann', 'gone'] }, [ann, sam])).toEqual([]);
    expect(awayCooks({ at: '2026-12-18T18:30', cookIds: ['sam'] }, [ann, sam])).toEqual([]);
    expect(awayCooks({ at, cookIds: [] }, [sam, old])).toEqual([]);
  });

  it('ignores an unfinished time', () => {
    expect(awayCooks({ at: '', cookIds: ['sam'] }, [sam])).toEqual([]);
  });
});

describe('addAwayDates', () => {
  it('adds a range in date order', () => {
    expect(addAwayDates(sam.awayDates, { from: '2026-12-20', to: '2026-12-21' })).toEqual([
      { from: '2026-12-16', to: '2026-12-17' },
      { from: '2026-12-20', to: '2026-12-21' },
      { from: '2026-12-24', to: '2026-12-24' }
    ]);
  });

  it('doesn’t repeat a range it already has', () => {
    expect(addAwayDates(sam.awayDates, { from: '2026-12-24', to: '2026-12-24' })).toEqual(
      sam.awayDates
    );
  });

  it('starts from none', () => {
    expect(addAwayDates(undefined, { from: '2026-12-24', to: '2026-12-25' })).toEqual([
      { from: '2026-12-24', to: '2026-12-25' }
    ]);
  });
});

describe('removeAwayDates', () => {
  it('removes one range', () => {
    expect(removeAwayDates(sam.awayDates, { from: '2026-12-16', to: '2026-12-17' })).toEqual([
      { from: '2026-12-24', to: '2026-12-24' }
    ]);
  });
});

describe('awayRangeErrors', () => {
  it('accepts one day, or a range', () => {
    expect(awayRangeErrors({ from: '2026-12-16', to: '2026-12-16' })).toEqual({});
    expect(awayRangeErrors({ from: '2026-12-16', to: '2027-01-02' })).toEqual({});
  });

  it('needs both dates', () => {
    expect(awayRangeErrors({ from: '', to: '' })).toEqual({
      from: 'dateRequired',
      to: 'dateRequired'
    });
  });

  it('needs to on or after from', () => {
    expect(awayRangeErrors({ from: '2026-12-16', to: '2026-12-15' })).toEqual({
      to: 'toBeforeFrom'
    });
  });
});
