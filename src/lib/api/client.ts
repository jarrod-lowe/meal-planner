// The app's API client (DESIGN §5): the shared core (core.ts) with the
// signed-in user's Cognito ID token.
import { getAuthClient } from '#lib/auth/index.js';
import { createApiClient, type ApiClient } from './core.js';

export * from './core.js';

/** The app's client, using the signed-in user's ID token. */
export const api: ApiClient = createApiClient({
  token: async () => (await getAuthClient()).idToken()
});
