// Playwright's `test`, with the mock API installed on every page (no test
// reaches a real backend). Tests seed it through the `api` fixture.
import { test as base } from '@playwright/test';
import { MockApi } from './mock-api.js';

export { expect } from '@playwright/test';

export const test = base.extend<{ api: MockApi }>({
  page: async ({ page, browserName }, use) => {
    // Playwright's Firefox crashes the page when a script reads an ARIA
    // element reflection property (`ariaLabelledByElements` and the like)
    // after a `getByLabel`. axe reads them when they exist, so hide them: axe
    // then resolves the same IDs from the attributes. The app doesn't use them.
    if (browserName === 'firefox') {
      await page.addInitScript(() => {
        for (const name of Object.getOwnPropertyNames(Element.prototype)) {
          if (/^aria\w+Elements?$/.test(name)) {
            Reflect.deleteProperty(Element.prototype, name);
          }
        }
      });
    }
    await use(page);
  },
  api: [
    async ({ page }, use) => {
      const api = new MockApi();
      await api.install(page);
      await use(api);
    },
    { auto: true }
  ]
});
