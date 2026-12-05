import { describe, expect, it, vi } from 'vitest';
import { ApiError, NetworkError, type ApiClient } from '#lib/api/core.js';
import type { components } from '#lib/api/types.js';
import type { Replay } from './api.js';
import { createTools, listHolidays } from './tools.js';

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

/** A replay whose clients answer GETs with `get`; `tokens` records who called. */
function replaying(get: (path: string, ...params: unknown[]) => Promise<unknown>) {
  const tokens: string[] = [];
  const unused = () => Promise.reject(new Error('not replayed'));
  const replay: Replay = (token) => {
    tokens.push(token);
    return { get, put: unused, del: unused } as unknown as ApiClient;
  };
  return Object.assign(replay, { tokens });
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
    const replay = replaying(get);
    await listHolidays(replay).run({}, caller);
    expect(replay.tokens).toEqual(['the-token']);
    expect(get).toHaveBeenCalledWith('/holidays');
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
    [401, 'unauthorized', /sign-in/],
    [403, 'forbidden', /access/],
    [403, 'not-a-member', /access/],
    [404, 'not-found', /found/],
    [409, 'version-conflict', /status 409/],
    [500, 'internal', /problem/],
    [503, 'internal', /problem/]
  ] as const)(
    'turns a %i %s from the API into a tool error with human text',
    async (status, code, text) => {
      const replay = replaying(() => Promise.reject(new ApiError(status, code, 'raw')));
      const result = await listHolidays(replay).run({}, caller);
      expect(result.isError).toBe(true);
      expect(result.content[0]?.text).toMatch(text);
      expect(result.content[0]?.text).not.toContain('raw');
    }
  );

  it('turns a network failure or timeout into a tool error saying it couldn’t reach the API', async () => {
    const replay = replaying(() => Promise.reject(new NetworkError(new Error('raw'))));
    const result = await listHolidays(replay).run({}, caller);
    expect(result.isError).toBe(true);
    expect(result.content[0]?.text).toMatch(/reach/);
    expect(result.content[0]?.text).not.toContain('raw');
  });

  it('lets anything else propagate', async () => {
    const replay = replaying(() => Promise.reject(new TypeError('a bug')));
    await expect(listHolidays(replay).run({}, caller)).rejects.toThrow('a bug');
  });
});

describe('createTools', () => {
  it('registers list_holidays, the read tools and the write tools', () => {
    const tools = createTools(replaying(() => Promise.resolve({ holidays: [] })));
    expect(tools.map((tool) => tool.name)).toEqual([
      'list_holidays',
      'list_attendees',
      'get_meals',
      'get_trips',
      'get_shopping_list',
      'get_holiday_shopping',
      'get_shortfalls',
      'get_stock',
      'search_catalogue',
      'get_recipe',
      'record_purchase',
      'add_stock',
      'consume_stock',
      'create_recipe',
      'update_recipe',
      'update_ingredient',
      'update_meal',
      'update_mealtime',
      'update_trip',
      'create_meal',
      'delete_meal',
      'create_mealtime',
      'delete_mealtime',
      'create_trip',
      'delete_trip',
      'get_stock_changes',
      'update_stock_change',
      'delete_stock_change',
      'update_attendee',
      'create_ingredient',
      'where_used'
    ]);
  });

  it('describes every tool, and marks the reads read-only and the writes not', () => {
    const tools = createTools(replaying(() => Promise.resolve({ holidays: [] })));
    for (const tool of tools) {
      expect(tool.description.length).toBeGreaterThan(40);
      const reads = /^(list|get|search|where)_/.test(tool.name);
      expect(tool.annotations).toMatchObject({ readOnlyHint: reads });
    }
  });
});
