// The core is shared with the MCP server, which has no Amplify: loading it
// must not touch the app's auth.
import { describe, expect, it, vi } from 'vitest';

vi.mock('#lib/auth/index.js', () => {
  throw new Error('The API client core must not import #lib/auth');
});

describe('the API client core', () => {
  it('imports nothing from #lib/auth', async () => {
    await expect(import('./core.js')).resolves.toHaveProperty('createApiClient');
  });
});
