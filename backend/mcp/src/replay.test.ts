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
