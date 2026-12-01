// Bearer-token authentication for the MCP endpoint (docs/design/MCP.md,
// "Authentication and authorisation").
import { createRemoteJWKSet, errors, jwtVerify, type JWTPayload, type JWTVerifyGetKey } from 'jose';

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

/** The pool's signing keys, fetched once per cold start and cached by `jose`. */
const remoteKeySets = new Map<string, JWTVerifyGetKey>();

function remoteKeys(issuer: string): JWTVerifyGetKey {
  let keys = remoteKeySets.get(issuer);
  if (!keys) {
    keys = createRemoteJWKSet(new URL(`${issuer}/.well-known/jwks.json`));
    remoteKeySets.set(issuer, keys);
  }
  return keys;
}

export interface AuthenticatorOptions {
  /** The user pool's issuer URL. */
  readonly issuer: string;
  /** The MCP endpoint URL, which the token's `aud` must include. */
  readonly audience: string;
  /** The signing keys; the issuer's JWKS by default. */
  readonly keys?: JWTVerifyGetKey;
}

/**
 * Validates a Cognito access token: its signature against the pool's keys,
 * `iss`, `exp`, `token_use = access`, and `aud` naming the MCP endpoint (RFC
 * 8707's `resource`, which spec-following clients send).
 */
export function createAuthenticator(options: AuthenticatorOptions): Authenticate {
  const keys = options.keys ?? remoteKeys(options.issuer);
  return async (token) => {
    let payload: JWTPayload;
    try {
      ({ payload } = await jwtVerify(token, keys, {
        issuer: options.issuer,
        audience: options.audience,
        algorithms: ['RS256'],
        requiredClaims: ['exp', 'sub']
      }));
    } catch (error) {
      if (error instanceof errors.JOSEError) throw new AuthError(error.message, { cause: error });
      throw error;
    }
    if (payload.token_use !== 'access') throw new AuthError('Not an access token');
    if (typeof payload.sub !== 'string' || !payload.sub) throw new AuthError('No subject');
    return { sub: payload.sub, token };
  };
}
