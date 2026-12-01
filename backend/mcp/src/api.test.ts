import { afterEach, describe, expect, it, vi } from 'vitest';
import { ApiError, NetworkError } from '#lib/api/core.js';
import { createReplay } from './api.js';

const base = 'https://abc123.execute-api.ap-southeast-2.amazonaws.com/api';
const holidayId = '0193a000-0000-7000-8000-000000000001';

type Fetch = (url: string, init: RequestInit) => Promise<Response>;

function stub(response: Response | Error) {
  return vi.fn<Fetch>(() =>
    response instanceof Error ? Promise.reject(response) : Promise.resolve(response)
  );
}

function sent(fetch: ReturnType<typeof stub>) {
  const [url, init] = fetch.mock.calls[0] ?? [];
  return { url, init: init ?? {}, headers: new Headers(init?.headers) };
}

const lambdaError = (status: number, code: string, extra: object = {}) =>
  Response.json({ error: { code, message: `raw ${code}` }, ...extra }, { status });

afterEach(() => {
  vi.useRealTimers();
});

describe('createReplay', () => {
  it('GETs the path under API_BASE_URL with the caller’s token as-is', async () => {
    const fetch = stub(Response.json({ holidays: [] }));
    const api = createReplay({ baseUrl: base, fetch })('the-token');

    await expect(api.get('/holidays')).resolves.toEqual({ holidays: [] });
    const { url, init, headers } = sent(fetch);
    expect(url).toBe(`${base}/holidays`);
    expect(init.method).toBe('GET');
    expect(headers.get('Authorization')).toBe('the-token');
    expect(headers.get('Accept')).toBe('application/json');
  });

  it('fills path parameters', async () => {
    const fetch = stub(Response.json({}));
    await createReplay({ baseUrl: base, fetch })('t').get('/holidays/{holidayId}', { holidayId });
    expect(sent(fetch).url).toBe(`${base}/holidays/${holidayId}`);
  });

  it('PUTs a JSON body', async () => {
    const fetch = stub(Response.json({ id: 'x' }));
    const body = {
      name: 'Butter',
      unit: 'g',
      shopSection: 'dairy',
      deleted: false,
      version: 0
    } as const;
    await createReplay({ baseUrl: base, fetch })('t').put(
      '/catalogue/ingredients/{id}',
      { id: 'x' },
      body
    );
    const { init, headers } = sent(fetch);
    expect(init.method).toBe('PUT');
    expect(headers.get('Content-Type')).toBe('application/json');
    expect(JSON.parse(init.body as string)).toEqual(body);
  });

  it('uses a separate token per caller', async () => {
    const fetch = vi.fn<Fetch>(() => Promise.resolve(Response.json({ holidays: [] })));
    const replay = createReplay({ baseUrl: base, fetch });
    await replay('first').get('/holidays');
    await replay('second').get('/holidays');
    const tokens = fetch.mock.calls.map(([, init]) =>
      new Headers(init.headers).get('Authorization')
    );
    expect(tokens).toEqual(['first', 'second']);
  });

  it('gives up after the timeout, as a network error', async () => {
    vi.useFakeTimers();
    const fetch = vi.fn<Fetch>(
      (_, init) =>
        new Promise((_resolve, reject) => {
          init.signal?.addEventListener('abort', () => reject(new Error('aborted')));
        })
    );
    const pending = createReplay({ baseUrl: base, fetch, timeoutMs: 1000 })('t').get('/holidays');
    const outcome = pending.catch((error: unknown) => error);

    await vi.advanceTimersByTimeAsync(999);
    expect(fetch.mock.calls[0]?.[1].signal?.aborted).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    const error = await outcome;
    expect(error).toBeInstanceOf(NetworkError);
    expect((error as NetworkError).message).toBe('Network error');
  });

  it('turns an unreachable API into a network error', async () => {
    const api = createReplay({ baseUrl: base, fetch: stub(new TypeError('fetch failed')) })('t');
    const error: unknown = await api.get('/holidays').catch((e: unknown) => e);
    expect(error).toBeInstanceOf(NetworkError);
    expect(error).toMatchObject({ message: 'Network error' });
  });

  it.each([
    [400, 'validation'],
    [403, 'not-a-member'],
    [404, 'not-found'],
    [409, 'last-member'],
    [500, 'internal']
  ] as const)('maps a %i %s from the Lambdas to an ApiError', async (status, code) => {
    const api = createReplay({ baseUrl: base, fetch: stub(lambdaError(status, code)) })('t');
    const error: unknown = await api.get('/holidays').catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ApiError);
    expect(error).toMatchObject({ status, code, message: `raw ${code}` });
  });

  it.each([
    [401, 'unauthorized'],
    [403, 'forbidden'],
    [502, 'internal']
  ] as const)('maps API Gateway’s own %i to %s', async (status, code) => {
    const fetch = stub(Response.json({ message: 'Unauthorized' }, { status }));
    const error: unknown = await createReplay({ baseUrl: base, fetch })('t')
      .get('/holidays')
      .catch((e: unknown) => e);
    expect(error).toMatchObject({ status, code });
  });

  it('keeps the stored item on a 409 version-conflict', async () => {
    const current = { id: 'x', name: 'Butter', version: 4 };
    const fetch = stub(lambdaError(409, 'version-conflict', { current }));
    const error: unknown = await createReplay({ baseUrl: base, fetch })('t')
      .get('/holidays')
      .catch((e: unknown) => e);
    expect(error).toMatchObject({ status: 409, code: 'version-conflict', current });
  });

  it('tells a 409 already-exists apart from a version conflict', async () => {
    const fetch = stub(lambdaError(409, 'already-exists'));
    const error: unknown = await createReplay({ baseUrl: base, fetch })('t')
      .get('/holidays')
      .catch((e: unknown) => e);
    expect(error).toMatchObject({ status: 409, code: 'already-exists', current: undefined });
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
    const fetch = stub(Response.json({ holidays: [] }));
    await createReplay({ baseUrl: base, fetch, log })(token).get('/holidays');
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

  it('logs the filled path and the method of a write', async () => {
    const log = vi.fn<(line: string) => void>();
    const fetch = stub(new Response(null, { status: 204 }));
    await createReplay({ baseUrl: base, fetch, log })(token).del('/holidays/{holidayId}', {
      holidayId
    });
    expect(logged(log)).toMatchObject({
      method: 'DELETE',
      path: `/holidays/${holidayId}`,
      status: 204
    });
  });

  it('logs a rejected call’s status', async () => {
    const log = vi.fn<(line: string) => void>();
    const fetch = stub(Response.json({ message: 'Unauthorized' }, { status: 401 }));
    await createReplay({ baseUrl: base, fetch, log })(token)
      .get('/holidays')
      .catch(() => undefined);
    expect(logged(log)).toMatchObject({
      method: 'GET',
      path: '/holidays',
      status: 401,
      sub: 'sub-1'
    });
  });

  it('logs status 0 when the API can’t be reached', async () => {
    const log = vi.fn<(line: string) => void>();
    const fetch = stub(new TypeError('fetch failed'));
    await createReplay({ baseUrl: base, fetch, log })(token)
      .get('/holidays')
      .catch(() => undefined);
    expect(logged(log)).toMatchObject({ path: '/holidays', status: 0, token_use: 'access' });
  });

  it('logs status 0 when the request times out', async () => {
    vi.useFakeTimers();
    const log = vi.fn<(line: string) => void>();
    const fetch = vi.fn<Fetch>(
      (_, init) =>
        new Promise((_resolve, reject) => {
          init.signal?.addEventListener('abort', () => reject(new Error('aborted')));
        })
    );
    const outcome = createReplay({ baseUrl: base, fetch, log, timeoutMs: 1000 })(token)
      .get('/holidays')
      .catch(() => undefined);
    await vi.advanceTimersByTimeAsync(1000);
    await outcome;
    expect(logged(log)).toMatchObject({ path: '/holidays', status: 0 });
  });

  it('logs no claims for a token it can’t decode, and never the token', async () => {
    const log = vi.fn<(line: string) => void>();
    const fetch = stub(Response.json({ holidays: [] }));
    await createReplay({ baseUrl: base, fetch, log })('not-a-jwt').get('/holidays');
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
