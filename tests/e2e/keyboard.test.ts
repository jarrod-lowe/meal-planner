// The keyboard-only pass (PHASE_9 item 13): each view's main task, with no
// mouse. Every step is a Tab, an arrow key, Enter, Space, Escape or typing, and
// each control shows its focus ring when Tab reaches it.
import type { Page } from '@playwright/test';
import { SHOP_SECTIONS } from '../../src/lib/model/sections.js';
import { expect, test } from './fixtures.js';
import type { MockApi } from './mock-api.js';
import {
  en,
  expectFocusRing,
  expectNoAxeViolations,
  fakeUsers,
  greeting,
  heading,
  submitSignIn,
  tabTo
} from './helpers.js';

const { normal } = fakeUsers;
const holidayId = '0190a0b0-0000-7000-8000-000000000001';
const beansId = '0190a0b0-0000-7000-8000-0000000000f1';
const peasId = '0190a0b0-0000-7000-8000-0000000000f2';
const chilliId = '0190a0b0-0000-7000-8000-0000000000e1';
const ann = { id: '0190a0b0-0000-7000-8000-0000000000a0', name: 'Ann' };
const bob = { id: '0190a0b0-0000-7000-8000-0000000000a1', name: 'Bob' };
const chilliNight = {
  id: '0190a0b0-0000-7000-8000-0000000000c1',
  name: 'Chilli night',
  slot: 'dinner' as const,
  recipeId: chilliId,
  mealtimes: [
    {
      id: '0190a0b0-0000-7000-8000-0000000000d1',
      at: '2026-12-26T18:30',
      attendeeIds: [ann.id, bob.id],
      cookIds: [],
      helpYourself: false
    }
  ]
};
const bigShop = {
  id: '0190a0b0-0000-7000-8000-0000000000b1',
  name: 'Big shop',
  at: '2026-12-26T10:00',
  sections: [...SHOP_SECTIONS],
  status: 'planned' as const
};

const fill = (text: string, params: Record<string, string | number>) =>
  text.replace(/\{(\w+)\}/g, (match, name: string) => String(params[name] ?? match));
const sheet = (page: Page, title: string) => page.getByRole('dialog', { name: title });
const holidayNav = (page: Page) => page.getByRole('navigation', { name: en.holiday.nav.label });

function seed(api: MockApi) {
  api.users = [{ sub: normal.sub, name: normal.name }];
  api.seed({
    holiday: {
      id: holidayId,
      name: 'Summer',
      timeZone: 'Pacific/Auckland',
      startDate: '2026-12-26',
      endDate: '2026-12-28'
    },
    attendees: [ann, bob],
    meals: [chilliNight],
    trips: [bigShop],
    members: [normal.sub]
  });
  api.seedCatalogue({
    ingredients: [
      { id: beansId, name: 'Beans', unit: 'can', shopSection: 'pantry', deleted: false },
      { id: peasId, name: 'Peas', unit: 'bag', shopSection: 'frozen', deleted: false }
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
}

test.beforeEach(async ({ page, api }) => {
  // The first morning of the holiday: the trip and the dinner are still to come.
  await page.clock.setFixedTime(new Date('2026-12-26T09:00:00+13:00'));
  seed(api);
  await page.goto('/');
  await submitSignIn(page, normal.email, normal.password);
  await expect(heading(page, greeting(normal.name))).toBeVisible();
});

test('opens a holiday from the list and moves between its sections', async ({ page }) => {
  await tabTo(page, page.getByRole('link', { name: /^Summer/ }));
  await page.keyboard.press('Enter');
  await expect(heading(page, 'Summer')).toBeVisible();

  for (const [section, name] of [
    [en.holiday.nav.plan, en.plan.heading],
    [en.holiday.nav.trips, en.trips.heading],
    [en.holiday.nav.stock, en.stock.heading],
    [en.holiday.nav.people, en.people.heading]
  ] as const) {
    await tabTo(page, holidayNav(page).getByRole('link', { name: section }));
    await page.keyboard.press('Enter');
    await expect(heading(page, name)).toBeVisible();
  }
});

test('adds a meal from the planner, then deletes it', async ({ page, api }, testInfo) => {
  await page.goto(`/holidays/${holidayId}/plan`);
  await expect(heading(page, en.plan.heading)).toBeVisible();
  const add = (slot: string, date: string) =>
    page.getByRole('link', { name: fill(en.plan.addLabel, { slot, date }) });

  if (!testInfo.project.use.isMobile) {
    // Tab into the table, then the arrow keys move from cell to cell.
    await tabTo(page, add(en.slots.breakfast, 'Sat 26 Dec'));
    await page.keyboard.press('ArrowRight');
    await expectFocusRing(add(en.slots.lunch, 'Sat 26 Dec'));
    await page.keyboard.press('ArrowDown');
    await expectFocusRing(add(en.slots.lunch, 'Sun 27 Dec'));
  } else {
    // The phone's list of days is in the tab order.
    await tabTo(page, add(en.slots.lunch, 'Sun 27 Dec'));
  }
  await page.keyboard.press('Enter');
  await expect(heading(page, en.meal.newHeading)).toBeVisible();
  await expect(page).toHaveURL(/\/meals\/new\?date=2026-12-27&slot=lunch$/);

  const recipe = page.getByRole('combobox', { name: en.meal.findRecipe });
  await tabTo(page, recipe);
  await page.keyboard.type('chil');
  await expect(page.getByRole('listbox')).toBeVisible();
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Enter');
  await expect(
    page.getByRole('region', { name: en.meal.recipe }).getByText('Chilli')
  ).toBeVisible();

  // A meal's attendees tick with Space.
  const bobBox = page
    .getByRole('group', { name: en.meal.eating })
    .getByRole('checkbox', { name: 'Bob' });
  await tabTo(page, bobBox);
  await page.keyboard.press('Space');
  await expect(bobBox).not.toBeChecked();

  await tabTo(page, page.getByRole('button', { name: en.meal.save }));
  await page.keyboard.press('Enter');
  await expect(heading(page, 'Chilli · Lunch, Sun 27 Dec')).toBeVisible();
  const lunch = () => api.facts(holidayId)?.meals.find((meal) => meal.slot === 'lunch');
  await expect.poll(lunch).toMatchObject({
    recipeId: chilliId,
    mealtimes: [{ at: '2026-12-27T12:30', attendeeIds: [ann.id], cookIds: [], helpYourself: false }]
  });

  await tabTo(page, page.getByRole('button', { name: en.meal.delete }));
  await page.keyboard.press('Enter');
  const confirm = page.getByRole('dialog', {
    name: fill(en.meal.deleteHeading, { name: 'Chilli' })
  });
  await expect(confirm).toBeVisible();
  await expect(confirm.getByRole('button', { name: en.confirm.cancel })).toBeFocused();
  await expectNoAxeViolations(page);
  await page.keyboard.press('Tab');
  await expectFocusRing(confirm.getByRole('button', { name: en.meal.deleteConfirm }));
  await page.keyboard.press('Enter');
  await expect(heading(page, en.plan.heading)).toBeVisible();
  await expect.poll(lunch).toBeUndefined();
});

test('adds a recipe line with Enter', async ({ page, api }) => {
  await page.goto(`/recipes/${chilliId}`);
  await expect(heading(page, 'Chilli')).toBeVisible();
  const quantity = (n: number) => page.getByLabel(fill(en.recipe.quantityLabel, { n }));
  const picker = (n: number) =>
    page.getByRole('combobox', { name: fill(en.recipe.ingredientLabel, { n }) });

  // Enter on the last quantity adds a line and moves to its picker.
  await tabTo(page, quantity(1));
  await page.keyboard.press('Enter');
  await expectFocusRing(picker(2));
  await page.keyboard.type('pea');
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Enter');
  await expect(quantity(2)).toBeFocused();
  await page.keyboard.type('1');

  await tabTo(page, page.getByRole('button', { name: en.recipe.save }));
  await page.keyboard.press('Enter');
  await expect
    .poll(() => api.catalogue.recipes.get(chilliId)?.lines)
    .toEqual([
      { ingredientId: beansId, quantity: 2 },
      { ingredientId: peasId, quantity: 1 }
    ]);
});

test('adds, edits and deletes a trip', async ({ page, api }) => {
  await page.goto(`/holidays/${holidayId}/trips`);
  await expect(heading(page, en.trips.heading)).toBeVisible();

  await tabTo(page, page.getByRole('button', { name: en.trips.add }));
  await page.keyboard.press('Enter');
  const adding = sheet(page, en.trips.sheet.addTitle);
  await expect(adding).toBeVisible();
  // The sheet opens on its first field.
  await expect(adding.getByLabel(en.trips.sheet.name)).toBeFocused();
  await page.keyboard.press('ControlOrMeta+a');
  await page.keyboard.type('Top-up');
  await tabTo(page, adding.getByRole('button', { name: en.trips.sheet.save }));
  await page.keyboard.press('Enter');
  await expect(adding).toBeHidden();
  const topUp = () => api.facts(holidayId)?.trips.find((trip) => trip.name === 'Top-up');
  await expect.poll(topUp).toBeDefined();

  await tabTo(
    page,
    page.getByRole('button', { name: fill(en.trips.editLabel, { trip: 'Top-up' }) })
  );
  await page.keyboard.press('Enter');
  const editing = sheet(page, en.trips.sheet.editTitle);
  await expect(editing).toBeVisible();
  await expectNoAxeViolations(page);
  // Escape closes it, and focus goes back to its button.
  await page.keyboard.press('Escape');
  await expect(editing).toBeHidden();
  await expect(
    page.getByRole('button', { name: fill(en.trips.editLabel, { trip: 'Top-up' }) })
  ).toBeFocused();

  await page.keyboard.press('Enter');
  await expect(editing).toBeVisible();
  await tabTo(page, editing.getByRole('button', { name: en.trips.sheet.delete }));
  await page.keyboard.press('Enter');
  const confirm = page.getByRole('dialog', {
    name: fill(en.trips.sheet.deleteHeading, { trip: 'Top-up' })
  });
  await expect(confirm).toBeVisible();
  await expectNoAxeViolations(page);
  await page.keyboard.press('Tab');
  await expectFocusRing(confirm.getByRole('button', { name: en.trips.sheet.deleteConfirm }));
  await page.keyboard.press('Enter');
  await expect.poll(topUp).toBeUndefined();
});

test('records a purchase with Got it', async ({ page, api }) => {
  await page.goto(`/holidays/${holidayId}/trips/${bigShop.id}`);
  await expect(heading(page, 'Big shop')).toBeVisible();
  const gotIt = page.getByRole('button', {
    name: fill(en.shopping.gotItLabel, { ingredient: 'Beans' }),
    exact: true
  });

  await tabTo(page, gotIt);
  await page.keyboard.press('Enter');
  const dialog = sheet(page, fill(en.purchase.sheet.title, { ingredient: 'Beans' }));
  await expect(dialog).toBeVisible();
  const quantity = dialog.getByLabel(en.purchase.sheet.quantity);
  await tabTo(page, quantity);
  await page.keyboard.press('ControlOrMeta+a');
  await page.keyboard.type('2');
  await page.keyboard.press('Enter');
  await expect(dialog).toBeHidden();

  await expect
    .poll(() => api.facts(holidayId)?.stockChanges)
    .toMatchObject([{ kind: 'purchase', tripId: bigShop.id, ingredientId: beansId, quantity: 2 }]);
  await expect(
    page.getByRole('region', { name: en.shopSections.pantry }).getByRole('listitem')
  ).toContainText(fill(en.purchase.got, { quantity: 2, unit: 'can' }));
});

test('adds stock, then deletes the change from its history', async ({ page, api }) => {
  await page.goto(`/holidays/${holidayId}/stock`);
  await expect(heading(page, en.stock.heading)).toBeVisible();

  await tabTo(page, page.getByRole('button', { name: en.stock.addLabel }));
  await page.keyboard.press('Enter');
  const dialog = sheet(page, en.stock.sheet.addTitle);
  await expect(dialog).toBeVisible();
  // The sheet opens on its picker, and choosing moves on to the quantity.
  await expect(dialog.getByRole('combobox', { name: en.stock.sheet.ingredient })).toBeFocused();
  await page.keyboard.type('bea');
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Enter');
  await expect(dialog.getByLabel(en.stock.sheet.quantity)).toBeFocused();
  await page.keyboard.type('3');
  await page.keyboard.press('Enter');
  await expect(dialog).toBeHidden();
  // Focus goes back to the button that opened it.
  await expect(page.getByRole('button', { name: en.stock.addLabel })).toBeFocused();
  const added = () => api.facts(holidayId)?.stockChanges.find((change) => change.kind === 'add');
  await expect.poll(added).toMatchObject({ ingredientId: beansId, quantity: 3 });

  await tabTo(
    page,
    page.getByRole('region', { name: en.shopSections.pantry }).getByRole('link', { name: /^Beans/ })
  );
  await page.keyboard.press('Enter');
  await expect(
    heading(page, fill(en.stock.history.heading, { ingredient: 'Beans' }))
  ).toBeVisible();
  const history = page.getByRole('list', { name: en.stock.history.caption });
  await tabTo(page, history.getByRole('button').first());
  await page.keyboard.press('Enter');
  const editing = sheet(page, en.stock.sheet.editAddTitle);
  await expect(editing).toBeVisible();
  await tabTo(page, editing.getByRole('button', { name: en.stock.sheet.delete }));
  await page.keyboard.press('Enter');
  const confirm = page.getByRole('dialog', { name: en.stock.sheet.deleteHeading });
  await expect(confirm).toBeVisible();
  await expectNoAxeViolations(page);
  await page.keyboard.press('Tab');
  await expectFocusRing(confirm.getByRole('button', { name: en.stock.sheet.deleteConfirm }));
  await page.keyboard.press('Enter');
  await expect.poll(added).toBeUndefined();
});

test('adds an attendee, then deletes them', async ({ page, api }) => {
  await page.goto(`/holidays/${holidayId}/people`);
  await expect(heading(page, en.people.heading)).toBeVisible();
  const names = () =>
    [...(api.holidays.get(holidayId)?.attendees.values() ?? [])].map((a) => a.name);

  await tabTo(page, page.getByLabel(en.people.attendees.newName));
  await page.keyboard.type('Cat');
  await page.keyboard.press('Enter');
  await expect.poll(names).toEqual(['Ann', 'Bob', 'Cat']);

  // Cat's row is above the add field: Shift+Tab back to it. Only Chromium
  // wraps a forward Tab from the page's end back to its start.
  await tabTo(
    page,
    page.getByRole('button', { name: fill(en.people.attendees.deleteLabel, { name: 'Cat' }) }),
    { back: true }
  );
  await page.keyboard.press('Enter');
  const dialog = page.getByRole('dialog', {
    name: fill(en.people.attendees.deleteHeading, { name: 'Cat' })
  });
  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole('button', { name: en.confirm.cancel })).toBeFocused();
  await page.keyboard.press('Tab');
  await expectFocusRing(dialog.getByRole('button', { name: en.people.attendees.deleteConfirm }));
  await page.keyboard.press('Enter');
  await expect.poll(names).toEqual(['Ann', 'Bob']);
});
