import { describe, expect, it } from 'vitest';
import { discoveryDocument } from './discovery.js';

describe('discoveryDocument', () => {
  it('names the MCP endpoint as the resource and the pool as its authorisation server', () => {
    expect(
      discoveryDocument({
        resource: 'https://meal-planner.example/mcp',
        issuer: 'https://cognito-idp.ap-southeast-2.amazonaws.com/ap-southeast-2_pool'
      })
    ).toEqual({
      resource: 'https://meal-planner.example/mcp',
      authorization_servers: [
        'https://cognito-idp.ap-southeast-2.amazonaws.com/ap-southeast-2_pool'
      ],
      scopes_supported: ['openid']
    });
  });
});
