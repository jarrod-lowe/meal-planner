// Bearer-token authentication for the MCP endpoint (docs/design/MCP.md,
// "Authentication and authorisation").

/** Who is calling, and the token to replay against the REST API. */
export interface Caller {
  readonly sub: string;
  readonly token: string;
}

/** Validates a bearer token; rejects with `AuthError` when it isn't acceptable. */
export type Authenticate = (token: string) => Promise<Caller>;

/** The token is missing, malformed, or fails validation: the handler answers 401. */
export class AuthError extends Error {
  override readonly name = 'AuthError';

  constructor(message = 'Invalid token', options?: ErrorOptions) {
    super(message, options);
  }
}
