import type { Page } from '@playwright/test';
import { expect, test } from './fixtures.js';
import {
  en,
  expectNoAxeViolations,
  fakeUsers,
  greeting,
  heading,
  submitSignIn
} from './helpers.js';

const { normal } = fakeUsers;
const holidayId = '0190a0b0-0000-7000-8000-000000000001';
const beansId = '0190a0b0-0000-7000-8000-0000000000f1';
const chilliId = '0190a0b0-0000-7000-8000-0000000000e1';
const people = ['Ann', 'Bob', 'Cat', 'Dan', 'Eve', 'Fay'].map((name, n) => ({
  id: `0190a0b0-0000-7000-8000-0000000000a${n}`,
  name
}));
// 6 eating a recipe for 4 that uses 2 cans: 3 cans.
const chilliNight = {
  id: '0190a0b0-0000-7000-8000-0000000000c1',
  name: 'Chilli night',
  slot: 'dinner' as const,
  recipeId: chilliId,
  mealtimes: [
    {
      id: '0190a0b0-0000-7000-8000-0000000000d1',
      at: '2026-12-27T18:30',
      attendeeIds: people.map((person) => person.id),
      cookIds: [],
      helpYourself: false
    }
  ]
};
const fill = (text: string, params: Record<string, string | number>) =>
  text.replace(/\{(\w+)\}/g, (match, name: string) => String(params[name] ?? match));

const nav = (page: Page) => page.getByRole('navigation', { name: en.holiday.nav.label });
const overviewLink = (page: Page) =>
  nav(page).getByRole('link', { name: new RegExp(`^${en.holiday.nav.overview}`) });
const stockLink = (page: Page) => nav(page).getByRole('link', { name: en.holiday.nav.stock });
const shortfalls = (page: Page) =>
  page.getByRole('region', { name: en.overview.shortfalls.heading });
const warnings = (page: Page) => page.getByRole('region', { name: en.overview.warnings.heading });
const shortLine = (missing: number, have: number) =>
  fill(en.overview.shortfalls.line, {
    missing,
    unit: 'can',
    ingredient: 'Beans',
    needed: 3,
    available: have
  });
const sheet = (page: Page, title: string) => page.getByRole('dialog', { name: title });

async function openOverview(page: Page) {
  await overviewLink(page).click();
  await expect(heading(page, 'Summer')).toBeVisible();
}

async function openStock(page: Page) {
  await stockLink(page).click();
  await expect(heading(page, en.stock.heading)).toBeVisible();
}

/** Adds or removes Beans through the Stock page's sheet, at its time unless given one. */
async function changeStock(page: Page, kind: 'add' | 'remove', quantity: number, time?: string) {
  const title = kind === 'add' ? en.stock.sheet.addTitle : en.stock.sheet.removeTitle;
  await page
    .getByRole('button', { name: kind === 'add' ? en.stock.addLabel : en.stock.removeLabel })
    .click();
  const dialog = sheet(page, title);
  await expect(dialog).toBeVisible();
  const ingredient = dialog.getByRole('combobox', { name: en.stock.sheet.ingredient });
  await ingredient.fill('Bea');
  await page.getByRole('option', { name: /^Beans · can/ }).click();
  await dialog.getByLabel(en.stock.sheet.quantity).fill(String(quantity));
  if (time) await dialog.getByLabel(en.stock.sheet.time).fill(time);
  await dialog.getByRole('button', { name: en.stock.sheet.save }).click();
  await expect(dialog).toBeHidden();
}

test.beforeEach(async ({ page, api }) => {
  // The first morning of the holiday: the dinner is still to come.
  await page.clock.setFixedTime(new Date('2026-12-26T09:00:00+13:00'));
  api.users = [{ sub: normal.sub, name: normal.name }];
  api.seed({
    holiday: {
      id: holidayId,
      name: 'Summer',
      timeZone: 'Pacific/Auckland',
      startDate: '2026-12-26',
      endDate: '2026-12-28'
    },
    attendees: people,
    meals: [chilliNight],
    members: [normal.sub]
  });
  api.seedCatalogue({
    ingredients: [
      { id: beansId, name: 'Beans', unit: 'can', shopSection: 'pantry', deleted: false }
    ],
    recipes: [
      {
        id: chilliId,
        name: 'Chilli',
        servings: 4,
        notes: '',
        deleted: false,
        lines: [{ ingredientId: beansId, quantity: 2 }]
      }
    ]
  });
  await page.goto('/');
  await submitSignIn(page, normal.email, normal.password);
  await expect(heading(page, greeting(normal.name))).toBeVisible();
});

test('adding stock clears a shortfall, and removing too much warns with a link to the change', async ({
  page,
  api
}) => {
  await page.goto(`/holidays/${holidayId}`);
  await expect(heading(page, 'Summer')).toBeVisible();
  await expect(shortfalls(page).getByText(shortLine(3, 0))).toBeVisible();
  await expect(overviewLink(page)).toHaveAccessibleName(
    fill(en.holiday.nav.alert, { section: en.holiday.nav.overview })
  );
  await expectNoAxeViolations(page);

  await openStock(page);
  await expect(stockLink(page)).toHaveAttribute('aria-current', 'page');
  await expectNoAxeViolations(page);
  await page.getByRole('button', { name: en.stock.addLabel }).click();
  await expect(sheet(page, en.stock.sheet.addTitle)).toBeVisible();
  await expectNoAxeViolations(page);
  await sheet(page, en.stock.sheet.addTitle)
    .getByRole('button', { name: en.stock.sheet.cancel })
    .click();
  // The remove sheet, with its ingredient picker open.
  await page.getByRole('button', { name: en.stock.removeLabel }).click();
  const removing = sheet(page, en.stock.sheet.removeTitle);
  await removing.getByRole('combobox', { name: en.stock.sheet.ingredient }).fill('Bea');
  await expect(page.getByRole('option', { name: /^Beans · can/ })).toBeVisible();
  await expectNoAxeViolations(page);
  await removing.getByRole('button', { name: en.stock.sheet.cancel }).click();
  await expect(removing).toBeHidden();

  await changeStock(page, 'add', 1);
  await openOverview(page);
  await expect(shortfalls(page).getByText(shortLine(2, 1))).toBeVisible();
  await expect(overviewLink(page)).toHaveAccessibleName(
    fill(en.holiday.nav.alert, { section: en.holiday.nav.overview })
  );

  await openStock(page);
  await changeStock(page, 'add', 2);
  await openOverview(page);
  await expect(shortfalls(page).getByText(en.overview.shortfalls.none)).toBeVisible();
  await expect(shortfalls(page).getByRole('article')).toHaveCount(0);
  // No badge: the link is just its name.
  await expect(overviewLink(page)).toHaveAccessibleName(en.holiday.nav.overview);
  await expect(overviewLink(page)).toHaveText(en.holiday.nav.overview);

  // Later the same morning, 5 out when only 3 are in.
  await openStock(page);
  await changeStock(page, 'remove', 5, '10:00');
  const removal = () =>
    api
      .facts(holidayId)
      ?.stockChanges.find((change) => change.kind === 'remove' && change.quantity === 5);
  await expect.poll(removal).toBeDefined();

  await openOverview(page);
  await expect(
    warnings(page).getByText(
      fill(en.overview.warnings.removedMoreThanStock, {
        excess: 2,
        unit: 'can',
        ingredient: 'Beans'
      })
    )
  ).toBeVisible();
  // The removal takes the 3 the dinner needed.
  await expect(shortfalls(page).getByText(shortLine(3, 0))).toBeVisible();
  await expect(overviewLink(page)).toHaveAccessibleName(
    fill(en.holiday.nav.alerts, { section: en.holiday.nav.overview, count: 2 })
  );
  await expectNoAxeViolations(page);

  const edit = warnings(page).getByRole('link', { name: /^Edit the stock change to Beans on / });
  await expect(edit).toHaveAttribute(
    'href',
    `/holidays/${holidayId}/stock?change=${removal()?.id ?? ''}`
  );
  await edit.click();
  const editing = sheet(page, en.stock.sheet.editRemoveTitle);
  await expect(editing).toBeVisible();
  await expect(editing.getByLabel(en.stock.sheet.quantity)).toHaveValue('5');
  await expect(editing.getByLabel(en.stock.sheet.time)).toHaveValue('10:00');
  await expect(stockLink(page)).toHaveAttribute('aria-current', 'page');
  // The sheet has taken the change; the URL drops it, so a reload doesn't reopen it.
  await expect(page).toHaveURL(new RegExp(`/holidays/${holidayId}/stock$`));
});

test('an ingredient with nothing in stock says it’s out, in light and dark', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 700 });
  await page.goto(`/holidays/${holidayId}/stock`);
  await expect(heading(page, en.stock.heading)).toBeVisible();
  const beans = page.getByRole('link', { name: /^Beans/ });
  await expect(beans).toContainText(en.stock.out);
  await expect(beans).toContainText(fill(en.stock.quantity, { quantity: 0, unit: 'can' }));
  // Out of stock and the shortfall share one line under the name and quantity.
  const outPill = beans.getByText(en.stock.out);
  const shortText = beans.getByText(
    fill(en.stock.shortBy, { missing: 3, unit: 'can', day: '' }).trim(),
    { exact: false }
  );
  const nameText = beans.getByText('Beans', { exact: true });
  // Both sit in one container, whatever the font: at 375px a wide font may
  // wrap that line, so the pixels are checked where it fits.
  const shortHandle = await shortText.elementHandle();
  expect(
    await outPill.evaluate((el, other) => el.parentElement === other?.parentElement, shortHandle)
  ).toBe(true);
  await page.setViewportSize({ width: 768, height: 700 });
  const [out, short, name] = await Promise.all(
    [outPill, shortText, nameText].map((part) => part.boundingBox())
  );
  if (!out || !short || !name) throw new Error('The Beans row isn’t laid out.');
  expect(Math.abs(out.y + out.height / 2 - (short.y + short.height / 2))).toBeLessThan(4);
  expect(short.x).toBeGreaterThan(out.x + out.width);
  expect(out.y).toBeGreaterThanOrEqual(name.y + name.height);
  await page.setViewportSize({ width: 375, height: 700 });
  await expectNoAxeViolations(page);
  await page.emulateMedia({ colorScheme: 'dark' });
  await expectNoAxeViolations(page);

  await changeStock(page, 'add', 1);
  await expect(beans).toContainText(fill(en.stock.quantity, { quantity: 1, unit: 'can' }));
  await expect(beans).not.toContainText(en.stock.out);
});

test('the history lists every change and meal, with Now among them', async ({ page }) => {
  await page.goto(`/holidays/${holidayId}/stock`);
  await expect(heading(page, en.stock.heading)).toBeVisible();
  await changeStock(page, 'add', 2);
  await changeStock(page, 'remove', 1, '10:00');

  await page
    .getByRole('region', { name: en.shopSections.pantry })
    .getByRole('link', { name: /^Beans/ })
    .click();
  await expect(
    heading(page, fill(en.stock.history.heading, { ingredient: 'Beans' }))
  ).toBeVisible();
  await expect(stockLink(page)).toHaveAttribute('aria-current', 'page');

  const history = page.getByRole('list', { name: en.stock.history.caption });
  const items = history.getByRole('listitem');
  // The add, then Now (the removal is still to come at 10:00), the removal, the dinner.
  await expect(items).toHaveCount(4);
  await expect(items.nth(1)).toHaveText(en.stock.history.now);
  await expect(items.nth(0)).toContainText(en.stock.history.added);
  await expect(items.nth(2)).toContainText(en.stock.history.removed);
  await expect(items.nth(3)).toContainText('Chilli night');
  await expectNoAxeViolations(page);

  await items.nth(2).getByRole('button').click();
  await expect(sheet(page, en.stock.sheet.editRemoveTitle)).toBeVisible();
  await expectNoAxeViolations(page);
});

test('a planner chip shows a dot while its mealtime is short, and loses it once stock covers it', async ({
  page
}) => {
  const planLink = nav(page).getByRole('link', { name: en.holiday.nav.plan });
  // The desktop table or the phone list, whichever is showing.
  const chip = page.getByRole('link', { name: /^Chilli night/ });
  const eating = fill(en.plan.servings, { count: 6 });
  // Each eater's icon is named, so the chip's link names them before the count.
  const eaters = people.map(({ name }) => name).join('\\s*, ');

  await page.goto(`/holidays/${holidayId}/plan`);
  await expect(heading(page, en.plan.heading)).toBeVisible();
  await expect(chip).toHaveAccessibleName(
    new RegExp(`^Chilli night\\s*, Chilli\\s*, ${eaters}\\s*, ${eating}\\s*, ${en.plan.shortOne}$`)
  );
  await expect(chip.locator('.dot')).toHaveText('!');
  await expect(chip.locator('.dot')).toBeVisible();
  await expectNoAxeViolations(page);

  await openStock(page);
  await changeStock(page, 'add', 3);
  await planLink.click();
  await expect(heading(page, en.plan.heading)).toBeVisible();
  await expect(chip).toHaveAccessibleName(
    new RegExp(`^Chilli night\\s*, Chilli\\s*, ${eaters}\\s*, ${eating}$`)
  );
  await expect(chip.locator('.dot')).toHaveCount(0);
  await expectNoAxeViolations(page);
});

test('the meal editor marks a short ingredient, and links it to its history', async ({ page }) => {
  await page.goto(`/holidays/${holidayId}/meals/${chilliNight.id}`);
  await expect(heading(page, 'Chilli night')).toBeVisible();

  const preview = page.getByRole('region', { name: en.meal.preview.heading });
  const beans = preview.getByRole('link', { name: /^Beans/ });
  // The hidden text is its own box, so the name has a space before its comma.
  await expect(beans).toHaveAccessibleName(
    new RegExp(`^Beans\\s*, ${fill(en.meal.preview.short, { missing: 3, unit: 'can' })}$`)
  );
  const dot = preview.getByRole('row', { name: /^Beans/ }).locator('.dot');
  await expect(dot).toHaveText('!');
  await expect(dot).toBeVisible();
  await expectNoAxeViolations(page);

  await beans.click();
  await expect(page).toHaveURL(new RegExp(`/holidays/${holidayId}/stock/${beansId}$`));
  await expect(
    heading(page, fill(en.stock.history.heading, { ingredient: 'Beans' }))
  ).toBeVisible();
});

test('a removal link opens Remove prefilled, and leaves the URL', async ({ page, api }) => {
  const note = en.stock.throwOutNote;
  await page.goto(
    `/holidays/${holidayId}/stock?remove=${beansId}&quantity=2&at=2026-12-27T00:00&note=${encodeURIComponent(note)}`
  );
  const removing = sheet(page, en.stock.sheet.removeTitle);
  await expect(removing).toBeVisible();
  await expect(removing.getByText('Beans')).toBeVisible();
  await expect(removing.getByLabel(en.stock.sheet.quantity)).toHaveValue('2');
  await expect(removing.getByLabel(en.stock.sheet.date)).toHaveValue('2026-12-27');
  await expect(removing.getByLabel(en.stock.sheet.time)).toHaveValue('00:00');
  await expect(removing.getByLabel(en.stock.sheet.note)).toHaveValue(note);
  // The sheet has taken the removal; the URL drops it, so a reload doesn't reopen it.
  await expect(page).toHaveURL(new RegExp(`/holidays/${holidayId}/stock$`));

  await removing.getByRole('button', { name: en.stock.sheet.save }).click();
  await expect(removing).toBeHidden();
  await expect
    .poll(() =>
      api
        .facts(holidayId)
        ?.stockChanges.find((change) => change.kind === 'remove' && change.quantity === 2)
    )
    .toMatchObject({ ingredientId: beansId, at: '2026-12-27T00:00', note });
});

test('a removal link for an unknown ingredient opens nothing, and leaves the URL', async ({
  page
}) => {
  await page.goto(
    `/holidays/${holidayId}/stock?remove=0190a0b0-0000-7000-8000-0000000000ee&quantity=2`
  );
  await expect(heading(page, en.stock.heading)).toBeVisible();
  await expect(page).toHaveURL(new RegExp(`/holidays/${holidayId}/stock$`));
  await expect(page.getByRole('dialog')).toHaveCount(0);
});
