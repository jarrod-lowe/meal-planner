import { describe, expect, it, vi } from 'vitest';
import { AuthError, type Authenticate } from './auth.js';
import { createHandler, type HttpEvent, type HttpResult } from './handler.js';
import type { Quota } from './quota.js';
import { textResult, type Tool } from './tools.js';

const resource = 'https://meal-planner.example/mcp';
const challenge =
  'Bearer resource_metadata="https://meal-planner.example/.well-known/oauth-protected-resource"';

const echoTool: Tool = {
  name: 'echo',
  description: 'Echoes its argument and the caller',
  inputSchema: { type: 'object', properties: { word: { type: 'string' } } },
  run: (args, context) => Promise.resolve(textResult(`${String(args.word)} from ${context.sub}`))
};

function setup(
  options: {
    authenticate?: Authenticate;
    quota?: Quota;
    now?: () => Date;
  } = {}
) {
  const authenticate =
    options.authenticate ??
    vi.fn<Authenticate>((token) =>
      token === 'good' ? Promise.resolve({ sub: 'user-1', token }) : Promise.reject(new AuthError())
    );
  const quota = options.quota ?? { take: vi.fn<Quota['take']>(() => Promise.resolve(true)) };
  const handler = createHandler({
    resource,
    issuer: 'https://cognito-idp.ap-southeast-2.amazonaws.com/pool',
    authenticate,
    quota,
    tools: [echoTool],
    now: options.now
  });
  return { handler, authenticate, quota };
}

function post(body: unknown, headers: Record<string, string> = {}): HttpEvent {
  return {
    rawPath: '/mcp',
    headers: { authorization: 'Bearer good', 'content-type': 'application/json', ...headers },
    body: typeof body === 'string' ? body : JSON.stringify(body),
    isBase64Encoded: false,
    requestContext: { http: { method: 'POST' } }
  };
}

function rpc(method: string, params?: unknown, id: number | string = 1) {
  return { jsonrpc: '2.0', id, method, ...(params === undefined ? {} : { params }) };
}

function json(result: HttpResult): unknown {
  return JSON.parse(result.body ?? '');
}

function noSessionHeader(result: HttpResult) {
  const names = Object.keys(result.headers ?? {}).map((name) => name.toLowerCase());
  expect(names).not.toContain('mcp-session-id');
}

describe('initialize', () => {
  it('echoes a supported protocol version, with capabilities and serverInfo', async () => {
    const { handler } = setup();
    const result = await handler(
      post(rpc('initialize', { protocolVersion: '2025-11-25', capabilities: {}, clientInfo: {} }))
    );
    expect(result.statusCode).toBe(200);
    expect(result.headers?.['content-type']).toBe('application/json');
    expect(json(result)).toEqual({
      jsonrpc: '2.0',
      id: 1,
      result: {
        protocolVersion: '2025-11-25',
        capabilities: { tools: {} },
        serverInfo: { name: 'meal-planner', version: expect.any(String) as unknown },
        instructions: expect.any(String) as unknown
      }
    });
    noSessionHeader(result);
  });

  it.each(['2025-06-18', '2026-07-28'])('accepts %s, an end of the supported range', async (v) => {
    const { handler } = setup();
    const result = await handler(post(rpc('initialize', { protocolVersion: v })));
    expect(json(result)).toMatchObject({ result: { protocolVersion: v } });
  });

  it.each(['2024-11-05', '2026-12-01', 'banana', undefined])(
    'falls back to 2025-06-18 for %s',
    async (version) => {
      const { handler } = setup();
      const result = await handler(post(rpc('initialize', { protocolVersion: version })));
      expect(json(result)).toMatchObject({ result: { protocolVersion: '2025-06-18' } });
    }
  );

  it('gives instructions that explain the domain terms and the workflow', async () => {
    const { handler } = setup();
    const result = await handler(post(rpc('initialize', { protocolVersion: '2025-06-18' })));
    const { instructions } = (json(result) as { result: { instructions: string } }).result;
    for (const term of ['holiday', 'meal', 'mealtime', 'trip', 'stock', 'shortfall']) {
      expect(instructions.toLowerCase()).toContain(term);
    }
    expect(instructions).toContain('list_holidays');
    expect(instructions).toContain('planned');
    expect(instructions).toContain('done');
  });

  it('explains dietary needs and suitability as notes, not warnings', async () => {
    const { handler } = setup();
    const result = await handler(post(rpc('initialize', { protocolVersion: '2025-06-18' })));
    const { instructions } = (json(result) as { result: { instructions: string } }).result;
    for (const term of [
      'dietary needs',
      'vegetarian',
      'lactose-intolerant',
      'suitability',
      'suits',
      'adaptable',
      'unsuitable',
      'diet notes'
    ]) {
      expect(instructions).toContain(term);
    }
    expect(instructions).toMatch(/not warnings/);
  });

  it('explains keep times, oldest-first use and freshness as advice only', async () => {
    const { handler } = setup();
    const result = await handler(post(rpc('initialize', { protocolVersion: '2025-06-18' })));
    const { instructions } = (json(result) as { result: { instructions: string } }).result;
    expect(instructions).toMatch(/keep time[^.]*how many days[^.]*keeps after it’s bought/i);
    expect(instructions).toMatch(/oldest first/);
    expect(instructions).toMatch(/advice only/i);
    expect(instructions).toMatch(/never changes shopping lists, stock or shortfalls/);
    for (const term of ['keepsDays', 'good through', 'staleUses', 'goesOffUnused', 'batches']) {
      expect(instructions).toContain(term);
    }
    expect(instructions).toMatch(/keepsDays[^.]*null/);
  });

  it('explains cooks and help yourself as only labels, and doesn’t say “the cook” loosely', async () => {
    const { handler } = setup();
    const result = await handler(post(rpc('initialize', { protocolVersion: '2025-06-18' })));
    const { instructions } = (json(result) as { result: { instructions: string } }).result;
    expect(instructions).toMatch(/cooks[^.]*only a label/i);
    expect(instructions).toMatch(/help yourself[^.]*make[^.]*themselves/i);
    expect(instructions).toContain('cookIds');
    expect(instructions).toContain('helpYourself');
    expect(instructions).not.toMatch(/the cook’s|for the cook\b/);
  });

  it('says notes may use a small markdown subset, with tick-boxes ticked only in the app', async () => {
    const { handler } = setup();
    const result = await handler(post(rpc('initialize', { protocolVersion: '2025-06-18' })));
    const { instructions } = (json(result) as { result: { instructions: string } }).result;
    for (const term of [
      'recipe notes',
      'person notes',
      'stock change notes',
      'markdown',
      '- [ ]',
      '*italic*',
      '**bold**',
      'inline code',
      'shows as typed'
    ]) {
      expect(instructions).toContain(term);
    }
    expect(instructions).toMatch(/ticked only in the app’s cooking view/);
    expect(instructions).toMatch(/tools never see or change/);
  });

  it('tells clients about the writes and the retry id', async () => {
    const { handler } = setup();
    const result = await handler(post(rpc('initialize', { protocolVersion: '2025-06-18' })));
    const { instructions } = (json(result) as { result: { instructions: string } }).result;
    for (const tool of [
      'record_purchase',
      'add_stock',
      'consume_stock',
      'get_recipe',
      'create_recipe',
      'update_recipe',
      'update_ingredient'
    ]) {
      expect(instructions).toContain(tool);
    }
    expect(instructions).toMatch(
      /update_ingredient[^\n]*search_catalogue|search_catalogue[^\n]*update_ingredient/
    );
    expect(instructions).toMatch(/retry/i);
    expect(instructions).toMatch(/\bid\b/);
    expect(instructions).toMatch(/finish/);
  });

  it('tells clients about the meal, mealtime and trip edits and where attendee IDs come from', async () => {
    const { handler } = setup();
    const result = await handler(post(rpc('initialize', { protocolVersion: '2025-06-18' })));
    const { instructions } = (json(result) as { result: { instructions: string } }).result;
    for (const tool of ['list_attendees', 'update_meal', 'update_trip', 'update_mealtime']) {
      expect(instructions).toContain(tool);
    }
    expect(instructions).toMatch(/list_attendees[^\n]*attendee IDs/);
    expect(instructions).toMatch(/one mealtime a day/);
    expect(instructions).toMatch(/someone else changed[^\n]*call it again/);
  });

  it('tells clients about the meal, mealtime and trip creates and deletes, and the holiday’s shopping', async () => {
    const { handler } = setup();
    const result = await handler(post(rpc('initialize', { protocolVersion: '2025-06-18' })));
    const { instructions } = (json(result) as { result: { instructions: string } }).result;
    for (const tool of [
      'create_meal',
      'delete_meal',
      'create_mealtime',
      'delete_mealtime',
      'create_trip',
      'delete_trip',
      'get_holiday_shopping'
    ]) {
      expect(instructions).toContain(tool);
    }
    const creates = instructions.split('\n').find((line) => line.startsWith('- Each create'));
    for (const tool of ['create_meal', 'create_mealtime', 'create_trip']) {
      expect(creates).toContain(tool);
    }
    expect(instructions).toMatch(/delete[^\n]*can’t be undone[^\n]*what (it|they) deleted/);
    expect(instructions).toMatch(/done trip[^\n]*purchases[^\n]*can’t be deleted/);
    expect(instructions).toMatch(/get_holiday_shopping[^\n]*every trip/);
  });

  it('tells clients about the stock change corrections and update_attendee', async () => {
    const { handler } = setup();
    const result = await handler(post(rpc('initialize', { protocolVersion: '2025-06-18' })));
    const { instructions } = (json(result) as { result: { instructions: string } }).result;
    for (const tool of [
      'get_stock_changes',
      'update_stock_change',
      'delete_stock_change',
      'update_attendee'
    ]) {
      expect(instructions).toContain(tool);
    }
    const lines = instructions.split('\n');
    const updates = lines.find((line) => line.startsWith('- Each update'));
    for (const tool of ['update_stock_change', 'update_attendee']) {
      expect(updates).toContain(tool);
    }
    const deletes = lines.find((line) => line.includes('can’t be undone'));
    expect(deletes).toContain('delete_stock_change');
    expect(instructions).toMatch(/get_stock_changes[^\n]*IDs/);
    expect(instructions).toMatch(/purchase[^\n]*its trip’s time/);
    expect(instructions).toMatch(/get_stock_changes[^\n]*not getting marks/);
    expect(instructions).toMatch(/not getting[^\n]*shopping list lines[^\n]*no tool sets one/);
    expect(instructions).toMatch(/update_attendee[^\n]*doesn’t change existing mealtimes/);
    expect(instructions).toMatch(/get_meals flags[^\n]*away/);
    expect(instructions).toMatch(/list_attendees[^\n]*initials/);
    expect(instructions).toMatch(/update_attendee[^\n]*initials[^\n]*null/);
  });

  it('tells clients about create_ingredient, hiding, where_used and get_meals’ filters', async () => {
    const { handler } = setup();
    const result = await handler(post(rpc('initialize', { protocolVersion: '2025-06-18' })));
    const { instructions } = (json(result) as { result: { instructions: string } }).result;
    for (const tool of ['create_ingredient', 'where_used']) {
      expect(instructions).toContain(tool);
    }
    const lines = instructions.split('\n');
    const creates = lines.find((line) => line.startsWith('- Each create'));
    expect(creates).toContain('create_ingredient');
    expect(instructions).toMatch(
      /[Hh]iding a recipe or ingredient[^\n]*search[^\n]*where it’s used/
    );
    expect(instructions).toMatch(/hidden, never deleted/);
    expect(instructions).toMatch(/search_catalogue[^\n]*includeHidden[^\n]*show[^\n]*again/);
    expect(instructions).toMatch(/get_meals[^\n]*from[^\n]*to[^\n]*slot[^\n]*compact/);
  });
});

describe('methods', () => {
  it('answers ping with an empty result', async () => {
    const { handler } = setup();
    const result = await handler(post(rpc('ping', undefined, 'abc')));
    expect(json(result)).toEqual({ jsonrpc: '2.0', id: 'abc', result: {} });
  });

  it('lists the registered tools', async () => {
    const { handler } = setup();
    const result = await handler(post(rpc('tools/list')));
    expect(json(result)).toEqual({
      jsonrpc: '2.0',
      id: 1,
      result: {
        tools: [
          {
            name: 'echo',
            description: 'Echoes its argument and the caller',
            inputSchema: { type: 'object', properties: { word: { type: 'string' } } }
          }
        ]
      }
    });
  });

  it('dispatches tools/call to the tool, with its arguments and the caller', async () => {
    const { handler } = setup();
    const result = await handler(
      post(rpc('tools/call', { name: 'echo', arguments: { word: 'hello' } }))
    );
    expect(json(result)).toEqual({
      jsonrpc: '2.0',
      id: 1,
      result: { content: [{ type: 'text', text: 'hello from user-1' }] }
    });
  });

  it('calls a tool with empty arguments when none are given', async () => {
    const { handler } = setup();
    const result = await handler(post(rpc('tools/call', { name: 'echo' })));
    expect(json(result)).toMatchObject({
      result: { content: [{ type: 'text', text: 'undefined from user-1' }] }
    });
  });

  it('answers an unknown tool with -32602', async () => {
    const { handler } = setup();
    const result = await handler(post(rpc('tools/call', { name: 'nope' })));
    expect(json(result)).toMatchObject({ id: 1, error: { code: -32602 } });
  });

  it('answers a tool that throws with -32603, not a stack trace', async () => {
    const broken: Tool = { ...echoTool, run: () => Promise.reject(new Error('secret detail')) };
    const handler = createHandler({
      resource,
      issuer: 'https://issuer',
      authenticate: (token) => Promise.resolve({ sub: 'u', token }),
      quota: { take: () => Promise.resolve(true) },
      tools: [broken]
    });
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const result = await handler(post(rpc('tools/call', { name: 'echo' })));
    expect(json(result)).toMatchObject({ id: 1, error: { code: -32603 } });
    expect(result.body).not.toContain('secret detail');
  });

  it('answers an unknown method with -32601', async () => {
    const { handler } = setup();
    const result = await handler(post(rpc('resources/list')));
    expect(result.statusCode).toBe(200);
    expect(json(result)).toMatchObject({ jsonrpc: '2.0', id: 1, error: { code: -32601 } });
  });
});

describe('messages that get no JSON-RPC result', () => {
  it('accepts a notification with 202 and no body', async () => {
    const { handler } = setup();
    const result = await handler(post({ jsonrpc: '2.0', method: 'notifications/initialized' }));
    expect(result.statusCode).toBe(202);
    expect(result.body ?? '').toBe('');
    noSessionHeader(result);
  });

  it('accepts a JSON-RPC response from the client with 202', async () => {
    const { handler } = setup();
    const result = await handler(post({ jsonrpc: '2.0', id: 7, result: {} }));
    expect(result.statusCode).toBe(202);
  });
});

describe('malformed requests', () => {
  it('answers malformed JSON with -32700', async () => {
    const { handler } = setup();
    const result = await handler(post('{"jsonrpc": '));
    expect(result.statusCode).toBe(400);
    expect(json(result)).toMatchObject({ jsonrpc: '2.0', id: null, error: { code: -32700 } });
  });

  it.each([
    ['a number', 42],
    ['a string', '"hello"'],
    ['null', 'null'],
    ['no jsonrpc', { id: 1, method: 'ping' }],
    ['the wrong jsonrpc', { jsonrpc: '1.0', id: 1, method: 'ping' }],
    ['a non-string method', { jsonrpc: '2.0', id: 1, method: 5 }],
    ['an object id', { jsonrpc: '2.0', id: {}, method: 'ping' }],
    ['no method or result', { jsonrpc: '2.0', id: 1 }]
  ])('answers a non-request (%s) with -32600', async (_, body) => {
    const { handler } = setup();
    const result = await handler(post(body));
    expect(result.statusCode).toBe(400);
    expect(json(result)).toMatchObject({ jsonrpc: '2.0', error: { code: -32600 } });
  });

  it('answers a batch with -32600', async () => {
    const { handler } = setup();
    const result = await handler(post([rpc('ping'), rpc('ping', undefined, 2)]));
    expect(result.statusCode).toBe(400);
    expect(json(result)).toMatchObject({ jsonrpc: '2.0', id: null, error: { code: -32600 } });
  });

  it('decodes a base64 body', async () => {
    const { handler } = setup();
    const event = post(rpc('ping'));
    const result = await handler({
      ...event,
      body: Buffer.from(event.body ?? '').toString('base64'),
      isBase64Encoded: true
    });
    expect(json(result)).toEqual({ jsonrpc: '2.0', id: 1, result: {} });
  });

  it('answers a body over 64 KB with 413, before authenticating', async () => {
    const { handler, authenticate, quota } = setup();
    const big = JSON.stringify(rpc('ping', { padding: 'x'.repeat(64 * 1024) }));
    const result = await handler(post(big));
    expect(result.statusCode).toBe(413);
    expect(authenticate).not.toHaveBeenCalled();
    expect(quota.take).not.toHaveBeenCalled();
  });

  it('accepts a body of exactly 64 KB', async () => {
    const { handler } = setup();
    const base = JSON.stringify(rpc('ping', { padding: '' }));
    const body = JSON.stringify(rpc('ping', { padding: 'x'.repeat(64 * 1024 - base.length) }));
    expect(Buffer.byteLength(body)).toBe(64 * 1024);
    const result = await handler(post(body));
    expect(result.statusCode).toBe(200);
  });
});

describe('routing', () => {
  it('answers GET /mcp with 405, allowing POST', async () => {
    const { handler } = setup();
    const result = await handler({
      rawPath: '/mcp',
      headers: {},
      requestContext: { http: { method: 'GET' } }
    });
    expect(result.statusCode).toBe(405);
    expect(result.headers?.allow).toBe('POST');
    noSessionHeader(result);
  });

  it('answers DELETE /mcp with 405 (no sessions to end)', async () => {
    const { handler } = setup();
    const result = await handler({
      rawPath: '/mcp',
      headers: { authorization: 'Bearer good' },
      requestContext: { http: { method: 'DELETE' } }
    });
    expect(result.statusCode).toBe(405);
  });

  it('answers other paths with 404', async () => {
    const { handler } = setup();
    const result = await handler({
      rawPath: '/elsewhere',
      headers: {},
      requestContext: { http: { method: 'GET' } }
    });
    expect(result.statusCode).toBe(404);
  });
});

describe('authentication', () => {
  it('answers a request with no token with 401 and the challenge, before the quota', async () => {
    const { handler, authenticate, quota } = setup();
    const result = await handler(post(rpc('ping'), { authorization: '' }));
    expect(result.statusCode).toBe(401);
    expect(result.headers?.['www-authenticate']).toBe(challenge);
    expect(authenticate).not.toHaveBeenCalled();
    expect(quota.take).not.toHaveBeenCalled();
    noSessionHeader(result);
  });

  it('answers a non-Bearer authorization with 401', async () => {
    const { handler } = setup();
    const result = await handler(post(rpc('ping'), { authorization: 'Basic Z29vZA==' }));
    expect(result.statusCode).toBe(401);
    expect(result.headers?.['www-authenticate']).toBe(challenge);
  });

  it('answers a rejected token with 401 and the challenge, before the quota', async () => {
    const { handler, quota } = setup();
    const result = await handler(post(rpc('ping'), { authorization: 'Bearer bad' }));
    expect(result.statusCode).toBe(401);
    expect(result.headers?.['www-authenticate']).toBe(challenge);
    expect(quota.take).not.toHaveBeenCalled();
  });

  it('accepts the scheme in any case', async () => {
    const { handler, authenticate } = setup();
    const result = await handler(post(rpc('ping'), { authorization: 'bearer good' }));
    expect(result.statusCode).toBe(200);
    expect(authenticate).toHaveBeenCalledWith('good');
  });

  it('authenticates before parsing, so a stranger learns nothing', async () => {
    const { handler } = setup();
    const result = await handler(post('{not json', { authorization: '' }));
    expect(result.statusCode).toBe(401);
  });
});

describe('quota', () => {
  it('takes one call from the quota per authenticated request', async () => {
    const { handler, quota } = setup();
    await handler(post(rpc('ping')));
    expect(quota.take).toHaveBeenCalledTimes(1);
  });

  it('answers a call past the quota with 429, a clear message and the seconds to the next UTC hour', async () => {
    const { handler } = setup({
      quota: { take: () => Promise.resolve(false) },
      now: () => new Date('2026-12-05T13:59:00Z')
    });
    const result = await handler(post(rpc('tools/call', { name: 'echo' })));
    expect(result.statusCode).toBe(429);
    expect(result.headers?.['retry-after']).toBe('60');
    expect(json(result)).toMatchObject({
      jsonrpc: '2.0',
      error: { message: expect.stringMatching(/hourly limit.*next hour \(UTC\)/) as unknown }
    });
    noSessionHeader(result);
  });
});

describe('discovery', () => {
  const get = (rawPath: string, method = 'GET'): HttpEvent => ({
    rawPath,
    headers: {},
    requestContext: { http: { method } }
  });

  it('serves the protected-resource metadata without a token', async () => {
    const { handler, authenticate, quota } = setup();
    const result = await handler(get('/.well-known/oauth-protected-resource'));
    expect(result.statusCode).toBe(200);
    expect(result.headers?.['content-type']).toBe('application/json');
    expect(json(result)).toEqual({
      resource,
      authorization_servers: ['https://cognito-idp.ap-southeast-2.amazonaws.com/pool'],
      scopes_supported: ['openid']
    });
    expect(authenticate).not.toHaveBeenCalled();
    expect(quota.take).not.toHaveBeenCalled();
  });

  it.each([
    '/.well-known/openid-configuration',
    '/.well-known/oauth-authorization-server',
    '/.well-known/oauth-protected-resource/mcp',
    '/.well-known/'
  ])('answers %s with 404', async (path) => {
    const { handler } = setup();
    expect((await handler(get(path))).statusCode).toBe(404);
  });

  it('answers a POST to the metadata with 405', async () => {
    const { handler } = setup();
    const result = await handler(get('/.well-known/oauth-protected-resource', 'POST'));
    expect(result.statusCode).toBe(405);
    expect(result.headers?.allow).toBe('GET');
  });
});
