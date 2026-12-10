// Unsaved edits (UNSAVED_EDITS.md): leaving an editor, sheet or inline form
// with edits asks "Leave without saving?"; Escape discards without asking; an
// untouched one is left without asking; nested forms ask once; reload asks
// through the browser's own prompt.
import type { Page } from '@playwright/test';
import { SHOP_SECTIONS } from '../../src/lib/model/sections.js';
import { expect, test } from './fixtures.js';
import { en, fakeUsers, greeting, heading, submitSignIn } from './helpers.js';

const { normal } = fakeUsers;
const holidayId = '0190a0b0-0000-7000-8000-000000000001';
const beansId = '0190a0b0-0000-7000-8000-0000000000f1';
const porridgeId = '0190a0b0-0000-7000-8000-0000000000e1';
const ann = { id: '0190a0b0-0000-7000-8000-0000000000a0', name: 'Ann' };
const topUp = {
  id: '0190a0b0-0000-7000-8000-0000000000b1',
  name: 'Top-up',
  at: '2026-12-26T16:30',
  sections: [...SHOP_SECTIONS],
  status: 'planned' as const
};

const fill = (text: string, params: Record<string, string | number>) =>
  text.replace(/\{(\w+)\}/g, (match, name: string) => String(params[name] ?? match));

const leaveDialog = (page: Page) => page.getByRole('dialog', { name: en.unsaved.heading });
const sheet = (page: Page, title: string) => page.getByRole('dialog', { name: title });
const nav = (page: Page) => page.getByRole('navigation', { name: en.holiday.nav.label });
const navLink = (page: Page, name: string) =>
  nav(page).getByRole('link', { name: new RegExp(`^${name}`) });

test.beforeEach(async ({ page, api }) => {
  await page.clock.setFixedTime(new Date('2026-12-01T09:00:00+13:00'));
  api.users = [{ sub: normal.sub, name: normal.name }];
  api.seed({
    holiday: {
      id: holidayId,
      name: 'Summer',
      timeZone: 'Pacific/Auckland',
      startDate: '2026-12-26',
      endDate: '2026-12-28'
    },
    attendees: [ann],
    trips: [topUp],
    members: [normal.sub]
  });
  api.seedCatalogue({
    ingredients: [
      { id: beansId, name: 'Beans', unit: 'can', shopSection: 'pantry', deleted: false }
    ],
    recipes: [
      {
        id: porridgeId,
        name: 'Porridge',
        servings: 2,
        notes: '',
        deleted: false,
        lines: [{ ingredientId: beansId, quantity: 1 }]
      }
    ]
  });
  await page.goto('/');
  await submitSignIn(page, normal.email, normal.password);
  await expect(heading(page, greeting(normal.name))).toBeVisible();
});

/** Opens Porridge from the recipes list, so Back stays in the app. */
async function openPorridge(page: Page) {
  await page.goto('/recipes');
  await expect(heading(page, en.recipes.heading)).toBeVisible();
  await page.getByRole('link', { name: 'Porridge' }).click();
  await expect(heading(page, 'Porridge')).toBeVisible();
}

/** Opens the trips page from the plan, so Back stays in the app. */
async function openTrips(page: Page) {
  await page.goto(`/holidays/${holidayId}/plan`);
  await navLink(page, en.holiday.nav.trips).click();
  await expect(heading(page, en.trips.heading)).toBeVisible();
}

async function editTopUp(page: Page) {
  await page.getByRole('button', { name: fill(en.trips.editLabel, { trip: 'Top-up' }) }).click();
  const dialog = sheet(page, en.trips.sheet.editTitle);
  await expect(dialog).toBeVisible();
  return dialog;
}

test('a recipe edit then Back asks, and Stay keeps it', async ({ page }) => {
  await openPorridge(page);
  const name = page.getByLabel(en.recipe.name);
  await name.fill('Oat porridge');
  await expect(page.getByText(en.unsaved.status)).toBeVisible();

  await page.goBack({ waitUntil: 'commit' });
  await expect(leaveDialog(page)).toBeVisible();
  await expect(leaveDialog(page).getByText(en.recipe.leaveMessage)).toBeVisible();
  await leaveDialog(page).getByRole('button', { name: en.unsaved.stay }).click();

  await expect(leaveDialog(page)).toBeHidden();
  await expect(page).toHaveURL(new RegExp(`/recipes/${porridgeId}$`));
  await expect(name).toHaveValue('Oat porridge');
  await expect(page.getByText(en.unsaved.status)).toBeVisible();
});

test('reloading with unsaved recipe edits asks through the browser', async ({ page }) => {
  await openPorridge(page);
  const name = page.getByLabel(en.recipe.name);
  // Typed, so the page has the user activation browsers need to prompt.
  await name.click();
  await name.press('End');
  await page.keyboard.type(' bowl');
  await expect(name).toHaveValue('Porridge bowl');

  const asked = page.waitForEvent('dialog');
  // Dismissed, the reload never finishes: stop waiting for it.
  const reload = page.reload({ timeout: 2000 }).catch(() => undefined);
  const dialog = await asked;
  expect(dialog.type()).toBe('beforeunload');
  await dialog.dismiss();
  await reload;

  await expect(name).toHaveValue('Porridge bowl');
  await expect(page.getByText(en.unsaved.status)).toBeVisible();
});

test('a trip sheet edit then Back asks, and Leave goes there', async ({ page }) => {
  await openTrips(page);
  const dialog = await editTopUp(page);
  await dialog.getByLabel(en.trips.sheet.name).fill('Big shop');

  await page.goBack({ waitUntil: 'commit' });
  await expect(leaveDialog(page)).toBeVisible();
  await expect(leaveDialog(page).getByText(en.trips.sheet.leaveMessage)).toBeVisible();
  await leaveDialog(page).getByRole('button', { name: en.unsaved.confirm }).click();

  await expect(page).toHaveURL(new RegExp(`/holidays/${holidayId}/plan$`));
  await expect(leaveDialog(page)).toHaveCount(0);
});

test('a trip sheet edit then Escape closes without asking, and a link then goes', async ({
  page,
  api
}) => {
  await openTrips(page);
  const dialog = await editTopUp(page);
  await dialog.getByLabel(en.trips.sheet.name).fill('Big shop');

  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  await expect(leaveDialog(page)).toHaveCount(0);

  await navLink(page, en.holiday.nav.stock).click();
  await expect(heading(page, en.stock.heading)).toBeVisible();
  await expect(leaveDialog(page)).toHaveCount(0);
  expect(api.facts(holidayId)?.trips[0]?.name).toBe('Top-up');
});

test('an untouched sheet’s page is left without asking', async ({ page }) => {
  await openTrips(page);
  await editTopUp(page);

  await page.goBack();
  await expect(page).toHaveURL(new RegExp(`/holidays/${holidayId}/plan$`));
  await expect(leaveDialog(page)).toHaveCount(0);
});

test('an attendee note edit then Back asks', async ({ page }) => {
  await page.goto(`/holidays/${holidayId}/plan`);
  await navLink(page, en.holiday.nav.people).click();
  await expect(heading(page, en.people.heading)).toBeVisible();
  await page
    .getByRole('button', { name: fill(en.people.attendees.editLabel, { name: 'Ann' }) })
    .click();
  const note = page.getByRole('textbox', { name: en.people.attendees.noteField, exact: true });
  await note.fill('Hates coriander');

  await page.goBack({ waitUntil: 'commit' });
  await expect(leaveDialog(page)).toBeVisible();
  await expect(
    leaveDialog(page).getByText(fill(en.people.attendees.leaveMessage, { name: 'Ann' }))
  ).toBeVisible();
  await leaveDialog(page).getByRole('button', { name: en.unsaved.stay }).click();
  await expect(leaveDialog(page)).toBeHidden();
  await expect(page).toHaveURL(new RegExp(`/holidays/${holidayId}/people$`));
  await expect(note).toHaveValue('Hates coriander');
});

test('a new ingredient’s form inside an edited stock sheet asks once', async ({ page }) => {
  await page.goto(`/holidays/${holidayId}/plan`);
  await navLink(page, en.holiday.nav.stock).click();
  await expect(heading(page, en.stock.heading)).toBeVisible();
  await page.getByRole('button', { name: en.stock.addLabel }).click();
  const dialog = sheet(page, en.stock.sheet.addTitle);
  await expect(dialog).toBeVisible();
  await dialog.getByLabel(en.stock.sheet.quantity).fill('2');
  await dialog.getByRole('combobox', { name: en.stock.sheet.ingredient }).fill('Lentils');
  await page.getByRole('option', { name: fill(en.picker.create, { query: 'Lentils' }) }).click();
  const form = dialog.getByRole('form', { name: en.picker.newIngredient });
  await form.getByLabel(en.ingredientForm.unit).fill('g');

  await page.goBack({ waitUntil: 'commit' });
  await expect(leaveDialog(page)).toBeVisible();
  await expect(leaveDialog(page)).toHaveCount(1);
  await leaveDialog(page).getByRole('button', { name: en.unsaved.confirm }).click();

  await expect(page).toHaveURL(new RegExp(`/holidays/${holidayId}/plan$`));
  await expect(leaveDialog(page)).toHaveCount(0);
});
