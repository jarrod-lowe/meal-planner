import type { Page } from '@playwright/test';
import { expect, test } from './fixtures.js';
import type { MockApi } from './mock-api.js';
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
// A long, unbreakable name widens the preview's table past a narrow phone whatever
// the fonts, and puts a short column's hidden text past the screen's edge.
const sauceId = '0190a0b0-0000-7000-8000-0000000000f2';
const bologneseId = '0190a0b0-0000-7000-8000-0000000000e1';
const people = ['Ann', 'Bob', 'Cat'].map((name, n) => ({
  id: `0190a0b0-0000-7000-8000-0000000000a${n}`,
  name
}));
const [ann, bob, cat] = people as [(typeof people)[0], (typeof people)[0], (typeof people)[0]];
const everyone = people.map((person) => person.id);
const fill = (text: string, params: Record<string, string | number>) =>
  text.replace(/\{(\w+)\}/g, (match, name: string) => String(params[name] ?? match));

const recipeField = (page: Page) => page.getByRole('combobox', { name: en.meal.findRecipe });
const grid = (page: Page) => page.getByRole('table', { name: en.meal.grid.caption });
/** Saves the meal, waiting for its PUT and the editor to show the saved name. */
const save = async (page: Page, api: MockApi, name: string) => {
  const puts = () => api.requests.filter((r) => r.startsWith('PUT ') && r.includes('/meals/'));
  const before = puts().length;
  await page.getByRole('button', { name: en.meal.save }).click();
  await expect.poll(() => puts().length).toBe(before + 1);
  await expect(heading(page, name)).toBeVisible();
  await expect(page.getByRole('button', { name: en.meal.save })).toBeEnabled();
};
const lunch = (api: MockApi) => {
  const meals = api.facts(holidayId)?.meals.filter((meal) => meal.slot === 'lunch') ?? [];
  expect(meals).toHaveLength(1);
  return meals[0]!;
};

test.beforeEach(async ({ page, api }) => {
  // Before the holiday, so its meals are all still to come.
  await page.clock.setFixedTime(new Date('2026-12-20T09:00:00+13:00'));
  api.users = [{ sub: normal.sub, name: normal.name }];
  api.seed({
    holiday: {
      id: holidayId,
      name: 'Summer',
      timeZone: 'Pacific/Auckland',
      startDate: '2027-01-01',
      endDate: '2027-01-10'
    },
    attendees: people,
    members: [normal.sub]
  });
  api.seedCatalogue({
    ingredients: [
      { id: minceId, name: 'Mince', unit: 'g', shopSection: 'meat-fish', deleted: false },
      {
        id: sauceId,
        name: 'Worcestershiresauce',
        unit: 'ml',
        shopSection: 'pantry',
        deleted: false
      }
    ],
    recipes: [
      {
        id: bologneseId,
        name: 'Bolognese',
        servings: 4,
        notes: '',
        deleted: false,
        lines: [
          { ingredientId: minceId, quantity: 400 },
          { ingredientId: sauceId, quantity: 15 }
        ]
      }
    ]
  });
  await page.goto('/');
  await submitSignIn(page, normal.email, normal.password);
  await expect(heading(page, greeting(normal.name))).toBeVisible();
});

test('plans a lunch over several days, keeping who’s eating as the range changes', async ({
  page,
  api
}) => {
  await page.goto(`/holidays/${holidayId}/plan`);
  await page
    .getByRole('link', {
      name: fill(en.plan.addLabel, { slot: en.slots.lunch, date: 'Fri 1 Jan' })
    })
    .click();
  await expect(heading(page, en.meal.newHeading)).toBeVisible();

  await page.getByRole('radio', { name: en.meal.severalDays }).check();
  await page.getByLabel(en.meal.to, { exact: true }).fill('2027-01-05');
  await recipeField(page).fill('bolog');
  await recipeField(page).press('ArrowDown');
  await recipeField(page).press('Enter');
  await expect(page.getByLabel(en.meal.name)).toHaveValue('');
  await expect(grid(page).getByRole('row')).toHaveCount(6);
  await expect(page.getByRole('table', { name: en.meal.preview.days })).toBeVisible();
  // On phones the grid scrolls sideways inside itself, not the page: also on a
  // narrow phone, where it's far wider than the screen whatever the fonts.
  const viewport = page.viewportSize();
  for (const size of [viewport, { width: 320, height: 640 }]) {
    if (size) await page.setViewportSize(size);
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth
    );
    expect(overflow, `page overflow at ${String(size?.width)}px`).toBeLessThanOrEqual(0);
  }
  if (viewport) await page.setViewportSize(viewport);
  await expectNoAxeViolations(page);

  await save(page, api, 'Bolognese · Lunch, 1–5 Jan');
  const first = lunch(api);
  expect(first.mealtimes).toHaveLength(5);
  const firstIds = first.mealtimes.map((mealtime) => mealtime.id);

  // Bob is away on day 3, then the range grows to 7 days.
  await grid(page).getByRole('checkbox', { name: 'Bob, Sun 3 Jan' }).uncheck();
  await page.getByLabel(en.meal.to, { exact: true }).fill('2027-01-07');
  await expect(grid(page).getByRole('checkbox', { name: 'Bob, Sun 3 Jan' })).not.toBeChecked();
  await save(page, api, 'Bolognese · Lunch, 1–7 Jan');

  const extended = lunch(api);
  expect(extended.mealtimes.map((mealtime) => mealtime.at)).toEqual(
    [1, 2, 3, 4, 5, 6, 7].map((day) => `2027-01-0${day}T12:30`)
  );
  expect(extended.mealtimes.slice(0, 5).map((mealtime) => mealtime.id)).toEqual(firstIds);
  expect(extended.mealtimes[2]?.attendeeIds).toEqual([ann.id, cat.id]);
  for (const day of [0, 1, 3, 4, 5, 6]) {
    expect(extended.mealtimes[day]?.attendeeIds).toEqual(everyone);
  }
  expect(extended.mealtimes[5]?.attendeeIds).toEqual(extended.mealtimes[4]?.attendeeIds);
  expect(extended.mealtimes[6]?.attendeeIds).toEqual(extended.mealtimes[4]?.attendeeIds);

  // One bar of 7 on the planner.
  await page.getByRole('link', { name: en.meal.back }).click();
  await expect(heading(page, en.plan.heading)).toBeVisible();
  const chips = page.getByRole('link', { name: /^Bolognese\s*, day \d of 7/ });
  await expect(chips).toHaveCount(7);
  for (let day = 1; day <= 7; day++) {
    await expect(chips.nth(day - 1)).toHaveAccessibleName(
      new RegExp(`^Bolognese\\s*, day ${day} of 7\\s*,`)
    );
  }
  // Joined in the desktop table; the phone list's cards stand alone, each named.
  const desktop = await page.getByRole('table', { name: en.plan.caption }).isVisible();
  await expect(page.locator('[data-run="continued"]:visible')).toHaveCount(desktop ? 6 : 0);
  await expectNoAxeViolations(page);

  // Cat is away for all of them.
  await chips.first().click();
  await expect(heading(page, 'Bolognese · Lunch, 1–7 Jan')).toBeVisible();
  const catEveryDay = page.getByRole('button', {
    name: fill(en.meal.grid.everyDayLabel, { name: 'Cat' })
  });
  await expect(catEveryDay).toHaveAttribute('aria-pressed', 'true');
  await catEveryDay.click();
  await expect(catEveryDay).toHaveAttribute('aria-pressed', 'false');
  await save(page, api, 'Bolognese · Lunch, 1–7 Jan');
  const withoutCat = lunch(api);
  expect(withoutCat.mealtimes.map((mealtime) => mealtime.attendeeIds)).toEqual([
    [ann.id, bob.id],
    [ann.id, bob.id],
    [ann.id],
    [ann.id, bob.id],
    [ann.id, bob.id],
    [ann.id, bob.id],
    [ann.id, bob.id]
  ]);

  // Back to one day, through the confirm.
  await page.getByRole('radio', { name: en.meal.oneDay }).click();
  const confirm = page.getByRole('dialog', { name: en.meal.toOneDay.heading });
  await expect(confirm).toContainText(fill(en.meal.toOneDay.otherDays, { count: 6 }));
  await expectNoAxeViolations(page);
  await confirm.getByRole('button', { name: en.meal.toOneDay.confirm }).click();
  await expect(page.getByRole('radio', { name: en.meal.oneDay })).toBeChecked();
  await save(page, api, 'Bolognese · Lunch, Fri 1 Jan');
  const oneDay = lunch(api);
  expect(oneDay.mealtimes.map((mealtime) => mealtime.id)).toEqual([firstIds[0]]);
});
