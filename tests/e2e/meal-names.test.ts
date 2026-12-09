// Optional meal names (PHASE_9 item 9): a nameless meal goes by its recipe, or
// its slot, with the day where a view needs it; once named, by its name.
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
const fill = (text: string, params: Record<string, string | number>) =>
  text.replace(/\{(\w+)\}/g, (match, name: string) => String(params[name] ?? match));
const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
/** A chip's link name: its parts, joined by the hidden ", " between them. */
const chipName = (...parts: string[]) => new RegExp(`^${parts.map(escape).join('\\s*, ')}$`);

const eating = fill(en.plan.servings, { count: 6 });
// Each eater's icon is named, so the chip's link names them before the count.
const eaters = people.map(({ name }) => name);
const slotOnly = fill(en.mealLabel.slotOnly, { slot: en.slots.dinner, when: 'Sun 27 Dec' });
const withSlot = fill(en.mealLabel.withSlot, {
  label: 'Chilli',
  slot: en.slots.dinner,
  when: 'Sun 27 Dec'
});

const recipeField = (page: Page) => page.getByRole('combobox', { name: en.meal.findRecipe });
const warnings = (page: Page) => page.getByRole('region', { name: en.overview.warnings.heading });
const shortfalls = (page: Page) =>
  page.getByRole('region', { name: en.overview.shortfalls.heading });
const history = (page: Page) =>
  page.getByRole('list', { name: en.stock.history.caption }).getByRole('listitem');

async function openPlan(page: Page) {
  await page.goto(`/holidays/${holidayId}/plan`);
  await expect(heading(page, en.plan.heading)).toBeVisible();
}

async function openOverview(page: Page) {
  await page.goto(`/holidays/${holidayId}`);
  await expect(heading(page, 'Summer')).toBeVisible();
}

async function openBeansHistory(page: Page) {
  await page.goto(`/holidays/${holidayId}/stock/${beansId}`);
  await expect(
    heading(page, fill(en.stock.history.heading, { ingredient: 'Beans' }))
  ).toBeVisible();
}

test.beforeEach(async ({ page, api }) => {
  // The first morning of the holiday: Sunday's dinner is still to come.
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

test('a meal without a name goes by its slot, then its recipe, then the name it’s given', async ({
  page,
  api
}) => {
  // Added with no name and no recipe: it goes by its slot and day.
  await openPlan(page);
  await page
    .getByRole('link', {
      name: fill(en.plan.addLabel, { slot: en.slots.dinner, date: 'Sun 27 Dec' })
    })
    .click();
  await expect(heading(page, en.meal.newHeading)).toBeVisible();
  await expect(page.getByLabel(en.meal.name)).toHaveValue('');
  await expectNoAxeViolations(page);
  await page.getByRole('button', { name: en.meal.save }).click();
  await expect(heading(page, slotOnly)).toBeVisible();
  await expect.poll(() => api.facts(holidayId)?.meals[0]?.name).toBe('');
  const [meal] = api.facts(holidayId)?.meals ?? [];

  // The planner's chip has no name line: the recipe line leads.
  await openPlan(page);
  await expect(
    page.getByRole('link', { name: chipName(en.plan.noRecipe, ...eaters, eating) })
  ).toBeVisible();
  await expectNoAxeViolations(page);

  // Overview's warning names its slot and day, and links to the editor.
  await openOverview(page);
  await expect(
    warnings(page).getByText(fill(en.overview.warnings.mealWithoutRecipe, { meal: slotOnly }))
  ).toBeVisible();
  await warnings(page)
    .getByRole('link', { name: fill(en.overview.warnings.chooseRecipeLabel, { meal: slotOnly }) })
    .click();
  await expect(heading(page, slotOnly)).toBeVisible();
  await recipeField(page).fill('chil');
  await recipeField(page).press('ArrowDown');
  await recipeField(page).press('Enter');
  await page.getByRole('button', { name: en.meal.save }).click();
  await expect(heading(page, withSlot)).toBeVisible();
  await expect(page).toHaveTitle(fill(en.meal.title, { name: withSlot, holiday: 'Summer' }));
  await expectNoAxeViolations(page);

  // With a recipe, it goes by the recipe: on the planner alone...
  await openPlan(page);
  await expect(
    page.getByRole('link', { name: chipName('Chilli', ...eaters, eating, en.plan.shortOne) })
  ).toBeVisible();
  await expectNoAxeViolations(page);

  // ...with its slot and day on Overview's shortfall card...
  await openOverview(page);
  await expect(shortfalls(page).getByRole('heading', { level: 3 })).toHaveText([withSlot]);
  await expect(warnings(page).getByText(en.overview.warnings.none)).toBeVisible();

  // ...and by its recipe in the stock history, whose entry shows its time.
  await openBeansHistory(page);
  await expect(history(page)).toHaveCount(2);
  await expect(history(page).nth(1)).toContainText('Chilli');
  await expect(history(page).nth(1)).not.toContainText(en.slots.dinner);

  // Named, it goes by its name everywhere.
  await page.goto(`/holidays/${holidayId}/meals/${meal?.id ?? ''}`);
  await expect(heading(page, withSlot)).toBeVisible();
  await page.getByLabel(en.meal.name).fill('Chilli night');
  await page.getByRole('button', { name: en.meal.save }).click();
  await expect(heading(page, 'Chilli night')).toBeVisible();
  await expect.poll(() => api.facts(holidayId)?.meals[0]?.name).toBe('Chilli night');
  await expectNoAxeViolations(page);

  await openPlan(page);
  await expect(
    page.getByRole('link', {
      name: chipName('Chilli night', 'Chilli', ...eaters, eating, en.plan.shortOne)
    })
  ).toBeVisible();
  await openOverview(page);
  await expect(shortfalls(page).getByRole('heading', { level: 3 })).toHaveText(['Chilli night']);
  await openBeansHistory(page);
  await expect(history(page).nth(1)).toContainText('Chilli night');
});

test('a name of only spaces is saved as no name', async ({ page, api }) => {
  await page.goto(`/holidays/${holidayId}/meals/new?date=2026-12-27&slot=dinner`);
  await expect(heading(page, en.meal.newHeading)).toBeVisible();
  await page.getByLabel(en.meal.name).fill('   ');
  await page.getByRole('button', { name: en.meal.save }).click();
  await expect(heading(page, slotOnly)).toBeVisible();
  await expect.poll(() => api.facts(holidayId)?.meals[0]?.name).toBe('');
});
