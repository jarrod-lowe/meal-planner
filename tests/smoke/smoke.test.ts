import { expect, test, type Page } from '@playwright/test';
import { en } from '../../src/lib/i18n/en.js';

// A read-only pass through the deployed test environment (DESIGN §8): sign in
// as the smoke user, open the seeded holiday, and look at each main view. It
// never clicks anything that writes, and fails if the app sends a write.

function required(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`Set ${name} in .env.smoke (see .env.smoke.example).`);
  return value;
}

const email = required('SMOKE_EMAIL');
const password = required('SMOKE_PASSWORD');
const holidayName = process.env.SMOKE_HOLIDAY || 'Sample holiday';

const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

function heading(page: Page, name: string | RegExp) {
  return page.getByRole('heading', { level: 1, name });
}

function navLink(page: Page, name: string | RegExp) {
  return page.getByRole('navigation', { name: en.holiday.nav.label }).getByRole('link', { name });
}

test('signs in and reads each main view without writing', async ({ page, isMobile }) => {
  // Anything but a read to the app's API is a write: the smoke test must not
  // make one. Cognito's sign-in calls go to its own origin, so aren't counted.
  const writes: string[] = [];
  const pageErrors: string[] = [];
  page.on('request', (request) => {
    const url = new URL(request.url());
    const api = url.pathname === '/api' || url.pathname.startsWith('/api/');
    if (api && !['GET', 'HEAD', 'OPTIONS'].includes(request.method())) {
      writes.push(`${request.method()} ${url.pathname}`);
    }
  });
  page.on('pageerror', (error) => pageErrors.push(error.message));

  await test.step('sign in', async () => {
    await page.goto('/');
    await expect(page).toHaveURL(/\/login\?next=/);
    await expect(heading(page, en.login.signIn.heading)).toBeVisible();
    await page.getByLabel(en.login.email).fill(email);
    const passwordField = page.getByLabel(en.login.password, { exact: true });
    await passwordField.fill(password);
    await passwordField.press('Enter');

    const greeting = heading(
      page,
      new RegExp(`^${escape(en.home.greeting.replace('{name}', ''))}`)
    );
    const newPassword = heading(page, en.login.newPasswordStep.heading);
    await expect(greeting.or(newPassword)).toBeVisible();
    // Setting a password is a write, so the smoke test never does it.
    expect(
      await newPassword.isVisible(),
      'the smoke user still has its temporary password: sign in once by hand to set one'
    ).toBe(false);
    await expect(page).toHaveTitle(en.home.title);
  });

  await test.step('open the seeded holiday from home', async () => {
    const holidays = page.getByRole('region', { name: en.home.holidaysHeading });
    await holidays
      .getByRole('link', { name: new RegExp(`^${escape(holidayName)}`) })
      .first()
      .click();
    await expect(page).toHaveURL(/\/holidays\/[^/]+$/);
  });

  await test.step('Overview', async () => {
    await expect(heading(page, holidayName)).toBeVisible();
    await expect(page).toHaveTitle(en.overview.title.replace('{name}', holidayName));
    for (const name of [
      en.overview.shortfalls.heading,
      en.overview.warnings.heading,
      en.overview.trips.heading,
      en.overview.next48.heading
    ]) {
      await expect(page.getByRole('heading', { level: 2, name })).toBeVisible();
    }
  });

  await test.step('Plan', async () => {
    await navLink(page, en.holiday.nav.plan).click();
    await expect(heading(page, en.plan.heading)).toBeVisible();
    await expect(page).toHaveTitle(en.plan.title.replace('{name}', holidayName));
    const grid = isMobile
      ? page.getByTestId('planner-days')
      : page.getByRole('table', { name: en.plan.caption });
    await expect(grid).toBeVisible();
  });

  await test.step('Trips, and a trip’s shopping list', async () => {
    await navLink(page, en.holiday.nav.trips).click();
    await expect(heading(page, en.trips.heading)).toBeVisible();
    await expect(page).toHaveTitle(en.trips.title.replace('{name}', holidayName));

    const trip = page.getByRole('list', { name: en.trips.caption }).getByRole('link').first();
    const tripName = (await trip.textContent())?.trim() ?? '';
    expect(tripName, 'the seeded holiday has a trip').not.toBe('');
    await trip.click();
    await expect(heading(page, tripName)).toBeVisible();
    await expect(page).toHaveTitle(
      en.trip.title.replace('{trip}', tripName).replace('{name}', holidayName)
    );
    await expect(page.getByRole('heading', { level: 2, name: en.trip.listHeading })).toBeAttached();
  });

  await test.step('Stock', async () => {
    await navLink(page, en.holiday.nav.stock).click();
    await expect(heading(page, en.stock.heading)).toBeVisible();
    await expect(page).toHaveTitle(en.stock.title.replace('{name}', holidayName));
    await expect(page.getByRole('heading', { level: 2, name: en.stock.nowHeading })).toBeVisible();
  });

  await test.step('back to Overview', async () => {
    // Its name carries the alert count when there is one ("Overview, 2 alerts").
    await navLink(page, new RegExp(`^${escape(en.holiday.nav.overview)}`)).click();
    await expect(heading(page, holidayName)).toBeVisible();
  });

  await expect(page.getByRole('heading', { name: en.holiday.errors.heading })).toHaveCount(0);
  expect(pageErrors, 'uncaught errors in the page').toEqual([]);
  expect(writes, 'API writes during the smoke test').toEqual([]);
});
