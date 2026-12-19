// Shopping mode (PHASE_8 item 20): shopping a trip on a phone, finishing and
// reopening it, fixing a mistake, two shoppers on one trip, the unfinished-trip
// reminder, and the next 48 hours. Copying a trip's list as text
// (COPY_SHOPPING_LIST.md item 6). A part-bought line (PART_PURCHASES.md item 3).
// Showing got lines or not, by section or A–Z (TRIP_VIEW.md item 5). Find by
// letter (FIND_BY_LETTER.md item 5). Not getting a line (NOT_GETTING.md item 6).
import { devices, type Locator, type Page } from '@playwright/test';
import { SHOP_SECTIONS } from '../../src/lib/model/sections.js';
import { expect, test } from './fixtures.js';
import type { MockApi, SeedHoliday } from './mock-api.js';
import {
  en,
  expectFocusRing,
  expectNoAxeViolations,
  fakeUsers,
  fillNewPassword,
  greeting,
  heading,
  submitSignIn,
  tabTo
} from './helpers.js';

const { normal, firstLogin } = fakeUsers;
const holidayId = '0190a0b0-0000-7000-8000-000000000001';
const beansId = '0190a0b0-0000-7000-8000-0000000000f1';
const peasId = '0190a0b0-0000-7000-8000-0000000000f2';
const milkId = '0190a0b0-0000-7000-8000-0000000000f3';
const chilliId = '0190a0b0-0000-7000-8000-0000000000e1';
const peaChilliId = '0190a0b0-0000-7000-8000-0000000000e2';
const people = ['Ann', 'Bob', 'Cat', 'Dan', 'Eve', 'Fay'].map((name, n) => ({
  id: `0190a0b0-0000-7000-8000-0000000000a${n}`,
  name
}));
const dinner = (n: number, name: string, recipeId: string, at: string, eaters: number) => ({
  id: `0190a0b0-0000-7000-8000-0000000000c${n}`,
  name,
  slot: 'dinner' as const,
  recipeId,
  mealtimes: [
    {
      id: `0190a0b0-0000-7000-8000-0000000000d${n}`,
      at,
      attendeeIds: people.slice(0, eaters).map((person) => person.id),
      cookIds: [],
      helpYourself: false
    }
  ]
});
// A recipe for 4 that uses 2 cans: 6 eating need 3 cans, and 4 eating need 2.
// With nothing in stock, Big shop's list is 5 can Beans and 1 bag Peas.
const meals = [
  dinner(1, 'Chilli night', chilliId, '2026-12-26T18:30', 6),
  dinner(2, 'Pea chilli night', peaChilliId, '2026-12-27T18:30', 4)
];
type Trip = NonNullable<SeedHoliday['trips']>[number];
const bigShop: Trip = {
  id: '0190a0b0-0000-7000-8000-0000000000b1',
  name: 'Big shop',
  at: '2026-12-26T10:00',
  sections: [...SHOP_SECTIONS],
  status: 'planned'
};
/** Before now (09:00), still planned, and covering only Bakery, so it buys nothing. */
const earlyShop: Trip = {
  id: '0190a0b0-0000-7000-8000-0000000000b0',
  name: 'Early shop',
  at: '2026-12-26T08:00',
  sections: ['bakery'],
  status: 'planned'
};
const purchase = (n: number, ingredientId: string, quantity: number) => ({
  id: `0190a0b0-0000-7000-8000-0000000001${n}0`,
  kind: 'purchase' as const,
  tripId: bigShop.id,
  ingredientId,
  quantity,
  updatedBy: normal.sub
});

const fill = (text: string, params: Record<string, string | number>) =>
  text.replace(/\{(\w+)\}/g, (match, name: string) => String(params[name] ?? match));

const nav = (page: Page) => page.getByRole('navigation', { name: en.holiday.nav.label });
const overviewLink = (page: Page) =>
  nav(page).getByRole('link', { name: new RegExp(`^${en.holiday.nav.overview}`) });
const stockLink = (page: Page) => nav(page).getByRole('link', { name: en.holiday.nav.stock });
const region = (page: Page, name: string) => page.getByRole('region', { name });
const sheet = (page: Page, title: string) => page.getByRole('dialog', { name: title });
const tripPath = (tripId: string) => `/holidays/${holidayId}/trips/${tripId}`;
/** A trip page's line for an ingredient, in a shop section. */
const listLine = (page: Page, section: string, ingredient: string) =>
  region(page, section).getByRole('listitem').filter({ hasText: ingredient });
const gotItButton = (page: Page, ingredient: string) =>
  page.getByRole('button', { name: fill(en.shopping.gotItLabel, { ingredient }), exact: true });
/** A part-bought line's "Got 4 can already" button, which opens its purchases. */
const alreadyButton = (page: Page, ingredient: string, quantity: number, unit: string) =>
  page.getByRole('button', {
    name: fill(en.shopping.gotAlreadyLabel, {
      already: fill(en.purchase.gotAlready, { quantity, unit }),
      ingredient
    }),
    exact: true
  });
/**
 * Lets a closed sheet's `close` event land. Chromium gives focus back as the
 * dialog shuts, a task before that event, and a sheet reopened in between is
 * shut by it.
 */
const settle = (page: Page) => page.evaluate(() => new Promise((resolve) => setTimeout(resolve)));
/** The header's Finish or Reopen button, not the summary's. */
const statusButton = (page: Page, name: string) =>
  page.locator('header').getByRole('button', { name, exact: true });
/**
 * Taps a selector's radio where it's drawn: its half of the pill, the label
 * holding it (the radio itself is visually hidden).
 */
async function choose(radio: Locator) {
  await radio.locator('xpath=..').click();
  await expect(radio).toBeChecked();
  // Lets the fill finish sliding, so axe sees the settled colours.
  await radio.page().waitForFunction(() => document.getAnimations().length === 0);
}
/** Chooses All on a trip page, so got lines show too. */
const showAll = (page: Page) =>
  choose(
    page
      .getByRole('group', { name: en.trip.show })
      .getByRole('radio', { name: en.trip.showAll, exact: true })
  );
const oneAlert = fill(en.holiday.nav.alert, { section: en.holiday.nav.overview });
const conflictStart = en.mutate.conflict.slice(0, en.mutate.conflict.indexOf('{'));

function seed(
  api: MockApi,
  trips: readonly Trip[],
  stockChanges: SeedHoliday['stockChanges'] = []
) {
  api.users = [
    { sub: normal.sub, name: normal.name },
    { sub: firstLogin.sub, name: firstLogin.name }
  ];
  api.seed({
    holiday: {
      id: holidayId,
      name: 'Summer',
      timeZone: 'Pacific/Auckland',
      startDate: '2026-12-26',
      endDate: '2026-12-28'
    },
    attendees: people,
    meals,
    trips,
    stockChanges,
    members: [normal.sub, firstLogin.sub]
  });
  api.seedCatalogue({
    ingredients: [
      { id: beansId, name: 'Beans', unit: 'can', shopSection: 'pantry', deleted: false },
      { id: peasId, name: 'Peas', unit: 'bag', shopSection: 'frozen', deleted: false },
      { id: milkId, name: 'Milk', unit: 'bottle', shopSection: 'dairy', deleted: false }
    ],
    recipes: [
      {
        id: chilliId,
        name: 'Chilli',
        servings: 4,
        notes: '',
        deleted: false,
        lines: [{ ingredientId: beansId, quantity: 2 }]
      },
      {
        id: peaChilliId,
        name: 'Pea chilli',
        servings: 4,
        notes: '',
        deleted: false,
        lines: [
          { ingredientId: beansId, quantity: 2 },
          { ingredientId: peasId, quantity: 1 }
        ]
      }
    ]
  });
}

async function signIn(page: Page) {
  await page.goto('/');
  await submitSignIn(page, normal.email, normal.password);
  await expect(heading(page, greeting(normal.name))).toBeVisible();
}

/** The friend's first login: a new password, then home. */
async function signInFriend(page: Page) {
  await page.goto('/');
  await submitSignIn(page, firstLogin.email, firstLogin.password);
  await fillNewPassword(page, 'a brand new password');
  await page.getByRole('button', { name: en.login.newPasswordStep.submit }).click();
  await expect(heading(page, greeting(firstLogin.name))).toBeVisible();
}

async function openTripPage(page: Page, trip: Trip) {
  await page.goto(tripPath(trip.id));
  await expect(heading(page, trip.name)).toBeVisible();
}

async function openOverview(page: Page) {
  await overviewLink(page).click();
  await expect(heading(page, 'Summer')).toBeVisible();
}

async function openStock(page: Page) {
  await stockLink(page).click();
  await expect(heading(page, en.stock.heading)).toBeVisible();
}

/** Got it on a line, optionally stepping the quantity down first. */
async function gotIt(page: Page, ingredient: string, prefill: string, less = 0) {
  await gotItButton(page, ingredient).click();
  const dialog = sheet(page, fill(en.purchase.sheet.title, { ingredient }));
  await expect(dialog).toBeVisible();
  const quantity = dialog.getByLabel(en.purchase.sheet.quantity);
  await expect(quantity).toHaveValue(prefill);
  for (let n = 0; n < less; n++) {
    await dialog.getByRole('button', { name: en.purchase.sheet.less }).click();
  }
  await dialog.getByRole('button', { name: en.purchase.sheet.save }).click();
  await expect(dialog).toBeHidden();
}

test.beforeEach(async ({ page }) => {
  // The first morning of the holiday: Big shop and both dinners are still to come.
  await page.clock.setFixedTime(new Date('2026-12-26T09:00:00+13:00'));
});

test.describe('on a phone', () => {
  test.skip(({ isMobile }) => !isMobile, 'shopping mode is phone-first');

  test('shop a trip, finish it with one item short, and reopen it', async ({ page, api }) => {
    seed(api, [bigShop]);
    await signIn(page);
    await openTripPage(page, bigShop);
    await expect(overviewLink(page)).toHaveAccessibleName(en.holiday.nav.overview);

    // One can fewer Beans than the list, and the Peas in full.
    await gotIt(page, 'Beans', '5', 1);
    await expect(listLine(page, en.shopSections.pantry, 'Beans')).toContainText(
      fill(en.purchase.gotAlready, { quantity: 4, unit: 'can' })
    );
    await gotIt(page, 'Peas', '1');
    await expect(listLine(page, en.shopSections.frozen, 'Peas')).toContainText(
      fill(en.purchase.got, { quantity: 1, unit: 'bag' })
    );

    // Milk isn't on the list.
    await page.getByRole('button', { name: en.shopping.addSomethingElse }).click();
    const pick = sheet(page, en.purchase.sheet.somethingElseTitle);
    await expect(pick).toBeVisible();
    await pick.getByRole('combobox', { name: en.purchase.sheet.ingredient }).fill('Mil');
    await expect(page.getByRole('option', { name: /^Milk · bottle/ })).toBeVisible();
    await expectNoAxeViolations(page);
    await page.getByRole('option', { name: /^Milk · bottle/ }).click();
    const milk = sheet(page, fill(en.purchase.sheet.title, { ingredient: 'Milk' }));
    await expect(milk.getByLabel(en.purchase.sheet.quantity)).toHaveValue('1');
    await expectNoAxeViolations(page);
    await milk.getByRole('button', { name: en.purchase.sheet.save }).click();
    await expect(milk).toBeHidden();
    await expect(listLine(page, en.shopSections.dairy, 'Milk')).toContainText(
      fill(en.purchase.gotExtra, { quantity: 1, unit: 'bottle' })
    );
    await expect
      .poll(() => api.facts(holidayId)?.stockChanges)
      .toMatchObject([
        { kind: 'purchase', tripId: bigShop.id, ingredientId: beansId, quantity: 4 },
        { kind: 'purchase', tripId: bigShop.id, ingredientId: peasId, quantity: 1 },
        { kind: 'purchase', tripId: bigShop.id, ingredientId: milkId, quantity: 1 }
      ]);
    // Still planned, so it's counted as buying all 5 cans: no shortfall yet.
    await expect(overviewLink(page)).toHaveAccessibleName(en.holiday.nav.overview);

    await statusButton(page, en.shopping.finish).click();
    const summary = sheet(page, fill(en.finishSummary.title, { trip: 'Big shop' }));
    await expect(summary).toBeVisible();
    await expect(
      summary.getByText(
        fill(en.finishSummary.summary, {
          items: en.finishSummary.oneItem,
          shortfalls: en.finishSummary.oneShortfall
        })
      )
    ).toBeVisible();
    await expect(
      summary.getByRole('list', { name: en.finishSummary.shortHeading }).getByRole('listitem')
    ).toHaveText([fill(en.finishSummary.line, { ingredient: 'Beans', quantity: 1, unit: 'can' })]);
    await expect(
      summary.getByRole('list', { name: en.finishSummary.shortfallsHeading }).getByRole('listitem')
    ).toHaveText([/^Pea chilli night · /]);
    await summary.getByRole('button', { name: en.finishSummary.finish }).click();
    await expect(summary).toBeHidden();
    await expect(statusButton(page, en.shopping.reopen)).toBeVisible();
    await expect(page.getByText(en.shopping.finished, { exact: true })).toBeVisible();
    await expect(gotItButton(page, 'Beans')).toHaveCount(0);
    // A done trip's part-bought line reads as before.
    await expect(listLine(page, en.shopSections.pantry, 'Beans')).toContainText(
      fill(en.purchase.gotShort, { recorded: 4, quantity: 5, unit: 'can' })
    );
    await expect
      .poll(() => api.facts(holidayId)?.trips)
      .toMatchObject([{ id: bigShop.id, status: 'done' }]);

    // Only the 4 cans bought count: 3 for Chilli night leaves 1 of Pea chilli night's 2.
    await openOverview(page);
    await expect(
      region(page, en.overview.shortfalls.heading).getByRole('article', {
        name: 'Pea chilli night',
        exact: true
      })
    ).toBeVisible();
    await expect(overviewLink(page)).toHaveAccessibleName(oneAlert);

    await openTripPage(page, bigShop);
    await statusButton(page, en.shopping.reopen).click();
    await expect(statusButton(page, en.shopping.finish)).toBeVisible();
    await expect
      .poll(() => api.facts(holidayId)?.trips)
      .toMatchObject([{ id: bigShop.id, status: 'planned' }]);
    await openOverview(page);
    await expect(
      region(page, en.overview.shortfalls.heading).getByText(en.overview.shortfalls.none)
    ).toBeVisible();
    await expect(overviewLink(page)).toHaveAccessibleName(en.holiday.nav.overview);
  });

  test('fix a mistake: edit a recorded quantity, then remove a purchase', async ({ page, api }) => {
    seed(api, [bigShop], [purchase(1, beansId, 4), purchase(2, peasId, 1)]);
    await signIn(page);
    await openTripPage(page, bigShop);
    // The got Peas show only with All.
    await showAll(page);

    const beans = listLine(page, en.shopSections.pantry, 'Beans');
    await expect(beans).toContainText(fill(en.purchase.gotAlready, { quantity: 4, unit: 'can' }));
    await alreadyButton(page, 'Beans', 4, 'can').click();
    const beansList = sheet(page, fill(en.purchase.sheet.lineTitle, { ingredient: 'Beans' }));
    await expect(beansList).toBeVisible();
    await expectNoAxeViolations(page);
    const params = { quantity: 4, unit: 'can', name: normal.name };
    await beansList
      .getByRole('button', { name: fill(en.purchase.sheet.editPurchase, params) })
      .click();
    const edit = sheet(page, fill(en.purchase.sheet.editTitle, { ingredient: 'Beans' }));
    await expect(edit.getByLabel(en.purchase.sheet.quantity)).toHaveValue('4');
    await expectNoAxeViolations(page);
    await edit.getByLabel(en.purchase.sheet.quantity).fill('5');
    await edit.getByRole('button', { name: en.purchase.sheet.save }).click();
    await expect(edit).toBeHidden();
    await expect(beans).toContainText(fill(en.purchase.got, { quantity: 5, unit: 'can' }));
    expect(
      api.facts(holidayId)?.stockChanges.find((change) => change.ingredientId === beansId)
    ).toMatchObject({ quantity: 5, version: 2 });

    const peas = listLine(page, en.shopSections.frozen, 'Peas');
    await peas.getByRole('button').click();
    const peasList = sheet(page, fill(en.purchase.sheet.lineTitle, { ingredient: 'Peas' }));
    await peasList
      .getByRole('button', {
        name: fill(en.purchase.sheet.removePurchase, {
          quantity: 1,
          unit: 'bag',
          name: normal.name
        })
      })
      .click();
    await expect(peasList).toBeHidden();
    await expect(gotItButton(page, 'Peas')).toBeVisible();
    await expect(peas).toContainText(fill(en.trip.quantity, { quantity: 1, unit: 'bag' }));
    await expect
      .poll(() => api.facts(holidayId)?.stockChanges)
      .toMatchObject([{ ingredientId: beansId, quantity: 5 }]);
  });

  test('a part-bought line shows what is left until the rest is got', async ({ page, api }) => {
    seed(api, [bigShop]);
    await signIn(page);
    await openTripPage(page, bigShop);
    const beans = listLine(page, en.shopSections.pantry, 'Beans');

    // 3 of the list's 5 cans: 2 left, the purchase under the name, and no tick.
    await gotIt(page, 'Beans', '5', 2);
    await expect(beans).toContainText(fill(en.trip.quantity, { quantity: 2, unit: 'can' }));
    await expect(beans).toContainText(fill(en.purchase.gotAlready, { quantity: 3, unit: 'can' }));
    await expect(beans).not.toContainText(en.shopping.tick);
    await expect(beans).not.toContainText(
      fill(en.purchase.gotShort, { recorded: 3, quantity: 5, unit: 'can' })
    );
    await expect(gotItButton(page, 'Beans')).toBeVisible();
    await expectNoAxeViolations(page);

    // "Got 3 can already" opens the line's purchases.
    await alreadyButton(page, 'Beans', 3, 'can').click();
    const purchases = sheet(page, fill(en.purchase.sheet.lineTitle, { ingredient: 'Beans' }));
    await expect(purchases).toBeVisible();
    await expect(
      purchases.getByRole('button', {
        name: fill(en.purchase.sheet.editPurchase, { quantity: 3, unit: 'can', name: normal.name })
      })
    ).toBeVisible();
    await expectNoAxeViolations(page);
    await purchases.getByRole('button', { name: en.purchase.sheet.close, exact: true }).click();
    await expect(purchases).toBeHidden();
    await settle(page);

    // Got it again is prefilled with what's left; saving it finishes the line.
    await gotIt(page, 'Beans', '2');
    await expect(beans).toContainText(fill(en.purchase.got, { quantity: 5, unit: 'can' }));
    await expect(beans).toContainText(en.shopping.tick);
    await expect(alreadyButton(page, 'Beans', 3, 'can')).toHaveCount(0);
    await expect(gotItButton(page, 'Beans')).toHaveCount(0);
    await expect
      .poll(() => api.facts(holidayId)?.stockChanges)
      .toMatchObject([
        { kind: 'purchase', tripId: bigShop.id, ingredientId: beansId, quantity: 3 },
        { kind: 'purchase', tripId: bigShop.id, ingredientId: beansId, quantity: 2 }
      ]);
  });

  test('a part-bought line from the keyboard', async ({ page, api }) => {
    seed(api, [bigShop], [purchase(1, beansId, 3)]);
    await signIn(page);
    await openTripPage(page, bigShop);
    const beans = listLine(page, en.shopSections.pantry, 'Beans');
    const beansGotIt = gotItButton(page, 'Beans');

    // Its purchases open with Enter, and Escape returns focus to its Got it.
    await tabTo(page, alreadyButton(page, 'Beans', 3, 'can'));
    await page.keyboard.press('Enter');
    const purchases = sheet(page, fill(en.purchase.sheet.lineTitle, { ingredient: 'Beans' }));
    await expect(purchases).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(purchases).toBeHidden();
    await settle(page);
    await expectFocusRing(beansGotIt);

    // Got it opens prefilled with what's left; Escape returns focus to it too.
    await page.keyboard.press('Enter');
    const dialog = sheet(page, fill(en.purchase.sheet.title, { ingredient: 'Beans' }));
    await expect(dialog).toBeVisible();
    const quantity = dialog.getByLabel(en.purchase.sheet.quantity);
    await expect(quantity).toHaveValue('2');
    await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden();
    await settle(page);
    await expectFocusRing(beansGotIt);

    // Enter again: the sheet opens on its quantity, and Enter there saves the rest.
    await page.keyboard.press('Enter');
    await expect(dialog).toBeVisible();
    await expect(quantity).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(dialog).toBeHidden();
    await expect(beans).toContainText(fill(en.purchase.got, { quantity: 5, unit: 'can' }));
    // Focus moves to the recorded line.
    await expect(beans.getByRole('button')).toBeFocused();
    await expect
      .poll(() => api.facts(holidayId)?.stockChanges)
      .toMatchObject([
        { ingredientId: beansId, quantity: 3 },
        { ingredientId: beansId, quantity: 2 }
      ]);
  });

  test('two shoppers tick different lines of one trip without clashing', async ({
    page,
    api,
    browser
  }, testInfo) => {
    seed(api, [bigShop]);
    const friendContext = await browser.newContext({
      ...devices['Pixel 7'],
      baseURL: testInfo.project.use.baseURL
    });
    try {
      const friend = await friendContext.newPage();
      await friend.clock.setFixedTime(new Date('2026-12-26T09:00:00+13:00'));
      await api.install(friend);

      await signIn(page);
      await signInFriend(friend);
      await openTripPage(page, bigShop);
      await openTripPage(friend, bigShop);
      // With All, each sees the other's got line after a refresh.
      await showAll(page);
      await showAll(friend);

      await gotIt(page, 'Beans', '5');
      await gotIt(friend, 'Peas', '1');
      // Each sees only their own tick until they refresh.
      await expect(gotItButton(page, 'Peas')).toBeVisible();
      await expect(gotItButton(friend, 'Beans')).toBeVisible();

      for (const shopper of [page, friend]) {
        await shopper.getByRole('button', { name: en.holiday.refresh, exact: true }).click();
        await expect(listLine(shopper, en.shopSections.pantry, 'Beans')).toContainText(
          fill(en.purchase.got, { quantity: 5, unit: 'can' })
        );
        await expect(listLine(shopper, en.shopSections.frozen, 'Peas')).toContainText(
          fill(en.purchase.got, { quantity: 1, unit: 'bag' })
        );
        await expect(shopper.getByText(conflictStart)).toHaveCount(0);
      }
      await expect
        .poll(() => api.facts(holidayId)?.stockChanges)
        .toMatchObject([
          { ingredientId: beansId, quantity: 5, updatedBy: normal.sub },
          { ingredientId: peasId, quantity: 1, updatedBy: firstLogin.sub }
        ]);
    } finally {
      await friendContext.close();
    }
  });

  test.describe('copying a list as text', () => {
    /** Finished before now, with nothing bought: nothing to send. */
    const doneShop: Trip = {
      id: '0190a0b0-0000-7000-8000-0000000000b2',
      name: 'Done shop',
      at: '2026-12-26T07:00',
      sections: [...SHOP_SECTIONS],
      status: 'done'
    };
    // 4 of Big shop's 5 cans of Beans are bought, so 1 is left, and all the Peas.
    const bigShopLabel = fill(en.shopping.listHeader, {
      trip: 'Big shop',
      at: 'Sat 26 Dec 10:00'
    });
    const bigShopText = [
      bigShopLabel,
      `${en.shopSections.frozen}\n- Peas, 1 bag`,
      `${en.shopSections.pantry}\n- Beans, 1 can`
    ].join('\n\n');
    const liveRegion = (page: Page, text: string) =>
      page.locator('[aria-live="polite"]', { hasText: text });
    const clipboard = (page: Page) => page.evaluate(() => navigator.clipboard.readText());

    test.beforeEach(async ({ page, api }) => {
      // No share sheet, so the button copies; and the test can read the clipboard back.
      await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
      await page.addInitScript(() => {
        Reflect.deleteProperty(Navigator.prototype, 'share');
      });
      seed(api, [doneShop, earlyShop, bigShop], [purchase(1, beansId, 4)]);
      await signIn(page);
    });

    test('copy the list from the trip page', async ({ page }) => {
      await openTripPage(page, bigShop);
      await expect(page.getByRole('button', { name: en.shopping.shareList })).toHaveCount(0);
      const copy = page.getByRole('button', { name: en.shopping.copyList, exact: true });
      await copy.click();
      await expect(liveRegion(page, en.shopping.listCopied)).toHaveText(en.shopping.listCopied);
      await expect(copy).toContainText(en.shopping.tick);
      expect(await clipboard(page)).toBe(bigShopText);
      await expectNoAxeViolations(page);
    });

    test('copy a list from the trips list', async ({ page }) => {
      await page.goto(`/holidays/${holidayId}/trips`);
      await expect(heading(page, en.trips.heading)).toBeVisible();
      const copyButton = (trip: string) =>
        page.getByRole('button', { name: fill(en.shopping.copyListLabel, { trip }), exact: true });
      // Only Big shop has something left to buy.
      const anyCopy = new RegExp(`^${fill(en.shopping.copyListLabel, { trip: '' })}`);
      await expect(page.getByRole('button', { name: anyCopy })).toHaveCount(1);
      await copyButton(bigShopLabel).click();
      const copied = fill(en.shopping.listCopiedTrip, { trip: bigShopLabel });
      await expect(liveRegion(page, copied)).toHaveText(copied);
      expect(await clipboard(page)).toBe(bigShopText);
      await expectNoAxeViolations(page);
    });

    test('no button on a done trip or one with nothing to buy', async ({ page }) => {
      for (const trip of [doneShop, earlyShop]) {
        await openTripPage(page, trip);
        await expect(page.getByRole('button', { name: en.shopping.copyList })).toHaveCount(0);
      }
    });
  });

  test('a past unfinished trip is flagged until it is finished', async ({ page, api }) => {
    seed(api, [earlyShop, bigShop]);
    await signIn(page);
    await page.goto(`/holidays/${holidayId}`);
    await expect(heading(page, 'Summer')).toBeVisible();
    const warning = fill(en.overview.warnings.tripNotFinished, { trip: 'Early shop' });
    const warnings = region(page, en.overview.warnings.heading);
    await expect(warnings.getByText(warning)).toBeVisible();
    await expect(
      warnings.getByRole('link', {
        name: fill(en.overview.warnings.openTripLabel, { trip: 'Early shop' })
      })
    ).toHaveAttribute('href', tripPath(earlyShop.id));

    await openStock(page);
    const banner = page.getByRole('complementary', { name: en.stock.unfinished.label });
    await expect(banner).toContainText(fill(en.stock.unfinished.one, { trips: 'Early shop' }));
    await banner.getByRole('link', { name: 'Early shop' }).click();
    await expect(heading(page, 'Early shop')).toBeVisible();

    // Nothing to buy, so it finishes at once.
    await statusButton(page, en.shopping.finish).click();
    await expect(statusButton(page, en.shopping.reopen)).toBeVisible();

    await openStock(page);
    await expect(page.getByRole('complementary', { name: en.stock.unfinished.label })).toHaveCount(
      0
    );
    await openOverview(page);
    await expect(warnings.getByText(en.overview.warnings.none)).toBeVisible();
    await expect(overviewLink(page)).toHaveAccessibleName(en.holiday.nav.overview);
  });

  test('the next 48 hours lists the trip and the dinners in order', async ({ page, api }) => {
    seed(api, [bigShop]);
    await signIn(page);
    await page.goto(`/holidays/${holidayId}`);
    await expect(heading(page, 'Summer')).toBeVisible();
    const next48 = region(page, en.overview.next48.heading);
    await expect(next48.getByRole('listitem')).toHaveText([
      /10:00\s*Big shop\s*2 items/,
      /18:30\s*Chilli night\s*Chilli/,
      /18:30\s*Pea chilli night\s*Pea chilli/
    ]);
    // Each dinner names who's eating with an icon each: six fit without a "+N".
    const chilliNight = next48.getByRole('listitem').nth(1);
    const peaChilliNight = next48.getByRole('listitem').nth(2);
    await expect(chilliNight.getByRole('img')).toHaveCount(6);
    for (const person of people) {
      await expect(chilliNight.getByRole('img', { name: person.name, exact: true })).toBeVisible();
    }
    await expect(peaChilliNight.getByRole('img')).toHaveCount(4);
    for (const person of people.slice(0, 4)) {
      await expect(
        peaChilliNight.getByRole('img', { name: person.name, exact: true })
      ).toBeVisible();
    }
    await next48.getByRole('link', { name: 'Big shop' }).click();
    await expect(heading(page, 'Big shop')).toBeVisible();
  });

  test.describe('the trip view: To get or All, Sections or A–Z', () => {
    const spinachId = '0190a0b0-0000-7000-8000-0000000000f4';
    const showGroup = (page: Page) => page.getByRole('group', { name: en.trip.show });
    const orderGroup = (page: Page) => page.getByRole('group', { name: en.trip.order });
    const radio = (group: Locator, name: string) => group.getByRole('radio', { name, exact: true });
    const toGet = (page: Page) => radio(showGroup(page), en.trip.toGet);
    const all = (page: Page) => radio(showGroup(page), en.trip.showAll);
    const bySections = (page: Page) => radio(orderGroup(page), en.trip.bySections);
    const byName = (page: Page) => radio(orderGroup(page), en.trip.byName);
    /** A–Z's one list, named by the Shopping list heading. */
    const oneList = (page: Page) => region(page, en.trip.listHeading).getByRole('listitem');
    const sectionHeadings = (page: Page) =>
      page.getByRole('heading', {
        level: 3,
        name: new RegExp(`^(${en.shopSections.pantry}|${en.shopSections.frozen})$`)
      });
    /** A radio's drawn half: the label holding it, which shows its focus ring. */
    const half = (target: Locator) => target.locator('xpath=ancestor::label[1]');
    async function expectHalfRing(target: Locator) {
      await expect(target).toBeFocused();
      const ring = await half(target).evaluate((el) => {
        const style = getComputedStyle(el);
        return { style: style.outlineStyle, width: parseFloat(style.outlineWidth) };
      });
      expect(ring.style, 'focus ring').not.toBe('none');
      expect(ring.width, 'focus ring width').toBeGreaterThan(0);
    }

    // Pea chilli also wants 1 bag of Spinach, so Frozen has Peas (got) and Spinach.
    test.beforeEach(({ api }) => {
      seed(api, [bigShop], [purchase(2, peasId, 1)]);
      api.seedCatalogue({
        ingredients: [
          { id: spinachId, name: 'Spinach', unit: 'bag', shopSection: 'frozen', deleted: false }
        ],
        recipes: [
          {
            id: peaChilliId,
            name: 'Pea chilli',
            servings: 4,
            notes: '',
            deleted: false,
            lines: [
              { ingredientId: beansId, quantity: 2 },
              { ingredientId: peasId, quantity: 1 },
              { ingredientId: spinachId, quantity: 1 }
            ]
          }
        ]
      });
    });

    test('switch to All and A–Z, and back', async ({ page }) => {
      await signIn(page);
      await openTripPage(page, bigShop);

      // To get and Sections at first: the got Peas are hidden.
      await expect(toGet(page)).toBeChecked();
      await expect(bySections(page)).toBeChecked();
      await expect(listLine(page, en.shopSections.frozen, 'Spinach')).toBeVisible();
      await expect(listLine(page, en.shopSections.frozen, 'Peas')).toHaveCount(0);
      await expectNoAxeViolations(page);

      // All: the Peas come back, last in Frozen though they sort first.
      await choose(all(page));
      await expect(region(page, en.shopSections.frozen).getByRole('listitem')).toHaveText([
        /^\s*Spinach/,
        /^\s*Peas/
      ]);
      await expect(listLine(page, en.shopSections.frozen, 'Peas')).toContainText(en.shopping.tick);
      await expectNoAxeViolations(page);

      // A–Z: one list, each line's section under its name, and no section headings.
      await choose(byName(page));
      await expect(sectionHeadings(page)).toHaveCount(0);
      await expect(oneList(page)).toHaveText([
        new RegExp(`^\\s*Beans\\s*${en.shopSections.pantry}`),
        new RegExp(`^\\s*Spinach\\s*${en.shopSections.frozen}`),
        new RegExp(`^\\s*Peas\\s*${en.shopSections.frozen}`)
      ]);
      await expectNoAxeViolations(page);

      // A–Z with To get: the Peas go again.
      await choose(toGet(page));
      await expect(oneList(page)).toHaveText([/^\s*Beans/, /^\s*Spinach/]);
      await expectNoAxeViolations(page);

      // Back to Sections.
      await choose(bySections(page));
      await expect(sectionHeadings(page)).toHaveCount(2);
      await expect(region(page, en.shopSections.frozen).getByRole('listitem')).toHaveText([
        /^\s*Spinach/
      ]);
      await expect(listLine(page, en.shopSections.pantry, 'Beans')).not.toContainText(
        en.shopSections.pantry
      );
    });

    test('a line got with To get on stays until a selector changes', async ({ page }) => {
      await signIn(page);
      await openTripPage(page, bigShop);
      const beans = listLine(page, en.shopSections.pantry, 'Beans');

      await gotIt(page, 'Beans', '5');
      await expect(beans).toContainText(fill(en.purchase.got, { quantity: 5, unit: 'can' }));
      await expect(beans).toContainText(en.shopping.tick);
      await expect(beans.getByRole('button')).toBeFocused();

      // Changing either selector lets it go.
      await choose(byName(page));
      await expect(oneList(page)).toHaveText([/^\s*Spinach/]);
      await choose(bySections(page));
      await expect(beans).toHaveCount(0);
      await expect(region(page, en.shopSections.pantry)).toHaveCount(0);

      // With every line got, the list says so.
      await gotIt(page, 'Spinach', '1');
      await choose(all(page));
      await choose(toGet(page));
      await expect(page.getByText(en.trip.allGot, { exact: true })).toBeVisible();
      await expect(page.getByRole('button', { name: en.shopping.addSomethingElse })).toBeVisible();
      await expectNoAxeViolations(page);
    });

    test('the choices are kept after a reload', async ({ page }) => {
      await signIn(page);
      await openTripPage(page, bigShop);
      await choose(all(page));
      await choose(byName(page));
      await expect(oneList(page)).toHaveCount(3);

      await page.reload();
      await expect(heading(page, bigShop.name)).toBeVisible();
      await expect(all(page)).toBeChecked();
      await expect(byName(page)).toBeChecked();
      await expect(oneList(page)).toHaveCount(3);
      const saved = await page.evaluate(() => localStorage.getItem('meal-planner:trip-view'));
      expect(JSON.parse(saved ?? 'null')).toEqual({ showGot: true, bySection: false });
    });

    test('the selectors from the keyboard', async ({ page }) => {
      await signIn(page);
      await openTripPage(page, bigShop);

      // Tab reaches the chosen half of Show, with a ring round it.
      await expect(toGet(page)).toHaveCount(1);
      for (let n = 0; n < 100; n++) {
        await page.keyboard.press('Tab');
        if (await toGet(page).evaluate((el) => el === document.activeElement)) break;
      }
      await expectHalfRing(toGet(page));

      // Arrow keys move the choice, and the ring with it.
      await page.keyboard.press('ArrowRight');
      await expect(all(page)).toBeChecked();
      await expectHalfRing(all(page));
      await expect(listLine(page, en.shopSections.frozen, 'Peas')).toBeVisible();
      await page.keyboard.press('ArrowLeft');
      await expect(toGet(page)).toBeChecked();
      await expectHalfRing(toGet(page));
      await expect(listLine(page, en.shopSections.frozen, 'Peas')).toHaveCount(0);

      // Tab moves on to Order, and an arrow chooses A–Z.
      await page.keyboard.press('Tab');
      await expectHalfRing(bySections(page));
      await page.keyboard.press('ArrowRight');
      await expect(byName(page)).toBeChecked();
      await expectHalfRing(byName(page));
      await expect(sectionHeadings(page)).toHaveCount(0);
    });

    test('at 360 px wide the selectors are whole and nothing scrolls sideways', async ({
      page
    }, testInfo) => {
      await page.setViewportSize({ width: 360, height: 640 });
      await signIn(page);
      await openTripPage(page, bigShop);
      const show = await showGroup(page).boundingBox();
      const order = await orderGroup(page).boundingBox();
      const overflow = await page.evaluate(() => ({
        scrollWidth: document.documentElement.scrollWidth,
        clientWidth: document.documentElement.clientWidth
      }));
      testInfo.annotations.push({
        type: 'measured',
        description: JSON.stringify({ show, order, ...overflow })
      });
      if (!show || !order) throw new Error('a selector has no box');
      // Side by side, or stacked when the font is wide (as on Linux CI) or the text
      // large: either way each is whole, inside the page.
      for (const box of [show, order]) {
        expect(box.x).toBeGreaterThanOrEqual(0);
        expect(box.x + box.width).toBeLessThanOrEqual(overflow.clientWidth);
      }
      if (Math.abs(show.y - order.y) < 1) {
        expect(order.x).toBeGreaterThanOrEqual(show.x + show.width);
      } else {
        expect(order.y).toBeGreaterThanOrEqual(show.y + show.height);
      }
      expect(overflow.scrollWidth).toBeLessThanOrEqual(overflow.clientWidth);
    });
  });
});

test.describe('not getting', () => {
  const spinachId = '0190a0b0-0000-7000-8000-0000000000f4';
  const radio = (page: Page, group: string, name: string) =>
    page.getByRole('group', { name: group }).getByRole('radio', { name, exact: true });
  const toGet = (page: Page) => radio(page, en.trip.show, en.trip.toGet);
  const byName = (page: Page) => radio(page, en.trip.order, en.trip.byName);
  const bySections = (page: Page) => radio(page, en.trip.order, en.trip.bySections);
  const gotItSheet = (page: Page, ingredient: string) =>
    sheet(page, fill(en.purchase.sheet.title, { ingredient }));
  const undoSheet = (page: Page, ingredient: string) =>
    sheet(page, fill(en.purchase.sheet.notGettingTitle, { ingredient }));
  const notGettingButton = (dialog: Locator, rest = false) =>
    dialog.getByRole('button', {
      name: rest ? en.purchase.sheet.notGettingRest : en.purchase.sheet.notGetting,
      exact: true
    });
  const peas = (page: Page) => listLine(page, en.shopSections.frozen, 'Peas');
  // Peas are only in Pea chilli: without them, that dinner is short.
  const peasCost = fill(en.notGettingCost.one, {
    meal: fill(en.notGettingCost.meal, { meal: 'Pea chilli night', day: 'Sun 27 Dec' })
  });

  /** Got it on a line, then Not getting it (or the rest) from its sheet. */
  async function markNotGetting(page: Page, ingredient: string, rest = false) {
    await gotItButton(page, ingredient).click();
    const dialog = gotItSheet(page, ingredient);
    await expect(dialog).toBeVisible();
    await notGettingButton(dialog, rest).click();
    await expect(dialog).toBeHidden();
    await settle(page);
  }

  // Pea chilli also wants 1 bag of Spinach, so Frozen has Peas and Spinach.
  test.beforeEach(({ api }) => {
    seed(api, [bigShop]);
    api.seedCatalogue({
      ingredients: [
        { id: spinachId, name: 'Spinach', unit: 'bag', shopSection: 'frozen', deleted: false }
      ],
      recipes: [
        {
          id: peaChilliId,
          name: 'Pea chilli',
          servings: 4,
          notes: '',
          deleted: false,
          lines: [
            { ingredientId: beansId, quantity: 2 },
            { ingredientId: peasId, quantity: 1 },
            { ingredientId: spinachId, quantity: 1 }
          ]
        }
      ]
    });
  });

  test.describe('on a phone', () => {
    test.skip(({ isMobile }) => !isMobile, 'shopping mode is phone-first');

    test('mark a line not getting, see what it costs, and undo it', async ({ page, api }) => {
      await signIn(page);
      await openTripPage(page, bigShop);
      await expect(overviewLink(page)).toHaveAccessibleName(en.holiday.nav.overview);

      // The Got it sheet offers Not getting it, with the meal it would leave short.
      await gotItButton(page, 'Peas').click();
      const dialog = gotItSheet(page, 'Peas');
      await expect(dialog).toBeVisible();
      const mark = notGettingButton(dialog);
      await expect(mark).toBeVisible();
      await expect(dialog.getByText(peasCost, { exact: true })).toBeVisible();
      await expect(mark).toHaveAccessibleDescription(peasCost);

      // Marked: the sheet closes, and the line stays, muted, saying so.
      await mark.click();
      await expect(dialog).toBeHidden();
      await expect(peas(page)).toBeVisible();
      await expect(peas(page)).toContainText(en.purchase.notGetting);
      await expect(peas(page).locator('.got.muted')).toBeVisible();
      await expect(gotItButton(page, 'Peas')).toHaveCount(0);
      await expect
        .poll(() => api.facts(holidayId)?.stockChanges)
        .toMatchObject([{ kind: 'notGetting', tripId: bigShop.id, ingredientId: peasId }]);
      // The shortfall it makes shows on Overview's badge at once.
      await expect(overviewLink(page)).toHaveAccessibleName(oneAlert);

      // Changing a selector lets it go under To get; All shows it last in Frozen.
      await choose(byName(page));
      await choose(bySections(page));
      await expect(toGet(page)).toBeChecked();
      await expect(peas(page)).toHaveCount(0);
      await expect(listLine(page, en.shopSections.frozen, 'Spinach')).toBeVisible();
      await showAll(page);
      await expect(region(page, en.shopSections.frozen).getByRole('listitem')).toHaveText([
        /^\s*Spinach/,
        new RegExp(`^\\s*Peas.*${en.purchase.notGetting}`)
      ]);

      // Tapping it opens the undo sheet; Get it after all puts it back.
      await peas(page).getByRole('button').click();
      const undo = undoSheet(page, 'Peas');
      await expect(undo).toBeVisible();
      await expect(undo.getByText(en.purchase.sheet.notGettingIt, { exact: true })).toBeVisible();
      await undo.getByRole('button', { name: en.purchase.sheet.getAfterAll, exact: true }).click();
      await expect(undo).toBeHidden();
      await expect(gotItButton(page, 'Peas')).toBeVisible();
      await expect(peas(page)).not.toContainText(en.purchase.notGetting);
      await expect(peas(page)).toContainText(fill(en.trip.quantity, { quantity: 1, unit: 'bag' }));
      await expect.poll(() => api.facts(holidayId)?.stockChanges).toEqual([]);
      await expect(overviewLink(page)).toHaveAccessibleName(en.holiday.nav.overview);
    });

    test('a part-got line: not getting the rest', async ({ page, api }) => {
      await signIn(page);
      await openTripPage(page, bigShop);
      const beans = listLine(page, en.shopSections.pantry, 'Beans');

      // 3 of 5 cans: 3 for Chilli night leaves Pea chilli night short without the rest.
      await gotIt(page, 'Beans', '5', 2);
      await settle(page);
      await gotItButton(page, 'Beans').click();
      const dialog = gotItSheet(page, 'Beans');
      await expect(dialog).toBeVisible();
      await expect(notGettingButton(dialog)).toHaveCount(0);
      await expect(dialog.getByText(peasCost, { exact: true })).toBeVisible();
      await notGettingButton(dialog, true).click();
      await expect(dialog).toBeHidden();

      await expect(beans).toContainText(
        fill(en.purchase.gotNotGettingRest, { recorded: 3, quantity: 5, unit: 'can' })
      );
      await expect(gotItButton(page, 'Beans')).toHaveCount(0);
      await expect(alreadyButton(page, 'Beans', 3, 'can')).toHaveCount(0);
      await expect(overviewLink(page)).toHaveAccessibleName(oneAlert);
      await expect
        .poll(() => api.facts(holidayId)?.stockChanges)
        .toMatchObject([
          { kind: 'purchase', ingredientId: beansId, quantity: 3 },
          { kind: 'notGetting', tripId: bigShop.id, ingredientId: beansId }
        ]);

      // Its undo sheet says what was got.
      await settle(page);
      await beans.getByRole('button').click();
      const undo = undoSheet(page, 'Beans');
      await expect(undo).toBeVisible();
      await expect(
        undo.getByText(
          fill(en.purchase.sheet.notGettingTheRest, { recorded: 3, quantity: 5, unit: 'can' }),
          { exact: true }
        )
      ).toBeVisible();
    });

    test('finish a trip with a line marked not getting', async ({ page, api }) => {
      await signIn(page);
      await openTripPage(page, bigShop);
      await markNotGetting(page, 'Peas');
      await gotIt(page, 'Beans', '5');
      await settle(page);
      await gotIt(page, 'Spinach', '1');
      await settle(page);

      await statusButton(page, en.shopping.finish).click();
      const summary = sheet(page, fill(en.finishSummary.title, { trip: 'Big shop' }));
      await expect(summary).toBeVisible();
      await expect(summary.getByText(en.finishSummary.oneMealShort, { exact: true })).toBeVisible();
      await expect(
        summary.getByText(fill(en.finishSummary.notGetting, { items: 'Peas' }), { exact: true })
      ).toBeVisible();
      await expect(
        summary
          .getByRole('list', { name: en.finishSummary.shortfallsHeading })
          .getByRole('listitem')
      ).toHaveText([
        fill(en.finishSummary.shortfall, {
          meal: 'Pea chilli night',
          day: 'Sun 27 Dec',
          time: '18:30'
        })
      ]);
      await expect(
        summary.getByRole('heading', { name: en.finishSummary.shortHeading, exact: true })
      ).toHaveCount(0);
      await summary.getByRole('button', { name: en.finishSummary.finish }).click();
      await expect(summary).toBeHidden();
      await expect(statusButton(page, en.shopping.reopen)).toBeVisible();
      await expect
        .poll(() => api.facts(holidayId)?.trips)
        .toMatchObject([{ id: bigShop.id, status: 'done' }]);

      // Done: the line says Not getting, with nothing to tap.
      await expect(peas(page)).toContainText(en.purchase.notGetting);
      await expect(peas(page)).not.toContainText(en.purchase.notBought);
      await expect(peas(page).getByRole('button')).toHaveCount(0);
      await expect(overviewLink(page)).toHaveAccessibleName(oneAlert);
    });
  });

  test('passes axe with the not getting sheets open and a marked line', async ({ page }) => {
    await signIn(page);
    await openTripPage(page, bigShop);

    await gotItButton(page, 'Peas').click();
    const dialog = gotItSheet(page, 'Peas');
    await expect(dialog.getByText(peasCost, { exact: true })).toBeVisible();
    await expectNoAxeViolations(page);
    await notGettingButton(dialog).click();
    await expect(dialog).toBeHidden();
    await settle(page);

    await expect(peas(page)).toContainText(en.purchase.notGetting);
    await expectNoAxeViolations(page);

    await peas(page).getByRole('button').click();
    const undo = undoSheet(page, 'Peas');
    await expect(undo).toBeVisible();
    await expectNoAxeViolations(page);
  });
});

test.describe('find by letter', () => {
  const spinachId = '0190a0b0-0000-7000-8000-0000000000f4';
  const tab = (page: Page) =>
    page.getByRole('button', { name: en.findByLetter.tabName, exact: true });
  const column = (page: Page) => page.getByRole('dialog', { name: en.findByLetter.dialog });
  const letterButton = (page: Page, letter: string) =>
    column(page).getByRole('button', { name: letter, exact: true });
  const chip = (page: Page, letter: string) =>
    page.getByRole('button', { name: fill(en.findByLetter.chipLabel, { letter }), exact: true });
  const status = (page: Page) => page.getByTestId('find-by-letter-status');
  const beans = (page: Page) => listLine(page, en.shopSections.pantry, 'Beans');
  const peas = (page: Page) => listLine(page, en.shopSections.frozen, 'Peas');
  const spinach = (page: Page) => listLine(page, en.shopSections.frozen, 'Spinach');
  /** Every line back: Beans in Pantry, and Peas and Spinach in Frozen. */
  async function expectFullList(page: Page) {
    await expect(beans(page)).toBeVisible();
    await expect(peas(page)).toBeVisible();
    await expect(spinach(page)).toBeVisible();
  }
  /** Only Spinach: the S filter. */
  async function expectOnlySpinach(page: Page) {
    await expect(spinach(page)).toBeVisible();
    await expect(beans(page)).toHaveCount(0);
    await expect(peas(page)).toHaveCount(0);
  }
  /** Lets the column finish sliding in, so axe and boxes see it settled. */
  const stillness = (page: Page) =>
    page.waitForFunction(() => document.getAnimations().length === 0);

  // Pea chilli also wants 1 bag of Spinach: Big shop's list is Beans, Peas and
  // Spinach, so the letters are B, P and S.
  test.beforeEach(async ({ api, page }) => {
    seed(api, [bigShop]);
    api.seedCatalogue({
      ingredients: [
        { id: spinachId, name: 'Spinach', unit: 'bag', shopSection: 'frozen', deleted: false }
      ],
      recipes: [
        {
          id: peaChilliId,
          name: 'Pea chilli',
          servings: 4,
          notes: '',
          deleted: false,
          lines: [
            { ingredientId: beansId, quantity: 2 },
            { ingredientId: peasId, quantity: 1 },
            { ingredientId: spinachId, quantity: 1 }
          ]
        }
      ]
    });
    await signIn(page);
    await openTripPage(page, bigShop);
    await expectFullList(page);
  });

  test('tap the tab, pick a letter, and clear it', async ({ page, isMobile }) => {
    test.skip(!isMobile, 'tapping is the phone path');
    await expect(tab(page)).toBeVisible();
    await expect(tab(page)).toHaveAttribute('aria-expanded', 'false');

    await tab(page).click();
    await expect(column(page)).toBeVisible();
    await expect(tab(page)).toHaveAttribute('aria-expanded', 'true');
    await expect(column(page).getByRole('button')).toHaveText(['B', 'P', 'S']);

    // S: only Spinach, its word underlined, and the chip to clear it.
    await letterButton(page, 'S').click();
    await expect(column(page)).toBeHidden();
    await expectOnlySpinach(page);
    const match = spinach(page).locator('.match');
    await expect(match).toHaveText('Spinach');
    expect(await match.evaluate((el) => getComputedStyle(el).textDecorationLine)).toContain(
      'underline'
    );
    await expect(chip(page, 'S')).toBeVisible();
    await expect(chip(page, 'S')).toContainText(fill(en.findByLetter.chip, { letter: 'S' }));
    await expect(status(page)).toHaveText(fill(en.findByLetter.foundOne, { letter: 'S' }));

    // The chip clears it: every line back, and focus on the tab.
    await chip(page, 'S').click();
    await expectFullList(page);
    await expect(chip(page, 'S')).toHaveCount(0);
    await expect(spinach(page).locator('.match')).toHaveCount(0);
    await expect(tab(page)).toBeFocused();
    await expect(status(page)).toHaveText(en.findByLetter.cleared);
  });

  test('from the keyboard', async ({ page, isMobile }) => {
    test.skip(isMobile, 'a hardware keyboard is the desktop path');
    await tabTo(page, tab(page));

    // Enter opens the column on the first letter; the arrows move through it.
    await page.keyboard.press('Enter');
    await expect(column(page)).toBeVisible();
    await expect(letterButton(page, 'B')).toBeFocused();
    await page.keyboard.press('ArrowDown');
    await expect(letterButton(page, 'P')).toBeFocused();
    await page.keyboard.press('ArrowDown');
    await expect(letterButton(page, 'S')).toBeFocused();
    await page.keyboard.press('ArrowUp');
    await expect(letterButton(page, 'P')).toBeFocused();

    // Enter picks P: only Peas, and focus back on the tab.
    await page.keyboard.press('Enter');
    await expect(column(page)).toBeHidden();
    await expect(peas(page)).toBeVisible();
    await expect(beans(page)).toHaveCount(0);
    await expect(spinach(page)).toHaveCount(0);
    await expect(chip(page, 'P')).toBeVisible();
    await expect(tab(page)).toBeFocused();
    await expect(tab(page)).toHaveAttribute('aria-expanded', 'false');

    // Escape, with the column closed, clears it.
    await page.keyboard.press('Escape');
    await expectFullList(page);
    await expect(chip(page, 'P')).toHaveCount(0);

    // A letter not on the list does nothing; one on it filters by it.
    await page.keyboard.press('m');
    await expectFullList(page);
    await page.keyboard.press('s');
    await expectOnlySpinach(page);
    await expect(chip(page, 'S')).toBeVisible();

    // The column opens on the current letter, and Escape closes it, keeping the filter.
    await expect(tab(page)).toBeFocused();
    await settle(page);
    await page.keyboard.press('Enter');
    await expect(column(page)).toBeVisible();
    await expect(letterButton(page, 'S')).toBeFocused();
    await expect(letterButton(page, 'S')).toHaveAttribute('aria-pressed', 'true');
    await page.keyboard.press('Escape');
    await expect(column(page)).toBeHidden();
    await expect(tab(page)).toBeFocused();
    await expectOnlySpinach(page);
    await expect(chip(page, 'S')).toBeVisible();
  });

  test('the selectors, the chip and any Got it button can scroll clear of the tab, nothing scrolls sideways, and the column fits', async ({
    page,
    isMobile
  }, testInfo) => {
    test.skip(!isMobile, 'the phone layout');
    type Box = { x: number; y: number; width: number; height: number };
    const overlaps = (a: Box, b: Box) =>
      a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;
    const boxOf = async (locator: Locator) => {
      const box = await locator.boundingBox();
      if (!box) throw new Error('no box');
      return box;
    };
    const scrollTo = (y: number) => page.evaluate((top) => window.scrollTo(0, top), y);
    /** Scrolls the target up until it's just above the tab, and checks it's whole on
     * screen and clear of it there. */
    const scrollsClear = async (target: Locator, tabBox: Box, what: string) => {
      const before = await boxOf(target);
      const by = before.y + before.height - tabBox.y + 8;
      if (by > 0) await page.evaluate((b) => window.scrollBy(0, b), by);
      const box = await boxOf(target);
      expect(box.y, `${what} ${JSON.stringify(box)} off the top`).toBeGreaterThanOrEqual(0);
      expect(overlaps(box, tabBox), `${what} ${JSON.stringify(box)} under the tab`).toBe(false);
    };
    const sizes = [page.viewportSize(), { width: 360, height: 640 }];
    for (const size of sizes) {
      if (!size) throw new Error('no viewport');
      await page.setViewportSize(size);
      await expectFullList(page);
      await scrollTo(0);
      const tabBox = await boxOf(tab(page));

      // The tab may cover the Show and Order selectors on a short screen, but
      // they can scroll clear of it.
      for (const name of [en.trip.show, en.trip.order]) {
        await scrollTo(0);
        await scrollsClear(page.getByRole('group', { name }), tabBox, name);
      }
      await scrollTo(0);

      // Each Got it button, scrolled under the tab where the page lets it, can
      // scroll clear of it: at the bottom of the page it's above the tab.
      const gotIts = page.getByRole('button', { name: /^Got it: / });
      await expect(gotIts).toHaveCount(3);
      const boxes = [];
      for (const button of await gotIts.all()) {
        await button.scrollIntoViewIfNeeded();
        const before = await boxOf(button);
        await page.evaluate(
          (by) => window.scrollBy(0, by),
          before.y + before.height / 2 - (tabBox.y + tabBox.height / 2)
        );
        const under = overlaps(await boxOf(button), tabBox);
        await scrollTo(await page.evaluate(() => document.documentElement.scrollHeight));
        const box = await boxOf(button);
        boxes.push({ under, ...box });
        expect(overlaps(box, tabBox), `Got it ${JSON.stringify(box)} under the tab`).toBe(false);
      }
      await scrollTo(0);

      const overflow = await page.evaluate(() => ({
        scrollWidth: document.documentElement.scrollWidth,
        clientWidth: document.documentElement.clientWidth
      }));
      expect(overflow.scrollWidth).toBeLessThanOrEqual(overflow.clientWidth);

      await tab(page).click();
      await expect(column(page)).toBeVisible();
      await stillness(page);
      const columnBox = await column(page).boundingBox();
      testInfo.annotations.push({
        type: 'measured',
        description: JSON.stringify({ size, tabBox, boxes, columnBox, ...overflow })
      });
      if (!columnBox) throw new Error('the column has no box');
      expect(columnBox.x).toBeGreaterThanOrEqual(0);
      expect(columnBox.y).toBeGreaterThanOrEqual(0);
      expect(columnBox.x + columnBox.width).toBeLessThanOrEqual(size.width + 0.5);
      expect(columnBox.y + columnBox.height).toBeLessThanOrEqual(size.height + 0.5);

      // A letter picked: its chip, under the selectors, can scroll clear too.
      await letterButton(page, 'S').click();
      await expect(column(page)).toBeHidden();
      await expectOnlySpinach(page);
      await scrollTo(0);
      await scrollsClear(chip(page, 'S'), tabBox, 'chip');
      await scrollTo(0);
      await chip(page, 'S').click();
      await expectFullList(page);
      await settle(page);
    }
  });

  test('passes axe with the column open and with a filter set', async ({ page }) => {
    await tab(page).click();
    await expect(column(page)).toBeVisible();
    await stillness(page);
    await expectNoAxeViolations(page);

    await letterButton(page, 'S').click();
    await expect(column(page)).toBeHidden();
    await expectOnlySpinach(page);
    await expect(chip(page, 'S')).toBeVisible();
    await expectNoAxeViolations(page);
  });
});

test('the shopping screens pass axe', async ({ page, api }) => {
  seed(api, [earlyShop, bigShop], [purchase(1, beansId, 4)]);
  await signIn(page);
  await openTripPage(page, bigShop);
  await expect(listLine(page, en.shopSections.pantry, 'Beans')).toContainText(
    fill(en.purchase.gotAlready, { quantity: 4, unit: 'can' })
  );
  await expectNoAxeViolations(page);

  await gotItButton(page, 'Peas').click();
  const gotItSheet = sheet(page, fill(en.purchase.sheet.title, { ingredient: 'Peas' }));
  await expect(gotItSheet).toBeVisible();
  await expectNoAxeViolations(page);
  await gotItSheet.getByRole('button', { name: en.purchase.sheet.cancel }).click();
  await expect(gotItSheet).toBeHidden();

  await statusButton(page, en.shopping.finish).click();
  const summary = sheet(page, fill(en.finishSummary.title, { trip: 'Big shop' }));
  await expect(summary).toBeVisible();
  await expectNoAxeViolations(page);
  await summary.getByRole('button', { name: en.finishSummary.finish }).click();
  await expect(summary).toBeHidden();
  await expect(page.getByText(en.purchase.notBought)).toBeVisible();
  await expectNoAxeViolations(page);

  await openStock(page);
  await expect(page.getByRole('complementary', { name: en.stock.unfinished.label })).toBeVisible();
  await expectNoAxeViolations(page);

  await openOverview(page);
  await expect(region(page, en.overview.next48.heading).getByRole('listitem')).not.toHaveCount(0);
  await expectNoAxeViolations(page);
});
