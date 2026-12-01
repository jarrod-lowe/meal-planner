import { describe, expect, it, vi } from 'vitest';
import type { components } from '#lib/api/types.js';
import { createTools, listHolidays } from './tools.js';
import { ReplayError, type Replay } from './replay.js';

type Holiday = components['schemas']['Holiday'];

const caller = { sub: 'user-1', token: 'the-token' };

const holiday = (overrides: Partial<Holiday>): Holiday => ({
  id: '0193a000-0000-7000-8000-000000000001',
  name: 'Beach house',
  timeZone: 'Pacific/Auckland',
  startDate: '2027-01-02',
  endDate: '2027-01-09',
  version: 3,
  updatedAt: '2026-11-01T00:00:00Z',
  updatedBy: 'user-1',
  ...overrides
});

function replaying(get: Replay['get']): Replay {
  return { get };
}

describe('list_holidays', () => {
  it('is read-only and takes no arguments', () => {
    const tool = listHolidays(replaying(() => Promise.resolve({ holidays: [] })));
    expect(tool.name).toBe('list_holidays');
    expect(tool.inputSchema).toEqual({
      type: 'object',
      properties: {},
      additionalProperties: false
    });
    expect(tool.annotations).toMatchObject({ readOnlyHint: true });
  });

  it('replays GET /holidays with the caller’s token', async () => {
    const get = vi.fn(() => Promise.resolve({ holidays: [] }));
    await listHolidays({ get }).run({}, caller);
    expect(get).toHaveBeenCalledWith('/holidays', 'the-token');
  });

  it('renders each holiday compactly: id, name, dates and time zone, by start date', async () => {
    const later = holiday({
      id: '0193a000-0000-7000-8000-000000000002',
      name: 'Ski trip',
      startDate: '2027-07-10',
      endDate: '2027-07-17',
      timeZone: 'Pacific/Auckland'
    });
    const replay = replaying(() => Promise.resolve({ holidays: [later, holiday({})] }));
    const result = await listHolidays(replay).run({}, caller);
    expect(result.isError).toBeUndefined();
    expect(JSON.parse(result.content[0]?.text ?? '')).toEqual({
      holidays: [
        {
          id: '0193a000-0000-7000-8000-000000000001',
          name: 'Beach house',
          startDate: '2027-01-02',
          endDate: '2027-01-09',
          timeZone: 'Pacific/Auckland'
        },
        {
          id: '0193a000-0000-7000-8000-000000000002',
          name: 'Ski trip',
          startDate: '2027-07-10',
          endDate: '2027-07-17',
          timeZone: 'Pacific/Auckland'
        }
      ]
    });
  });

  it('says so when there are no holidays', async () => {
    const replay = replaying(() => Promise.resolve({ holidays: [] }));
    const result = await listHolidays(replay).run({}, caller);
    expect(JSON.parse(result.content[0]?.text ?? '')).toEqual({ holidays: [] });
  });

  it.each([
    [401, /sign-in/],
    [403, /access/],
    [404, /found/],
    [500, /problem/],
    [503, /problem/],
    [0, /reach/]
  ])('turns a %i from the API into a tool error with human text', async (status, text) => {
    const replay = replaying(() => Promise.reject(new ReplayError(status, undefined, 'raw')));
    const result = await listHolidays(replay).run({}, caller);
    expect(result.isError).toBe(true);
    expect(result.content[0]?.text).toMatch(text);
    expect(result.content[0]?.text).not.toContain('raw');
  });
});

describe('createTools', () => {
  it('registers list_holidays', () => {
    const tools = createTools(replaying(() => Promise.resolve({ holidays: [] })));
    expect(tools.map((tool) => tool.name)).toEqual(['list_holidays']);
  });
});
