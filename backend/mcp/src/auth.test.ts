import {
  createLocalJWKSet,
  exportJWK,
  generateKeyPair,
  SignJWT,
  type JWK,
  type JWTPayload,
  type CryptoKey
} from 'jose';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { AuthError, createAuthenticator, type Authenticate } from './auth.js';
import { createHandler } from './handler.js';

const issuer = 'https://cognito-idp.ap-southeast-2.amazonaws.com/ap-southeast-2_pool';
const resource = 'https://meal-planner.example/mcp';

let privateKey: CryptoKey;
let otherKey: CryptoKey;
let authenticate: Authenticate;

beforeAll(async () => {
  const pair = await generateKeyPair('RS256');
  privateKey = pair.privateKey;
  otherKey = (await generateKeyPair('RS256')).privateKey;
  const jwk: JWK = { ...(await exportJWK(pair.publicKey)), kid: 'key-1', alg: 'RS256' };
  authenticate = createAuthenticator({
    issuer,
    audience: resource,
    keys: createLocalJWKSet({ keys: [jwk] })
  });
});

/** A Cognito-shaped access token, with `overrides` (undefined removes a claim). */
function token(
  overrides: JWTPayload = {},
  options: { key?: CryptoKey; expiresIn?: string } = {}
): Promise<string> {
  const claims: JWTPayload = {
    sub: 'user-1',
    token_use: 'access',
    client_id: 'mcp-client',
    scope: 'openid',
    aud: resource,
    iss: issuer,
    ...overrides
  };
  const jwt = new SignJWT(
    Object.fromEntries(Object.entries(claims).filter(([, value]) => value !== undefined))
  )
    .setProtectedHeader({ alg: 'RS256', kid: 'key-1' })
    .setIssuedAt();
  if (options.expiresIn !== 'none') jwt.setExpirationTime(options.expiresIn ?? '1h');
  return jwt.sign(options.key ?? privateKey);
}

describe('createAuthenticator', () => {
  it('accepts a valid access token and yields its sub and the token', async () => {
    const jwt = await token();
    await expect(authenticate(jwt)).resolves.toEqual({ sub: 'user-1', token: jwt });
  });

  it('accepts an audience list that includes the resource', async () => {
    const jwt = await token({ aud: ['other', resource] });
    await expect(authenticate(jwt)).resolves.toMatchObject({ sub: 'user-1' });
  });

  it.each<[string, () => Promise<string>]>([
    ['an expired token', () => token({}, { expiresIn: '-1m' })],
    ['a token with no expiry', () => token({}, { expiresIn: 'none' })],
    ['the wrong issuer', () => token({ iss: 'https://cognito-idp.example/other' })],
    ['an ID token', () => token({ token_use: 'id' })],
    ['no token_use', () => token({ token_use: undefined })],
    ['the wrong audience', () => token({ aud: 'https://elsewhere.example/mcp' })],
    ['no audience', () => token({ aud: undefined })],
    ['no sub', () => token({ sub: undefined })],
    ['another key’s signature', () => token({}, { key: otherKey })],
    ['garbage', () => Promise.resolve('not-a-jwt')],
    ['an unsigned token', () => Promise.resolve(unsigned())]
  ])('rejects %s', async (_, make) => {
    await expect(authenticate(await make())).rejects.toBeInstanceOf(AuthError);
  });
});

function unsigned(): string {
  const encode = (value: unknown) => Buffer.from(JSON.stringify(value)).toString('base64url');
  const now = Math.floor(Date.now() / 1000);
  return `${encode({ alg: 'none' })}.${encode({
    sub: 'user-1',
    token_use: 'access',
    aud: resource,
    iss: issuer,
    exp: now + 3600
  })}.`;
}

describe('the handler with the authenticator', () => {
  function setup() {
    const take = vi.fn(() => Promise.resolve(true));
    const handler = createHandler({
      resource,
      issuer,
      authenticate,
      quota: { take },
      tools: []
    });
    const call = (jwt: string) =>
      handler({
        rawPath: '/mcp',
        headers: { authorization: `Bearer ${jwt}` },
        body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'ping' }),
        requestContext: { http: { method: 'POST' } }
      });
    return { take, call };
  }

  it('answers a valid token’s request, taking from the quota', async () => {
    const { take, call } = setup();
    const result = await call(await token());
    expect(result.statusCode).toBe(200);
    expect(take).toHaveBeenCalledTimes(1);
  });

  it.each<[string, () => Promise<string>]>([
    ['expired', () => token({}, { expiresIn: '-1m' })],
    ['wrong issuer', () => token({ iss: 'https://cognito-idp.example/other' })],
    ['ID token', () => token({ token_use: 'id' })],
    ['wrong audience', () => token({ aud: 'https://elsewhere.example/mcp' })],
    ['no audience', () => token({ aud: undefined })],
    ['garbage', () => Promise.resolve('garbage')]
  ])(
    'answers a rejected token (%s) with 401 and the challenge, before any quota write',
    async (_, make) => {
      const { take, call } = setup();
      const result = await call(await make());
      expect(result.statusCode).toBe(401);
      expect(result.headers?.['www-authenticate']).toBe(
        'Bearer resource_metadata="https://meal-planner.example/.well-known/oauth-protected-resource"'
      );
      expect(take).not.toHaveBeenCalled();
    }
  );
});
