import { describe, expect, it, vi } from 'vitest';
import { createReplay, ReplayError } from './replay.js';

const base = 'https://abc123.execute-api.ap-southeast-2.amazonaws.com/api';

function stub(response: Response | Error) {
  return vi.fn<(url: string, init: RequestInit) => Promise<Response>>(() =>
    response instanceof Error ? Promise.reject(response) : Promise.resolve(response)
  );
}

describe('createReplay', () => {
  it('GETs the path under the API base with the caller’s token as-is', async () => {
    const fetch = stub(Response.json({ holidays: [] }));
    const replay = createReplay({ baseUrl: base, fetch });
    await expect(replay.get('/holidays', 'the-token')).resolves.toEqual({ holidays: [] });
    expect(fetch).toHaveBeenCalledWith(`${base}/holidays`, {
      method: 'GET',
      headers: { Authorization: 'the-token', Accept: 'application/json' }
    });
  });

  it('throws a ReplayError with the status and the Lambda’s code', async () => {
    const fetch = stub(
      Response.json({ error: { code: 'not-a-member', message: 'Not a member' } }, { status: 403 })
    );
    const replay = createReplay({ baseUrl: base, fetch });
    const error: unknown = await replay.get('/holidays', 't').catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ReplayError);
    expect(error).toMatchObject({ status: 403, code: 'not-a-member' });
  });

  it('throws a ReplayError without a code for API Gateway’s own bodies', async () => {
    const fetch = stub(Response.json({ message: 'Unauthorized' }, { status: 401 }));
    const replay = createReplay({ baseUrl: base, fetch });
    await expect(replay.get('/holidays', 't')).rejects.toMatchObject({
      status: 401,
      code: undefined
    });
  });

  it('throws a ReplayError with status 0 when the API can’t be reached', async () => {
    const replay = createReplay({ baseUrl: base, fetch: stub(new TypeError('fetch failed')) });
    await expect(replay.get('/holidays', 't')).rejects.toMatchObject({ status: 0 });
  });
});

describe('the replay log', () => {
  const encode = (value: unknown) => Buffer.from(JSON.stringify(value)).toString('base64url');
  const token = [
    encode({ alg: 'RS256', kid: 'k1' }),
    encode({
      sub: 'sub-1',
      token_use: 'access',
      client_id: 'mcp-client',
      aud: 'https://example.com/mcp',
      scope: 'openid',
      username: 'sub-1'
    }),
    'signature-part'
  ].join('.');

  function logged(log: ReturnType<typeof vi.fn<(line: string) => void>>) {
    expect(log).toHaveBeenCalledOnce();
    const line = log.mock.calls[0]?.[0] ?? '';
    expect(line).not.toContain(token);
    expect(line).not.toContain('signature-part');
    return JSON.parse(line) as unknown;
  }

  it('logs one JSON line with the method, path, status and the token’s non-secret claims', async () => {
    const log = vi.fn<(line: string) => void>();
    const replay = createReplay({
      baseUrl: base,
      fetch: stub(Response.json({ holidays: [] })),
      log
    });
    await replay.get('/holidays', token);
    expect(logged(log)).toEqual({
      msg: 'replay',
      method: 'GET',
      path: '/holidays',
      status: 200,
      token_use: 'access',
      client_id: 'mcp-client',
      aud: 'https://example.com/mcp',
      sub: 'sub-1'
    });
  });

  it('logs a rejected call’s status', async () => {
    const log = vi.fn<(line: string) => void>();
    const fetch = stub(Response.json({ message: 'Unauthorized' }, { status: 401 }));
    const replay = createReplay({ baseUrl: base, fetch, log });
    await replay.get('/holidays', token).catch(() => undefined);
    expect(logged(log)).toMatchObject({
      method: 'GET',
      path: '/holidays',
      status: 401,
      sub: 'sub-1'
    });
  });

  it('logs status 0 when the API can’t be reached', async () => {
    const log = vi.fn<(line: string) => void>();
    const replay = createReplay({ baseUrl: base, fetch: stub(new TypeError('fetch failed')), log });
    await replay.get('/holidays', token).catch(() => undefined);
    expect(logged(log)).toMatchObject({ path: '/holidays', status: 0, token_use: 'access' });
  });

  it('logs no claims for a token it can’t decode, and never the token', async () => {
    const log = vi.fn<(line: string) => void>();
    const replay = createReplay({
      baseUrl: base,
      fetch: stub(Response.json({ holidays: [] })),
      log
    });
    await replay.get('/holidays', 'not-a-jwt');
    const line = log.mock.calls[0]?.[0] ?? '';
    expect(line).not.toContain('not-a-jwt');
    expect(JSON.parse(line)).toEqual({
      msg: 'replay',
      method: 'GET',
      path: '/holidays',
      status: 200
    });
  });
});
