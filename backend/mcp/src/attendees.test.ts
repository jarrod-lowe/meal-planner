import { describe, expect, it, vi } from 'vitest';
import { ApiError, type ApiClient } from '#lib/api/core.js';
import type { components } from '#lib/api/types.js';
import { factsBuilder } from '#lib/engine/test/facts-builder.js';
import type { Replay } from './api.js';
import { listAttendees } from './attendees.js';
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
