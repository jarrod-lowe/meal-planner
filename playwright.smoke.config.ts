import { existsSync } from 'node:fs';
import { defineConfig, devices } from '@playwright/test';

// The smoke test (DESIGN §8): a read-only pass through the deployed test
// environment, signed in as a dedicated Cognito user. `make test-smoke` runs
// it, and only once `.env.smoke` exists (see `.env.smoke.example`).
const envFile = '.env.smoke';
if (existsSync(envFile)) process.loadEnvFile(envFile);

export default defineConfig({
  // Only the smoke specs: `make test-e2e` uses playwright.config.ts, which
  // looks in tests/e2e, so neither picks up the other's files.
  testDir: 'tests/smoke',
  // One sign-in at a time against the real user pool.
  fullyParallel: false,
  workers: 1,
  forbidOnly: true,
  retries: 1,
  reporter: [['list']],
  // A real network and a cold Lambda are slower than the local dev server.
  timeout: 60_000,
  expect: { timeout: 15_000 },
  use: {
    // The test environment only, never prod.
    baseURL: 'https://meal-planner-test.wildsea.lowe.kiwi',
    trace: 'retain-on-failure'
  },
  outputDir: 'test-results/smoke',
  projects: [
    { name: 'desktop', use: { ...devices['Desktop Chrome'] } },
    { name: 'phone', use: { ...devices['Pixel 7'] } }
  ]
});
