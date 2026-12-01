import { expect, test } from '@playwright/test';

// API-only checks of the deployed MCP endpoint (docs/design/MCP.md,
// "Authentication and authorisation"): no browser and no credentials, so
// `make test-smoke` runs them on every deploy, even without `.env.smoke`.

const discoveryPath = '/.well-known/oauth-protected-resource';
// A Cognito user pool's issuer in the app's region.
const cognitoIssuer = /^https:\/\/cognito-idp\.ap-southeast-2\.amazonaws\.com\/ap-southeast-2_\w+$/;

test('serves the protected-resource metadata', async ({ request, baseURL }) => {
  const origin = new URL(baseURL ?? '').origin;
  const response = await request.get(discoveryPath);
  expect(response.status()).toBe(200);
  expect(response.headers()['content-type']).toMatch(/^application\/json/);

  const document = (await response.json()) as {
    resource: string;
    authorization_servers: string[];
    scopes_supported: string[];
  };
  // Only openid: the MCP client allows no other scope, and a client that
  // requests the pool's full list gets invalid_scope.
  expect(document.scopes_supported).toEqual(['openid']);
  expect(document.resource).toBe(`${origin}/mcp`);
  expect(document.authorization_servers).toHaveLength(1);
  const [issuer] = document.authorization_servers;
  expect(issuer).toMatch(cognitoIssuer);

  // Clients follow the issuer to its OIDC configuration (Cognito serves no
  // RFC 8414 metadata), so that must exist and name the same issuer.
  const oidc = await request.get(`${issuer}/.well-known/openid-configuration`);
  expect(oidc.status()).toBe(200);
  const configuration = (await oidc.json()) as { issuer: string };
  expect(configuration.issuer).toBe(issuer);
});

test('challenges a request without a token', async ({ request, baseURL }) => {
  const origin = new URL(baseURL ?? '').origin;
  const response = await request.post('/mcp', {
    data: { jsonrpc: '2.0', id: 1, method: 'tools/list' },
    headers: { accept: 'application/json, text/event-stream' }
  });
  expect(response.status()).toBe(401);
  expect(response.headers()['www-authenticate']).toBe(
    `Bearer resource_metadata="${origin}${discoveryPath}"`
  );
});
