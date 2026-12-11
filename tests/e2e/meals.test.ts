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
const minceId = '0190a0b0-0000-7000-8000-0000000000f1';
const onionId = '0190a0b0-0000-7000-8000-0000000000f2';
const bologneseId = '0190a0b0-0000-7000-8000-0000000000e1';
const people = ['Ann', 'Bob', 'Cat', 'Dan', 'Eve', 'Fay'].map((name, n) => ({
  id: `0190a0b0-0000-7000-8000-0000000000a${n}`,
  name
}));
const [ann, bob] = people as [(typeof people)[0], (typeof people)[0]];
const picnic = {
  id: '0190a0b0-0000-7000-8000-0000000000c1',
  name: 'Picnic',
  slot: 'lunch' as const,
  recipeId: null,
  mealtimes: [
    {
      id: '0190a0b0-0000-7000-8000-0000000000d1',
      at: '2026-12-26T12:30',
      attendeeIds: [ann.id, bob.id],
      cookIds: [],
      helpYourself: false
    }
  ]
};
const fill = (text: string, params: Record<string, string | number>) =>
  text.replace(/\{(\w+)\}/g, (match, name: string) => String(params[name] ?? match));

// Warnings give a meal its slot and day.
const picnicLabel = 'Picnic · Lunch, Sat 26 Dec';

const recipeField = (page: Page) => page.getByRole('combobox', { name: en.meal.findRecipe });
const preview = (page: Page) => page.getByRole('region', { name: en.meal.preview.heading });

test.beforeEach(async ({ page, api }) => {
  // Before the holiday, so its meals are all still to come.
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
    attendees: people,
    meals: [picnic],
    members: [normal.sub]
  });
  api.seedCatalogue({
    ingredients: [
      { id: minceId, name: 'Mince', unit: 'g', shopSection: 'meat-fish', deleted: false },
      { id: onionId, name: 'Onion', unit: 'each', shopSection: 'produce', deleted: false }
    ],
    recipes: [
      {
        id: bologneseId,
        name: 'Bolognese',
        servings: 4,
        notes: '',
        deleted: false,
        lines: [
          { ingredientId: minceId, quantity: 500 },
          { ingredientId: onionId, quantity: 2 }
        ]
      }
    ]
  });
  await page.goto('/');
  await submitSignIn(page, normal.email, normal.password);
  await expect(heading(page, greeting(normal.name))).toBeVisible();
});

test('plans a dinner for 6 from a recipe for 4, then Dinner B beside it', async ({ page, api }) => {
  await page.goto(`/holidays/${holidayId}/plan`);
  const where = { slot: en.slots.dinner, date: 'Sun 27 Dec' };
  await page.getByRole('link', { name: fill(en.plan.addLabel, where) }).click();
  await expect(heading(page, en.meal.newHeading)).toBeVisible();

  await recipeField(page).fill('bolog');
  await recipeField(page).press('ArrowDown');
  await recipeField(page).press('Enter');

  await expect(
    preview(page).getByText(
      fill(en.meal.preview.serves, { servings: 6, recipeServings: 4, factor: 1.5 })
    )
  ).toBeVisible();
  // Nothing is in stock, so each line is short by all of it.
  const shortRow = (name: string, quantity: number, unit: string) =>
    new RegExp(
      `^${name}\\s*, ${fill(en.meal.preview.short, { missing: quantity, unit })} ${quantity} ${unit}$`
    );
  await expect(preview(page).getByRole('row', { name: shortRow('Mince', 750, 'g') })).toBeVisible();
  await expect(
    preview(page).getByRole('row', { name: shortRow('Onion', 3, 'each') })
  ).toBeVisible();
  await expectNoAxeViolations(page);

  await page.getByRole('button', { name: en.meal.save }).click();
  await expect(heading(page, 'Bolognese · Dinner, Sun 27 Dec')).toBeVisible();
  await page.getByRole('link', { name: en.meal.back }).click();

  await page.getByRole('link', { name: fill(en.plan.addAnotherLabel, where) }).click();
  await expect(page).toHaveURL(/\/meals\/new\?date=2026-12-27&slot=dinner$/);
  await page.getByLabel(en.meal.name).fill('Dinner B');
  await page.getByRole('button', { name: en.meal.save }).click();
  await expect(heading(page, 'Dinner B')).toBeVisible();
  await page.getByRole('link', { name: en.meal.back }).click();

  // No stock yet: Bolognese is short of its mince and onions. Each eater's icon
  // is named, so the chip's link names them before the count.
  const eaters = people.map(({ name }) => name).join('\\s*, ');
  const first = page.getByRole('link', {
    name: new RegExp(`^Bolognese\\s*, ${eaters}\\s*, 6 eating\\s*, short of 2 ingredients$`)
  });
  const secondName = new RegExp(`^Dinner B\\s*, No recipe yet\\s*, ${eaters}\\s*, 6 eating$`);
  const second = page.getByRole('link', { name: secondName });
  await expect(first).toBeVisible();
  await expect(second).toBeVisible();
  // Together in the one cell: the list of its chips holds both.
  const chips = page.getByRole('list').filter({ has: first }).last();
  await expect(chips.getByRole('listitem')).toHaveCount(2);
  await expect(chips.getByRole('link').nth(1)).toHaveAccessibleName(secondName);
  // Side by side: the two chips share a row, the second to the right.
  const [a, b] = [await first.boundingBox(), await second.boundingBox()];
  expect(a && b && Math.abs(a.y - b.y) < 2 && b.x > a.x).toBe(true);
  const dinners = () => api.facts(holidayId)?.meals.filter((meal) => meal.slot === 'dinner');
  await expect.poll(() => dinners()?.length).toBe(2);
  await expectNoAxeViolations(page);
});

test('the Overview lists a meal without a recipe, with a link to fix it', async ({ page }) => {
  await page.goto(`/holidays/${holidayId}`);
  await expect(heading(page, 'Summer')).toBeVisible();
  const warnings = page.getByRole('region', { name: en.overview.warnings.heading });
  await expect(
    warnings.getByText(fill(en.overview.warnings.mealWithoutRecipe, { meal: picnicLabel }))
  ).toBeVisible();
  await expectNoAxeViolations(page);

  await warnings
    .getByRole('link', {
      name: fill(en.overview.warnings.chooseRecipeLabel, { meal: picnicLabel })
    })
    .click();

  await expect(heading(page, 'Picnic')).toBeVisible();
  await expect(page.getByText(en.meal.noRecipe)).toBeVisible();
});

test('creates a recipe from the meal editor and comes back with it chosen', async ({
  page,
  api
}) => {
  await page.goto(`/holidays/${holidayId}/meals/new?date=2026-12-28&slot=dinner`);
  await page.getByLabel(en.meal.name).fill('Farewell');
  await page.getByRole('group', { name: en.meal.eating }).getByLabel('Bob').uncheck();

  await recipeField(page).fill('Lasagne');
  await expect(page.getByRole('listbox')).toBeVisible();
  await expectNoAxeViolations(page);
  await page
    .getByRole('option', { name: fill(en.recipePicker.create, { query: 'Lasagne' }) })
    .click();

  await expect(heading(page, en.recipe.newHeading)).toBeVisible();
  await expect(page.getByLabel(en.recipe.name)).toHaveValue('Lasagne');
  await expectNoAxeViolations(page);
  const line = page.getByRole('combobox', { name: fill(en.recipe.ingredientLabel, { n: 1 }) });
  await line.fill('mince');
  await line.press('ArrowDown');
  await line.press('Enter');
  await page.getByLabel(fill(en.recipe.quantityLabel, { n: 1 })).fill('400');
  await page.getByRole('button', { name: en.recipe.save }).click();

  // Back on the meal, with the draft as it was and the new recipe chosen.
  await expect(heading(page, en.meal.newHeading)).toBeVisible();
  await expect(page).toHaveURL(/\/meals\/new\?date=2026-12-28&slot=dinner$/);
  await expect(page.getByLabel(en.meal.name)).toHaveValue('Farewell');
  await expect(
    page.getByRole('group', { name: en.meal.eating }).getByLabel('Bob')
  ).not.toBeChecked();
  await expect(page.getByRole('group', { name: en.meal.eating }).getByLabel('Ann')).toBeChecked();
  const recipe = page.getByRole('region', { name: en.meal.recipe });
  await expect(recipe.getByText('Lasagne')).toBeVisible();
  await expect(
    preview(page).getByText(
      fill(en.meal.preview.serves, { servings: 5, recipeServings: 4, factor: 1.25 })
    )
  ).toBeVisible();
  await expectNoAxeViolations(page);

  await page.getByRole('button', { name: en.meal.save }).click();
  await expect(heading(page, 'Farewell')).toBeVisible();
  const lasagne = [...api.catalogue.recipes.values()].find((r) => r.name === 'Lasagne');
  const saved = () => api.facts(holidayId)?.meals.find((meal) => meal.name === 'Farewell');
  await expect.poll(() => saved()?.recipeId).toBe(lasagne?.id);
  expect(saved()?.mealtimes[0]?.attendeeIds).toHaveLength(5);
});

test('going back from the recipe editor keeps the meal’s draft', async ({ page }) => {
  await page.goto(`/holidays/${holidayId}/meals/new?date=2026-12-28&slot=dinner`);
  await page.getByLabel(en.meal.name).fill('Farewell');
  await recipeField(page).fill('Stew');
  await page.getByRole('option', { name: fill(en.recipePicker.create, { query: 'Stew' }) }).click();

  await page.getByRole('link', { name: en.recipe.backToMeal }).click();

  await expect(heading(page, en.meal.newHeading)).toBeVisible();
  await expect(page.getByLabel(en.meal.name)).toHaveValue('Farewell');
});

test('deletes an attendee who eats a meal, taking them off it first', async ({ page, api }) => {
  await page.goto(`/holidays/${holidayId}/people`);
  await expect(heading(page, en.people.heading)).toBeVisible();
  await expectNoAxeViolations(page);
  await page
    .getByRole('button', { name: fill(en.people.attendees.deleteLabel, { name: 'Ann' }) })
    .click();
  const dialog = page.getByRole('dialog', {
    name: fill(en.people.attendees.deleteHeading, { name: 'Ann' })
  });
  await expect(dialog.getByRole('listitem')).toHaveText(['Picnic']);
  await expectNoAxeViolations(page);
  await dialog.getByRole('button', { name: en.people.attendees.deleteConfirm }).click();

  const attendees = page.getByRole('list', { name: en.people.attendees.heading });
  await expect(attendees.getByText('Ann', { exact: true })).toHaveCount(0);
  // The list can update before the DELETE goes out, so wait for the requests.
  await expect
    .poll(() => api.requests.filter((r) => !r.startsWith('GET')))
    .toEqual([
      `PUT /holidays/${holidayId}/meals/${picnic.id}`,
      `DELETE /holidays/${holidayId}/attendees/${ann.id}`
    ]);
  const meal = api.facts(holidayId)?.meals.find((m) => m.id === picnic.id);
  expect(meal?.mealtimes[0]?.attendeeIds).toEqual([bob.id]);
});

test('asks before an ingredient’s stock link drops unsaved edits', async ({ page }) => {
  const stockHistory = heading(page, fill(en.stock.history.heading, { ingredient: 'Mince' }));
  const leaveDialog = page.getByRole('dialog', { name: en.unsaved.heading });
  const minceLink = preview(page).getByRole('link', { name: /^Mince/ });
  // In from the plan, so the browser's Back stays in the app.
  await page.goto(`/holidays/${holidayId}/plan`);
  await page.getByRole('link', { name: /^Picnic/ }).click();
  await expect(heading(page, 'Picnic')).toBeVisible();
  await recipeField(page).fill('bolog');
  await recipeField(page).press('ArrowDown');
  await recipeField(page).press('Enter');

  await minceLink.click();
  await expect(leaveDialog).toBeVisible();
  await expect(leaveDialog.getByText(en.meal.leaveMessage)).toBeVisible();
  await expectNoAxeViolations(page);
  await leaveDialog.getByRole('button', { name: en.unsaved.stay }).click();

  await expect(leaveDialog).toBeHidden();
  await expect(heading(page, 'Picnic')).toBeVisible();
  const recipe = page.getByRole('region', { name: en.meal.recipe });
  await expect(recipe.getByText('Bolognese')).toBeVisible();
  await expect(minceLink).toBeFocused();

  // The browser's own Back, as its button does it. (After a scripted history.back(),
  // Chromium closes the modal by itself.)
  await page.goBack({ waitUntil: 'commit' });
  await expect(leaveDialog).toBeVisible();
  await leaveDialog.getByRole('button', { name: en.unsaved.stay }).click();
  await expect(leaveDialog).toBeHidden();
  await expect(page).toHaveURL(new RegExp(`/meals/${picnic.id}$`));
  await expect(recipe.getByText('Bolognese')).toBeVisible();

  await minceLink.click();
  await leaveDialog.getByRole('button', { name: en.unsaved.confirm }).click();
  await expect(stockHistory).toBeVisible();
  await expect(page).toHaveURL(new RegExp(`/holidays/${holidayId}/stock/${minceId}$`));

  // Saved, the meal's link goes straight there.
  await page.goBack();
  await expect(heading(page, 'Picnic')).toBeVisible();
  await recipeField(page).fill('bolog');
  await recipeField(page).press('ArrowDown');
  await recipeField(page).press('Enter');
  await page.getByRole('button', { name: en.meal.save }).click();
  await expect(page.getByText(en.meal.saved)).toBeVisible();
  await minceLink.click();
  await expect(stockHistory).toBeVisible();
  await expect(leaveDialog).toHaveCount(0);
});

test('an unedited meal’s stock link goes straight to the history', async ({ page, api }) => {
  const meal = api.facts(holidayId)?.meals.find((m) => m.id === picnic.id);
  if (meal) meal.recipeId = bologneseId;
  await page.goto(`/holidays/${holidayId}/meals/${picnic.id}`);
  await expect(heading(page, 'Picnic')).toBeVisible();

  await preview(page)
    .getByRole('link', { name: /^Mince/ })
    .click();

  await expect(
    heading(page, fill(en.stock.history.heading, { ingredient: 'Mince' }))
  ).toBeVisible();
  await expect(page.getByRole('dialog', { name: en.unsaved.heading })).toHaveCount(0);
});
