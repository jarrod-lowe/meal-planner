// The OAuth protected-resource metadata (RFC 9728) at the origin root's
// /.well-known/oauth-protected-resource (docs/design/MCP.md, "Authentication
// and authorisation"). Compliant clients send `resource` to Cognito as RFC
// 8707's `resource` parameter, which makes it the access token's `aud`, and
// follow `authorization_servers` to the pool's OIDC configuration.
export const discoveryPath = '/.well-known/oauth-protected-resource';

export interface DiscoveryDocument {
  readonly resource: string;
  readonly authorization_servers: readonly string[];
}

export function discoveryDocument(settings: {
  readonly resource: string;
  readonly issuer: string;
}): DiscoveryDocument {
  return { resource: settings.resource, authorization_servers: [settings.issuer] };
}
