import { describe, expect, it } from 'vitest';
import type { Schemas } from '#lib/api/client.js';
import { t } from '#lib/i18n/en.js';
import { meta } from '#lib/test/api.js';
import { SHOP_SECTIONS } from '#lib/model/sections.js';
import {
  draftFromTrip,
  hasErrors,
  newTripDraft,
  nextWholeHour,
  tripErrors,
  tripDeleteMessage,
  tripFields,
  type TripDraft
} from './trip-draft.js';

const draft = (overrides: Partial<TripDraft> = {}): TripDraft => ({
  name: 'Big shop',
  date: '2027-01-02',
  time: '10:00',
  sections: [...SHOP_SECTIONS],
  status: 'planned',
  ...overrides
});

describe('nextWholeHour', () => {
  it('is the next whole hour after now', () => {
    expect(nextWholeHour('2026-12-26T09:41')).toBe('2026-12-26T10:00');
    expect(nextWholeHour('2026-12-26T09:01')).toBe('2026-12-26T10:00');
  });

  it('is an hour on from exactly on the hour', () => {
    expect(nextWholeHour('2026-12-26T10:00')).toBe('2026-12-26T11:00');
  });

  it('moves to the next day after 23:00', () => {
    expect(nextWholeHour('2026-12-31T23:15')).toBe('2027-01-01T00:00');
  });
});

describe('newTripDraft', () => {
  it('is a “Shopping trip” at the next whole hour, covering every section', () => {
    expect(newTripDraft('2026-12-26T09:41')).toEqual({
      name: 'Shopping trip',
      date: '2026-12-26',
      time: '10:00',
      sections: [...SHOP_SECTIONS],
      status: 'planned'
    });
  });

  it('takes a ?new= time over the next whole hour', () => {
    expect(newTripDraft('2026-12-26T09:41', '2027-01-01T16:30')).toMatchObject({
      date: '2027-01-01',
      time: '16:30'
    });
  });

  it('covers only the ?new= sections, in SHOP_SECTIONS order, ignoring unknown ones', () => {
    expect(
      newTripDraft('2026-12-26T09:41', '2027-01-01T16:30', 'dairy,nope,produce').sections
    ).toEqual(['produce', 'dairy']);
  });

  it('covers every section when no ?new= section is known', () => {
    for (const sections of [null, '', 'nope', ',']) {
      expect(newTripDraft('2026-12-26T09:41', '2027-01-01T16:30', sections).sections).toEqual([
        ...SHOP_SECTIONS
      ]);
    }
  });

  it('ignores a ?new= time that isn’t a LocalDateTime', () => {
    for (const at of ['soon', '2027-02-30T10:00', '2027-01-01T24:00', '2027-01-01']) {
      expect(newTripDraft('2026-12-26T09:41', at)).toMatchObject({
        date: '2026-12-26',
        time: '10:00'
      });
    }
  });
});

describe('draftFromTrip', () => {
  it('copies a stored trip', () => {
    const trip: Schemas['ShoppingTrip'] = {
      id: '0190a0b0-0000-7000-8000-0000000000f1',
      name: 'Corner dairy',
      at: '2026-12-29T09:00',
      sections: ['dairy', 'bakery'],
      status: 'planned',
      version: 3,
      ...meta
    };

    expect(draftFromTrip(trip)).toEqual({
      name: 'Corner dairy',
      date: '2026-12-29',
      time: '09:00',
      sections: ['dairy', 'bakery'],
      status: 'planned'
    });
  });
});

describe('tripErrors', () => {
  it('passes a good draft', () => {
    expect(hasErrors(tripErrors(draft()))).toBe(false);
  });

  it('needs a name of at most 100 characters', () => {
    expect(tripErrors(draft({ name: '  ' })).name).toBe('nameRequired');
    expect(tripErrors(draft({ name: 'a'.repeat(101) })).name).toBe('nameTooLong');
    expect(tripErrors(draft({ name: 'a'.repeat(100) })).name).toBeUndefined();
  });

  it('needs at least one section', () => {
    const errors = tripErrors(draft({ sections: [] }));

    expect(errors.sections).toBe('sectionsRequired');
    expect(hasErrors(errors)).toBe(true);
  });

  it('needs a date and a time', () => {
    expect(tripErrors(draft({ date: '' })).date).toBe('dateRequired');
    expect(tripErrors(draft({ time: '' })).time).toBe('timeRequired');
  });
});

describe('tripFields', () => {
  it('sends a planned trip, its name trimmed', () => {
    expect(tripFields(draft({ name: '  Big shop ' }))).toEqual({
      name: 'Big shop',
      at: '2027-01-02T10:00',
      sections: [...SHOP_SECTIONS],
      status: 'planned'
    });
  });

  it('sends the sections in SHOP_SECTIONS order', () => {
    expect(tripFields(draft({ sections: ['pantry', 'dairy', 'bakery'] })).sections).toEqual([
      'bakery',
      'dairy',
      'pantry'
    ]);
  });
});

describe('the stored status', () => {
  const doneTrip: Schemas['ShoppingTrip'] = {
    id: '0190a0b0-0000-7000-8000-0000000000f1',
    name: 'Big shop',
    at: '2026-12-27T10:00',
    sections: ['bakery'],
    status: 'done',
    version: 4,
    ...meta
  };

  it('is kept when editing a done trip, so a rename doesn’t reopen it', () => {
    const edited = { ...draftFromTrip(doneTrip), name: 'Huge shop' };

    expect(tripFields(edited)).toMatchObject({ name: 'Huge shop', status: 'done' });
  });

  it('is planned for a new trip', () => {
    expect(tripFields(newTripDraft('2026-12-26T09:41')).status).toBe('planned');
  });
});

describe('tripDeleteMessage', () => {
  it('says nothing of purchases when there are none', () => {
    expect(tripDeleteMessage(0)).toBe(t('trips.sheet.deleteMessage'));
  });

  it('counts one recorded purchase', () => {
    expect(tripDeleteMessage(1)).toBe(
      'This removes the trip and its shopping list. Its 1 recorded purchase will stop counting. It can’t be undone.'
    );
  });

  it('counts several recorded purchases', () => {
    expect(tripDeleteMessage(3)).toBe(
      'This removes the trip and its shopping list. Its 3 recorded purchases will stop counting. It can’t be undone.'
    );
  });
});
