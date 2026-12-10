import { describe, expect, it, vi } from 'vitest';
import { ApiError, type ApiClient } from '#lib/api/core.js';
import type { components } from '#lib/api/types.js';
import { factsBuilder } from '#lib/engine/test/facts-builder.js';
import type { Replay } from './api.js';
import { listAttendees, updateAttendee } from './attendees.js';
import type { ToolResult } from './tools.js';

type HolidayFacts = components['schemas']['HolidayFacts'];

const caller = { sub: 'user-1', token: 'the-token' };

const annSub = '0193a000-0000-7000-8000-0000000000a1';
const bobSub = '0193a000-0000-7000-8000-0000000000b2';
const goneSub = '0193a000-0000-7000-8000-0000000000c3';

const member = (userSub: string) => ({
  userSub,
  version: 1,
  updatedAt: '2027-01-01T00:00:00Z',
  updatedBy: 'test-user'
});

/** A replay answering the holiday and `/users` GETs. */
function replaying(facts: HolidayFacts, users = [{ sub: annSub, name: 'Ann Smith' }]) {
  const get = vi.fn((path: string, params?: { holidayId?: string }) => {
    if (path === '/users') return Promise.resolve({ users });
    if (path === '/holidays/{holidayId}' && params?.holidayId === facts.holiday.id) {
      return Promise.resolve(facts);
    }
    return Promise.reject(new ApiError(404, 'not-found', 'raw'));
  });
  const unused = () => Promise.reject(new Error('not replayed'));
  const tokens: string[] = [];
  const replay: Replay = (token) => {
    tokens.push(token);
    return { get, put: unused, del: unused } as unknown as ApiClient;
  };
  return Object.assign(replay, { get, tokens });
}

const body = (result: ToolResult): unknown => {
  expect(result.isError).toBeUndefined();
  return JSON.parse(result.content[0]?.text ?? '');
};

/** Cat, Ann and Bob, in that order: Ann is vegetarian and away on the 3rd and 5th–6th. */
function sampleHoliday() {
  const b = factsBuilder({ startDate: '2027-01-01', endDate: '2027-01-07' });
  const [cat, ann, bob] = b.attendees('Cat', 'Ann', 'Bob');
  const { facts } = b.build();
  facts.attendees = facts.attendees.map((attendee) =>
    attendee.id === ann
      ? {
          ...attendee,
          dietaryNeeds: ['vegetarian'],
          awayDates: [
            { from: '2027-01-03', to: '2027-01-03' },
            { from: '2027-01-05', to: '2027-01-06' }
          ]
        }
      : attendee
  );
  const withMembers: HolidayFacts = { ...facts, members: [member(annSub)] };
  return { facts: withMembers, ids: { cat, ann, bob } };
}

describe('list_attendees', () => {
  it('is read-only and requires a holidayId', () => {
    const tool = listAttendees(replaying(sampleHoliday().facts));
    expect(tool.name).toBe('list_attendees');
    expect(tool.annotations).toMatchObject({ readOnlyHint: true });
    expect(tool.inputSchema.required).toEqual(['holidayId']);
    expect(tool.inputSchema.additionalProperties).toBe(false);
  });

  it('lists the holiday’s dates and each attendee in the holiday’s order, with needs and away dates', async () => {
    const { facts, ids } = sampleHoliday();
    const replay = replaying(facts);
    const result = await listAttendees(replay).run({ holidayId: facts.holiday.id }, caller);
    expect(body(result)).toEqual({
      holiday: {
        id: facts.holiday.id,
        name: 'Test holiday',
        startDate: '2027-01-01',
        endDate: '2027-01-07'
      },
      attendees: [
        { id: ids.cat, name: 'Cat', dietaryNeeds: [], awayDates: [] },
        {
          id: ids.ann,
          name: 'Ann',
          dietaryNeeds: ['vegetarian'],
          awayDates: [
            { from: '2027-01-03', to: '2027-01-03' },
            { from: '2027-01-05', to: '2027-01-06' }
          ]
        },
        { id: ids.bob, name: 'Bob', dietaryNeeds: [], awayDates: [] }
      ],
      members: ['Ann Smith']
    });
    expect(replay.tokens.every((token) => token === 'the-token')).toBe(true);
    expect(replay.get).toHaveBeenCalledWith('/holidays/{holidayId}', {
      holidayId: facts.holiday.id
    });
    expect(replay.get).toHaveBeenCalledWith('/users');
  });

  it('gives dietary needs in the app’s order', async () => {
    const { facts, ids } = sampleHoliday();
    facts.attendees = facts.attendees.map((attendee) =>
      attendee.id === ids.bob
        ? { ...attendee, dietaryNeeds: ['lactose-intolerant', 'vegetarian'] }
        : attendee
    );
    const result = await listAttendees(replaying(facts)).run(
      { holidayId: facts.holiday.id },
      caller
    );
    expect(body(result)).toMatchObject({
      attendees: [{}, {}, { name: 'Bob', dietaryNeeds: ['vegetarian', 'lactose-intolerant'] }]
    });
  });

  it('gives an attendee’s custom initials, and leaves them out when automatic', async () => {
    const { facts, ids } = sampleHoliday();
    facts.attendees = facts.attendees.map((attendee) =>
      attendee.id === ids.ann ? { ...attendee, initials: 'as' } : attendee
    );
    const result = await listAttendees(replaying(facts)).run(
      { holidayId: facts.holiday.id },
      caller
    );
    const { attendees } = body(result) as { attendees: Record<string, unknown>[] };
    expect(attendees[1]).toMatchObject({ name: 'Ann', initials: 'as' });
    expect(attendees[0]).not.toHaveProperty('initials');
    expect(attendees[2]).not.toHaveProperty('initials');
  });

  it('gives an attendee’s note, and leaves it out when there is none', async () => {
    const { facts, ids } = sampleHoliday();
    facts.attendees = facts.attendees.map((attendee) =>
      attendee.id === ids.ann ? { ...attendee, note: 'hates mushrooms' } : attendee
    );
    const result = await listAttendees(replaying(facts)).run(
      { holidayId: facts.holiday.id },
      caller
    );
    const { attendees } = body(result) as { attendees: Record<string, unknown>[] };
    expect(attendees[1]).toMatchObject({ name: 'Ann', note: 'hates mushrooms' });
    expect(attendees[0]).not.toHaveProperty('note');
    expect(attendees[2]).not.toHaveProperty('note');
  });

  it('describes the note', () => {
    expect(listAttendees(replaying(sampleHoliday().facts)).description).toMatch(/note/);
  });

  it('says absent initials are the app’s automatic ones', () => {
    const tool = listAttendees(replaying(sampleHoliday().facts));
    expect(tool.description).toMatch(/initials/);
    expect(tool.description).toMatch(/automatic/);
  });

  it('lists members by name, a member with no user record as the People page does', async () => {
    const { facts } = sampleHoliday();
    const withMembers = { ...facts, members: [member(bobSub), member(goneSub), member(annSub)] };
    const result = await listAttendees(
      replaying(withMembers, [
        { sub: annSub, name: 'Ann Smith' },
        { sub: bobSub, name: 'Bob Jones' }
      ])
    ).run({ holidayId: facts.holiday.id }, caller);
    expect(body(result)).toMatchObject({
      members: ['Bob Jones', 'Unknown user', 'Ann Smith']
    });
  });

  it('says “no such holiday” for one the caller can’t see', async () => {
    const replay = replaying(sampleHoliday().facts);
    const holidayId = '0193a000-0000-7000-8000-00000000dead';
    const result = await listAttendees(replay).run({ holidayId }, caller);
    expect(result.isError).toBe(true);
    expect(result.content[0]?.text).toMatch(/no such holiday/i);
    expect(result.content[0]?.text).toContain(holidayId);
    expect(result.content[0]?.text).not.toContain('raw');
  });

  it('asks for a holidayId when it’s missing or not an ID, before fetching anything', async () => {
    const replay = replaying(sampleHoliday().facts);
    for (const args of [{}, { holidayId: 'nope' }]) {
      const result = await listAttendees(replay).run(args, caller);
      expect(result.isError).toBe(true);
      expect(result.content[0]?.text).toMatch(/holidayId/);
    }
    expect(replay.get).not.toHaveBeenCalled();
  });
});

describe('update_attendee', () => {
  /** The sample holiday, whose attendee PUTs answer with `put`. */
  function writable(
    put: (path: string, params: { id: string }, sent: unknown) => Promise<unknown> = (
      _path,
      params,
      sent
    ) =>
      Promise.resolve({
        id: params.id,
        ...(sent as object),
        version: (sent as { version: number }).version + 1,
        updatedAt: '2027-01-05T00:00:00Z',
        updatedBy: 'user-1'
      })
  ) {
    const sample = sampleHoliday();
    const base = replaying(sample.facts);
    const puts = vi.fn(put);
    const replay: Replay = (token) => ({ ...base(token), put: puts }) as never as ApiClient;
    return { ...sample, holidayId: sample.facts.holiday.id, replay, puts, get: base.get };
  }

  const errorText = (result: ToolResult) => {
    expect(result.isError).toBe(true);
    return result.content[0]?.text ?? '';
  };

  const annAway = [
    { from: '2027-01-03', to: '2027-01-03' },
    { from: '2027-01-05', to: '2027-01-06' }
  ];

  it('is a write taking the attendee and the fields to change', () => {
    const tool = updateAttendee(writable().replay);
    expect(tool.name).toBe('update_attendee');
    expect(tool.annotations).toMatchObject({ readOnlyHint: false, destructiveHint: true });
    expect(Object.keys(tool.inputSchema.properties)).toEqual([
      'holidayId',
      'attendeeId',
      'name',
      'initials',
      'dietaryNeeds',
      'awayDates',
      'addAwayDates',
      'removeAwayDates',
      'note'
    ]);
    expect(tool.inputSchema.required).toEqual(['holidayId', 'attendeeId']);
  });

  it('renames an attendee, sending the stored rest under its version', async () => {
    const w = writable();
    const result = await updateAttendee(w.replay).run(
      { holidayId: w.holidayId, attendeeId: w.ids.ann, name: '  Annie ' },
      caller
    );
    expect(w.puts).toHaveBeenCalledWith(
      '/holidays/{holidayId}/attendees/{id}',
      { holidayId: w.holidayId, id: w.ids.ann },
      { name: 'Annie', awayDates: annAway, dietaryNeeds: ['vegetarian'], note: '', version: 1 }
    );
    expect(body(result)).toEqual({
      attendee: { id: w.ids.ann, name: 'Annie', dietaryNeeds: ['vegetarian'], awayDates: annAway }
    });
  });

  it('sets dietary needs, in the app’s order with none repeated', async () => {
    const w = writable();
    await updateAttendee(w.replay).run(
      {
        holidayId: w.holidayId,
        attendeeId: w.ids.ann,
        dietaryNeeds: ['lactose-intolerant', 'vegetarian', 'lactose-intolerant']
      },
      caller
    );
    expect(w.puts.mock.calls[0]?.[2]).toEqual({
      name: 'Ann',
      awayDates: annAway,
      dietaryNeeds: ['vegetarian', 'lactose-intolerant'],
      note: '',
      version: 1
    });
  });

  /** The writable sample holiday, with Ann's note set to `note`. */
  function withAnnNote(note: string) {
    const w = writable();
    w.facts.attendees = w.facts.attendees.map((attendee) =>
      attendee.id === w.ids.ann ? { ...attendee, note } : attendee
    );
    return w;
  }

  it('sets a note alone, trimmed with line breaks kept, sending the stored rest', async () => {
    const w = withAnnNote('');
    const result = await updateAttendee(w.replay).run(
      {
        holidayId: w.holidayId,
        attendeeId: w.ids.ann,
        note: '  hates mushrooms\nlate on the 2nd \n'
      },
      caller
    );
    expect(w.puts.mock.calls[0]?.[2]).toEqual({
      name: 'Ann',
      awayDates: annAway,
      dietaryNeeds: ['vegetarian'],
      note: 'hates mushrooms\nlate on the 2nd',
      version: 1
    });
    expect(body(result)).toMatchObject({
      attendee: { name: 'Ann', note: 'hates mushrooms\nlate on the 2nd' }
    });
  });

  it('clears a note given as ""', async () => {
    const w = withAnnNote('hates mushrooms');
    const result = await updateAttendee(w.replay).run(
      { holidayId: w.holidayId, attendeeId: w.ids.ann, note: '' },
      caller
    );
    expect(w.puts.mock.calls[0]?.[2]).toMatchObject({ note: '' });
    expect((body(result) as { attendee: object }).attendee).not.toHaveProperty('note');
  });

  it('sends the stored note back when it isn’t given', async () => {
    const w = withAnnNote('hates mushrooms');
    await updateAttendee(w.replay).run(
      { holidayId: w.holidayId, attendeeId: w.ids.ann, name: 'Annie' },
      caller
    );
    expect(w.puts.mock.calls[0]?.[2]).toMatchObject({ name: 'Annie', note: 'hates mushrooms' });
  });

  it('takes a note of 500 characters after trimming, counting characters not UTF-16 units', async () => {
    const w = writable();
    const note = ` ${'🍄'.repeat(500)} `;
    await updateAttendee(w.replay).run(
      { holidayId: w.holidayId, attendeeId: w.ids.ann, note },
      caller
    );
    expect(w.puts.mock.calls[0]?.[2]).toMatchObject({ note: '🍄'.repeat(500) });
  });

  it('describes the note as only a note', () => {
    const tool = updateAttendee(writable().replay);
    expect(tool.description).toMatch(/note/);
    expect(JSON.stringify(tool.inputSchema.properties.note)).toMatch(/500/);
  });

  it('clears dietary needs given as []', async () => {
    const w = writable();
    await updateAttendee(w.replay).run(
      { holidayId: w.holidayId, attendeeId: w.ids.ann, dietaryNeeds: [] },
      caller
    );
    expect(w.puts.mock.calls[0]?.[2]).toMatchObject({ dietaryNeeds: [] });
  });

  it('sets away dates, and says existing mealtimes are unchanged', async () => {
    const w = writable();
    const result = await updateAttendee(w.replay).run(
      {
        holidayId: w.holidayId,
        attendeeId: w.ids.bob,
        awayDates: [
          { from: '2027-01-06', to: '2027-01-07' },
          { from: '2027-01-02', to: '2027-01-02' }
        ]
      },
      caller
    );
    expect(w.puts.mock.calls[0]?.[2]).toEqual({
      name: 'Bob',
      awayDates: [
        { from: '2027-01-02', to: '2027-01-02' },
        { from: '2027-01-06', to: '2027-01-07' }
      ],
      dietaryNeeds: [],
      note: '',
      version: 1
    });
    const answer = body(result) as { note: string };
    expect(answer.note).toMatch(/mealtimes/);
    expect(answer.note).toMatch(/get_meals/);
    expect(answer.note).toMatch(/update_mealtime/);
  });

  it('adds and removes away date ranges, as the People page does', async () => {
    const w = writable();
    await updateAttendee(w.replay).run(
      {
        holidayId: w.holidayId,
        attendeeId: w.ids.ann,
        addAwayDates: [
          { from: '2027-01-01', to: '2027-01-02' },
          { from: '2027-01-03', to: '2027-01-03' }
        ],
        removeAwayDates: [{ from: '2027-01-05', to: '2027-01-06' }]
      },
      caller
    );
    expect(w.puts.mock.calls[0]?.[2]).toMatchObject({
      awayDates: [
        { from: '2027-01-01', to: '2027-01-02' },
        { from: '2027-01-03', to: '2027-01-03' }
      ]
    });
  });

  /** The writable sample holiday, with Ann's custom initials stored as "as". */
  function withAnnInitials() {
    const w = writable();
    w.facts.attendees = w.facts.attendees.map((attendee) =>
      attendee.id === w.ids.ann ? { ...attendee, initials: 'as' } : attendee
    );
    return w;
  }

  it('sets custom initials, trimmed, and returns them', async () => {
    const w = writable();
    const result = await updateAttendee(w.replay).run(
      { holidayId: w.holidayId, attendeeId: w.ids.bob, initials: ' bj ' },
      caller
    );
    expect(w.puts.mock.calls[0]?.[2]).toEqual({
      name: 'Bob',
      initials: 'bj',
      awayDates: [],
      dietaryNeeds: [],
      note: '',
      version: 1
    });
    expect(body(result)).toEqual({
      attendee: { id: w.ids.bob, name: 'Bob', initials: 'bj', dietaryNeeds: [], awayDates: [] }
    });
  });

  it.each([
    ['null', null],
    ['blank', '  ']
  ])('clears custom initials given as %s, back to automatic', async (_name, initials) => {
    const w = withAnnInitials();
    const result = await updateAttendee(w.replay).run(
      { holidayId: w.holidayId, attendeeId: w.ids.ann, initials },
      caller
    );
    const sent = w.puts.mock.calls[0]?.[2];
    expect(sent).toEqual({
      name: 'Ann',
      awayDates: annAway,
      dietaryNeeds: ['vegetarian'],
      note: '',
      version: 1
    });
    expect(sent).not.toHaveProperty('initials');
    expect((body(result) as { attendee: object }).attendee).not.toHaveProperty('initials');
  });

  it.each([
    ['a rename', { name: 'Annie' }],
    ['dietary needs', { dietaryNeeds: [] }],
    ['away dates', { awayDates: [] }],
    ['added away dates', { addAwayDates: [{ from: '2027-01-01', to: '2027-01-01' }] }],
    ['removed away dates', { removeAwayDates: [{ from: '2027-01-03', to: '2027-01-03' }] }]
  ])('keeps stored initials on %s', async (_name, extra) => {
    const w = withAnnInitials();
    const result = await updateAttendee(w.replay).run(
      { holidayId: w.holidayId, attendeeId: w.ids.ann, ...extra },
      caller
    );
    expect(w.puts.mock.calls[0]?.[2]).toMatchObject({ initials: 'as' });
    expect(body(result)).toMatchObject({ attendee: { initials: 'as' } });
  });

  it('sends no initials for an attendee with automatic ones when they aren’t given', async () => {
    const w = writable();
    await updateAttendee(w.replay).run(
      { holidayId: w.holidayId, attendeeId: w.ids.ann, name: 'Annie' },
      caller
    );
    expect(w.puts.mock.calls[0]?.[2]).not.toHaveProperty('initials');
  });

  it('passes the API’s reason on for initials it refuses', async () => {
    const w = writable(() =>
      Promise.reject(new ApiError(400, 'validation', 'initials must be 1 or 2 letters or digits'))
    );
    const result = await updateAttendee(w.replay).run(
      { holidayId: w.holidayId, attendeeId: w.ids.ann, initials: 'ABC' },
      caller
    );
    expect(w.puts.mock.calls[0]?.[2]).toMatchObject({ initials: 'ABC' });
    expect(errorText(result)).toMatch(/initials must be 1 or 2 letters or digits/);
  });

  it.each([
    ['nothing to change', {}, /Nothing to change.*initials.*note/],
    ['a note that isn’t text', { note: 7 }, /note must be text of at most 500 characters/],
    ['a null note', { note: null }, /note must be text/],
    ['a note of 501 characters', { note: 'x'.repeat(501) }, /note must be text of at most 500/],
    ['initials that aren’t text', { initials: 7 }, /initials must be/],
    ['an empty name', { name: ' ' }, /name must be a name/],
    ['an unknown need', { dietaryNeeds: ['vegan'] }, /dietaryNeeds must be a list of.*vegetarian/],
    [
      'a range with to before from',
      { awayDates: [{ from: '2027-01-04', to: '2027-01-03' }] },
      /to.*on or after.*from/
    ],
    [
      'a range that isn’t dates',
      { addAwayDates: [{ from: 'Jan 3', to: '2027-01-03' }] },
      /addAwayDates.*YYYY-MM-DD/
    ],
    [
      'awayDates with addAwayDates',
      {
        awayDates: [],
        addAwayDates: [{ from: '2027-01-03', to: '2027-01-03' }]
      },
      /awayDates.*or/
    ]
  ])('refuses %s before reading anything', async (_name, extra, message) => {
    const w = writable();
    const result = await updateAttendee(w.replay).run(
      { holidayId: w.holidayId, attendeeId: w.ids.ann, ...extra },
      caller
    );
    expect(errorText(result)).toMatch(message);
    expect(w.get).not.toHaveBeenCalled();
    expect(w.puts).not.toHaveBeenCalled();
  });

  it('refuses more than 50 away date ranges with nothing sent', async () => {
    const w = writable();
    const ranges = Array.from({ length: 49 }, (_, i) => {
      const day = `2027-02-${String((i % 28) + 1).padStart(2, '0')}`;
      return { from: day, to: i < 28 ? day : '2027-03-01' };
    });
    const result = await updateAttendee(w.replay).run(
      { holidayId: w.holidayId, attendeeId: w.ids.ann, addAwayDates: ranges },
      caller
    );
    expect(errorText(result)).toMatch(/50/);
    expect(w.puts).not.toHaveBeenCalled();
  });

  it('refuses removing a range the attendee doesn’t have, naming list_attendees', async () => {
    const w = writable();
    const result = await updateAttendee(w.replay).run(
      {
        holidayId: w.holidayId,
        attendeeId: w.ids.ann,
        removeAwayDates: [{ from: '2027-01-05', to: '2027-01-05' }]
      },
      caller
    );
    const text = errorText(result);
    expect(text).toMatch(/Ann isn’t away from 2027-01-05 to 2027-01-05/);
    expect(text).toMatch(/list_attendees/);
    expect(w.puts).not.toHaveBeenCalled();
  });

  it('refuses an unknown attendee with nothing sent, naming list_attendees', async () => {
    const w = writable();
    const attendeeId = '0193a000-0000-7000-8000-00000000beef';
    const result = await updateAttendee(w.replay).run(
      { holidayId: w.holidayId, attendeeId, name: 'Zed' },
      caller
    );
    const text = errorText(result);
    expect(text).toContain(attendeeId);
    expect(text).toMatch(/list_attendees/);
    expect(w.puts).not.toHaveBeenCalled();
  });

  it('says an unknown holiday is no such holiday', async () => {
    const w = writable();
    const result = await updateAttendee(w.replay).run(
      { holidayId: '0193a000-0000-7000-8000-00000000dead', attendeeId: w.ids.ann, name: 'A' },
      caller
    );
    expect(errorText(result)).toMatch(/No such holiday/);
  });

  it('on a version conflict says nothing was saved and to call it again, without retrying', async () => {
    const w = writable(() => Promise.reject(new ApiError(409, 'version-conflict', 'stale')));
    const result = await updateAttendee(w.replay).run(
      { holidayId: w.holidayId, attendeeId: w.ids.ann, name: 'Annie' },
      caller
    );
    const text = errorText(result);
    expect(text).toMatch(/someone else changed this attendee/i);
    expect(text).toMatch(/nothing was saved/);
    expect(text).toMatch(/update_attendee again/);
    expect(w.puts).toHaveBeenCalledTimes(1);
  });
});
