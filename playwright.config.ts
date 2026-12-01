import { defineConfig, devices } from '@playwright/test';

// Its own port, so a `make dev` server (not in e2e mode) is never reused.
const port = 5174;
const ci = !!process.env.CI;
// Pixel measurements of the planner and the narrowest phone.
const layoutTests = ['**/planner-layout.test.ts', '**/narrow-screen.test.ts'];
// Playwright's WebKit on macOS delivers mouse events at the wrong point (a
// click lands on <html>), so it runs only off macOS, as in CI. E2E_WEBKIT=1
// runs it anyway.
const webkit = process.platform !== 'darwin' || !!process.env.E2E_WEBKIT;

export default defineConfig({
  // Vitest owns `src/**/*.test.ts`; Playwright only looks here.
  testDir: 'tests/e2e',
  fullyParallel: true,
  forbidOnly: ci,
  // Every core in CI (a standard runner has 4); locally, Playwright's default
  // of half of them, leaving room for the dev server and the rest of the
  // machine.
  workers: ci ? '100%' : undefined,
  retries: ci ? 2 : 0,
  // `list` for the console; the HTML report is written but never opened, so
  // CI can upload it and local runs don't block on a browser.
  reporter: [['list'], ['html', { open: 'never' }]],
  use: {
    baseURL: `http://localhost:${port}`,
    trace: 'on-first-retry'
  },
  projects: [
    { name: 'desktop', use: { ...devices['Desktop Chrome'] } },
    { name: 'phone', use: { ...devices['Pixel 7'] } },
    // The other engines at desktop size only, and not the layout tests, which
    // measure pixels; the phone layout stays on Pixel 7.
    { name: 'desktop-firefox', use: { ...devices['Desktop Firefox'] }, testIgnore: layoutTests },
    ...(webkit
      ? [{ name: 'desktop-webkit', use: { ...devices['Desktop Safari'] }, testIgnore: layoutTests }]
      : [])
  ],
  webServer: {
    // `e2e` mode swaps in the in-memory auth fake (src/lib/auth/index.ts).
    command: `pnpm exec vite dev --mode e2e --port ${port} --strictPort`,
    url: `http://localhost:${port}`,
    reuseExistingServer: !ci
  }
});
