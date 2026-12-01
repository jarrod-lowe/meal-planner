// A minimal replay of the app's REST API with the caller's token
// (docs/design/MCP.md, "Data access"). The API's Cognito authoriser takes the
// token as-is, with no "Bearer", as the app's own client sends it.
import type { components } from '#lib/api/types.js';

type Schemas = components['schemas'];

/** The paths replayed so far, and what each returns. */
export interface ReplayPaths {
  '/holidays': Schemas['HolidayList'];
}

export interface Replay {
  get<P extends keyof ReplayPaths>(path: P, token: string): Promise<ReplayPaths[P]>;
}

/** The API answered with an error status, or (status 0) couldn't be reached. */
export class ReplayError extends Error {
  override readonly name = 'ReplayError';

  constructor(
    readonly status: number,
    /** The Lambdas' `error.code`, when the body has one. */
    readonly code: string | undefined,
    message: string,
    options?: ErrorOptions
  ) {
    super(message, options);
  }
}

export interface ReplayOptions {
  /** `API_BASE_URL`, with no trailing slash. */
  readonly baseUrl: string;
  readonly fetch?: (url: string, init: RequestInit) => Promise<Response>;
}

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null;

async function toReplayError(response: Response): Promise<ReplayError> {
  const body: unknown = await response.json().catch(() => undefined);
  const detail = isObject(body) && isObject(body.error) ? body.error : undefined;
  const code = typeof detail?.code === 'string' ? detail.code : undefined;
  const message =
    typeof detail?.message === 'string'
      ? detail.message
      : isObject(body) && typeof body.message === 'string'
        ? body.message
        : response.statusText;
  return new ReplayError(response.status, code, message);
}

export function createReplay(options: ReplayOptions): Replay {
  const fetch = options.fetch ?? ((url, init) => globalThis.fetch(url, init));
  return {
    async get(path, token) {
      let response: Response;
      try {
        response = await fetch(options.baseUrl + path, {
          method: 'GET',
          headers: { Authorization: token, Accept: 'application/json' }
        });
      } catch (error) {
        throw new ReplayError(0, undefined, 'Network error', { cause: error });
      }
      if (!response.ok) throw await toReplayError(response);
      return (await response.json()) as never;
    }
  };
}
