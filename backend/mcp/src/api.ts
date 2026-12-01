// The replay of the app's REST API (docs/design/MCP.md, "Data access"): the
// app's own API client core, with the caller's token, `API_BASE_URL` and a
// per-request timeout. Failures are the core's `ApiError` (with the Lambdas'
// codes) and `NetworkError` (unreachable, or timed out). Each request logs one
// line with the token's non-secret claims, never the token.
import { decodeJwt } from 'jose';
import { createApiClient, type ApiClient } from '#lib/api/core.js';

/** An API client that calls as the caller whose token it's given. */
export type Replay = (token: string) => ApiClient;

export interface ReplayOptions {
  /** `API_BASE_URL`, with no trailing slash. */
  readonly baseUrl: string;
  readonly fetch?: (url: string, init: RequestInit) => Promise<Response>;
  /** How long one request may take, body included; the Lambda has 10 s in all. */
  readonly timeoutMs?: number;
  /** Writes one log line; stdout (CloudWatch) by default. */
  readonly log?: (line: string) => void;
}

/** The token's claims worth logging: none of them secret, and never the token. */
const loggedClaims = ['token_use', 'client_id', 'aud', 'sub'] as const;

/** The token's loggable claims, read without verifying (the handler already has). */
function claimsOf(token: string): Record<string, unknown> {
  let claims: Record<string, unknown> = {};
  try {
    claims = decodeJwt(token);
  } catch {
    // Not a JWT: log the call without claims.
  }
  return Object.fromEntries(
    loggedClaims.filter((key) => claims[key] !== undefined).map((key) => [key, claims[key]])
  );
}

export function createReplay(options: ReplayOptions): Replay {
  const fetch = options.fetch ?? ((url, init) => globalThis.fetch(url, init));
  const timeoutMs = options.timeoutMs ?? 5000;
  const log = options.log ?? ((line) => console.log(line));

  // The abort also cuts off a body still being read. The timer isn't cleared,
  // since the core reads the body after `fetch` returns; it's unref'd so it
  // never holds the process open, and aborting a finished request is a no-op.
  const timedFetch = (url: string, init: RequestInit) => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    if (typeof timer === 'object' && 'unref' in timer) timer.unref();
    return fetch(url, { ...init, signal: controller.signal });
  };

  return (token) => {
    const claims = claimsOf(token);
    // One JSON line per request: the call, its status (0 when the API couldn't
    // be reached or timed out) and the claims. Enough to tell which token an
    // API rejection was for.
    const loggedFetch = async (url: string, init: RequestInit) => {
      const line = (status: number) =>
        JSON.stringify({
          msg: 'replay',
          method: init.method ?? 'GET',
          path: url.slice(options.baseUrl.length),
          status,
          ...claims
        });
      let response: Response;
      try {
        response = await timedFetch(url, init);
      } catch (error) {
        log(line(0));
        throw error;
      }
      log(line(response.status));
      return response;
    };
    return createApiClient({
      base: options.baseUrl,
      fetch: loggedFetch,
      token: () => Promise.resolve(token)
    });
  };
}
