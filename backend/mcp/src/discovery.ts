// The OAuth protected-resource metadata (RFC 9728) at the origin root's
// /.well-known/oauth-protected-resource (docs/design/MCP.md, "Authentication
// and authorisation"). Compliant clients send `resource` to Cognito as RFC
// 8707's `resource` parameter, which makes it the access token's `aud`, and
// follow `authorization_servers` to the pool's OIDC configuration. `scopes_supported`
// tells them which scopes to request.
export const discoveryPath = '/.well-known/oauth-protected-resource';

export interface DiscoveryDocument {
  readonly resource: string;
  readonly authorization_servers: readonly string[];
  readonly scopes_supported: readonly string[];
}

export function discoveryDocument(settings: {
  readonly resource: string;
  readonly issuer: string;
}): DiscoveryDocument {
  // Only openid: the MCP app client allows no other scope. Without this,
  // some clients (Claude on the web) request every scope the pool's OIDC
  // configuration lists, and Cognito refuses with invalid_scope.
  return {
    resource: settings.resource,
    authorization_servers: [settings.issuer],
    scopes_supported: ['openid']
  };
}
