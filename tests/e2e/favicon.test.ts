import { expect, test } from './fixtures.js';

test('links an SVG favicon that the server serves', async ({ page }) => {
  await page.goto('/login');

  const icon = page.locator('head link[rel="icon"]');
  await expect(icon).toHaveAttribute('type', 'image/svg+xml');
  const href = await icon.getAttribute('href');
  expect(href).toBeTruthy();

  const response = await page.request.get(new URL(href ?? '', page.url()).href);
  expect(response.status()).toBe(200);
  expect(response.headers()['content-type']).toMatch(/^image\/svg\+xml/);
  expect(await response.text()).toContain('<svg');
});

test('links a PNG apple-touch-icon that the server serves', async ({ page }) => {
  await page.goto('/login');

  const href = await page.locator('head link[rel="apple-touch-icon"]').getAttribute('href');
  expect(href).toBeTruthy();

  const response = await page.request.get(new URL(href ?? '', page.url()).href);
  expect(response.status()).toBe(200);
  expect(response.headers()['content-type']).toMatch(/^image\/png/);
});
