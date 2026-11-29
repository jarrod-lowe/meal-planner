import AxeBuilder from '@axe-core/playwright';
import { expect, type Locator, type Page } from '@playwright/test';
import { en } from '../../src/lib/i18n/en.js';

export { en };
export { fakeResetCode, fakeUsers } from '../../src/lib/auth/fake.js';

/** Fails on any axe violation in the current page state. */
export async function expectNoAxeViolations(page: Page) {
  const results = await new AxeBuilder({ page }).analyze();
  expect(results.violations).toEqual([]);
}

export function heading(page: Page, name: string) {
  return page.getByRole('heading', { level: 1, name });
}

export const greeting = (name: string) => en.home.greeting.replace('{name}', name);

/** Fills the sign-in form and submits it with Enter. */
export async function submitSignIn(page: Page, email: string, password: string) {
  await expect(heading(page, en.login.signIn.heading)).toBeVisible();
  await page.getByLabel(en.login.email).fill(email);
  const passwordField = page.getByLabel(en.login.password, { exact: true });
  await passwordField.fill(password);
  await passwordField.press('Enter');
}

export async function fillNewPassword(page: Page, password: string, confirm = password) {
  await page.getByLabel(en.login.newPassword, { exact: true }).fill(password);
  await page.getByLabel(en.login.confirmPassword).fill(confirm);
}

/**
 * Presses Tab (or Shift+Tab) until `target` has focus, as a keyboard user
 * would, and checks the focus ring shows. Fails if it never gets there.
 */
export async function tabTo(page: Page, target: Locator, { back = false, max = 100 } = {}) {
  await expect(target).toHaveCount(1);
  for (let n = 0; n < max; n++) {
    await page.keyboard.press(back ? 'Shift+Tab' : 'Tab');
    if (await target.evaluate((el) => el === document.activeElement)) {
      await expectFocusRing(target);
      return;
    }
  }
  throw new Error(`Tab never reached ${target.toString()}`);
}

/** The element has focus, and shows a focus ring. */
export async function expectFocusRing(target: Locator) {
  await expect(target).toBeFocused();
  const ring = await target.evaluate((el) => {
    const style = getComputedStyle(el);
    return { style: style.outlineStyle, width: parseFloat(style.outlineWidth) };
  });
  expect(ring.style, 'focus ring').not.toBe('none');
  expect(ring.width, 'focus ring width').toBeGreaterThan(0);
}
