// Who's cooking and Help yourself (COOKS.md): only labels, set in the meal
// editor and shown on the planner chip, the Overview's next 48 hours and the
// cooking view. Runs on desktop and on a phone.
import type { Page } from '@playwright/test';
import { expect, test } from './fixtures.js';
import type { MockApi } from './mock-api.js';
import {
  en,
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
const chilliId = '0190a0b0-0000-7000-8000-0000000000e1';
const ann = { id: '0190a0b0-0000-7000-8000-0000000000a0', name: 'Ann' };
// Away on Sunday.
const bob = {
  id: '0190a0b0-0000-7000-8000-0000000000a1',
  name: 'Bob',
  awayDates: [{ from: '2026-12-27', to: '2026-12-27' }]
};
const cat = { id: '0190a0b0-0000-7000-8000-0000000000a2', name: 'Cat' };
// Ann and Cat eat Saturday's chilli; no one cooks it yet.
const picnic = {
  id: '0190a0b0-0000-7000-8000-0000000000c1',
  name: 'Picnic',
  slot: 'lunch' as const,
  recipeId: chilliId,
  mealtimes: [
    {
      id: '0190a0b0-0000-7000-8000-0000000000d1',
      at: '2026-12-26T12:30',
      attendeeIds: [ann.id, cat.id],
      cookIds: [],
      helpYourself: false
    }
  ]
};
// Sunday's dinner, when Bob is away.
const roast = {
  id: '0190a0b0-0000-7000-8000-0000000000c2',
  name: 'Roast',
  slot: 'dinner' as const,
  recipeId: null,
  mealtimes: [
    {
      id: '0190a0b0-0000-7000-8000-0000000000d2',
      at: '2026-12-27T18:30',
      attendeeIds: [ann.id],
      cookIds: [],
      helpYourself: false
    }
  ]
};

const fill = (text: string, params: Record<string, string | number>) =>
  text.replace(/\{(\w+)\}/g, (match, name: string) => String(params[name] ?? match));
const cooking = (names: string) => fill(en.cooks.label, { names });
// A chip whose name has this cook line, between commas (a short or away note may follow).
const says = (text: string) => new RegExp(`,\\s*${text}\\s*(,|$)`);
const eating = (page: Page) => page.getByRole('group', { name: en.meal.eating });
const cooks = (page: Page) => page.getByRole('group', { name: en.meal.cooking });
const cookGrid = (page: Page) => page.getByRole('table', { name: en.meal.cookGrid.caption });
const eatGrid = (page: Page) => page.getByRole('table', { name: en.meal.grid.caption });
const leaveDialog = (page: Page) => page.getByRole('dialog', { name: en.unsaved.heading });
const stored = (api: MockApi, mealId: string) =>
  api.holidays.get(holidayId)?.meals.get(mealId)?.mealtimes;
const picnicChip = (page: Page) => page.getByRole('link', { name: /^Picnic/ });

/** Saves the meal, waiting for its PUT and the "Saved" status. */
const save = async (page: Page, api: MockApi) => {
  const puts = () => api.requests.filter((r) => r.startsWith('PUT ') && r.includes('/meals/'));
  const before = puts().length;
  await page.getByRole('button', { name: en.meal.save }).click();
  await expect.poll(() => puts().length).toBe(before + 1);
  await expect(page.getByText(en.meal.saved)).toBeVisible();
};

/** Opens Picnic from the planner, so Back stays in the app. */
const openPicnic = async (page: Page) => {
  await page.goto(`/holidays/${holidayId}/plan`);
  await expect(heading(page, en.plan.heading)).toBeVisible();
  await picnicChip(page).click();
  await expect(heading(page, 'Picnic')).toBeVisible();
};

/** Back to the planner from the editor. */
const backToPlanner = async (page: Page) => {
  await page.getByRole('link', { name: en.meal.back }).click();
  await expect(heading(page, en.plan.heading)).toBeVisible();
};

/** Nothing makes the page scroll sideways. */
const expectNoOverflow = async (page: Page) => {
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth
  );
  expect(overflow, 'page overflow').toBeLessThanOrEqual(0);
};

test.beforeEach(async ({ page, api }) => {
  // Saturday morning of the holiday: Picnic is in the next 48 hours.
  await page.clock.setFixedTime(new Date('2026-12-26T09:00:00+13:00'));
  api.users = [{ sub: normal.sub, name: normal.name }];
  api.seed({
    holiday: {
      id: holidayId,
      name: 'Summer',
      timeZone: 'Pacific/Auckland',
      startDate: '2026-12-26',
      endDate: '2026-12-31'
    },
    attendees: [ann, bob, cat],
    meals: [picnic, roast],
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

test('a cook who isn’t eating shows on the chip, the Overview and the cooking view', async ({
  page,
  api
}) => {
  await openPicnic(page);
  const serves = fill(en.meal.preview.serves, { servings: 2, recipeServings: 2, factor: 1 });
  await expect(page.getByText(serves)).toBeVisible();
  // Help yourself first, then the attendees, with no Everyone.
  await expect(cooks(page).getByRole('checkbox')).toHaveCount(4);
  await expect(cooks(page).getByRole('checkbox').first()).toHaveAccessibleName(
    en.meal.helpYourself
  );
  await expect(cooks(page).getByRole('button', { name: en.meal.everyone })).toHaveCount(0);

  await cooks(page).getByRole('checkbox', { name: 'Bob' }).check();
  // Only a label: Bob isn't added to the eaters, and the servings stay.
  await expect(eating(page).getByRole('checkbox', { name: 'Bob' })).not.toBeChecked();
  await expect(page.getByText(serves)).toBeVisible();
  await expectNoOverflow(page);
  await expectNoAxeViolations(page);
  await save(page, api);
  expect(stored(api, picnic.id)).toEqual([
    { ...picnic.mealtimes[0], attendeeIds: [ann.id, cat.id], cookIds: [bob.id] }
  ]);

  await backToPlanner(page);
  await expect(picnicChip(page)).toHaveAccessibleName(says(cooking('Bob')));
  await expect(picnicChip(page).getByText(cooking('Bob'))).toBeVisible();
  await expect(page.getByRole('link', { name: /^Roast/ })).not.toContainText('Cooking');
  await expectNoOverflow(page);
  await expectNoAxeViolations(page);

  await page.goto(`/holidays/${holidayId}`);
  await expect(heading(page, 'Summer')).toBeVisible();
  const next48 = page.getByRole('region', { name: en.overview.next48.heading });
  const picnicItem = next48.getByRole('listitem').filter({ hasText: 'Picnic' });
  await expect(picnicItem.getByText(cooking('Bob'))).toBeVisible();
  await expect(next48.getByRole('listitem').filter({ hasText: 'Roast' })).not.toContainText(
    'Cooking'
  );
  await expectNoAxeViolations(page);

  await page.goto(`/holidays/${holidayId}/meals/${picnic.id}/cook/${picnic.mealtimes[0]!.id}`);
  await expect(heading(page, 'Picnic')).toBeVisible();
  await expect(page.getByText(cooking('Bob'))).toBeVisible();
  // Not among the eaters.
  await expect(
    page.getByText(fill(en.cook.servings, { servings: 2, recipeServes: 2 }))
  ).toBeVisible();
  await expect(page.getByRole('img', { name: 'Bob', exact: true })).toHaveCount(0);
  await expectNoOverflow(page);
  await expectNoAxeViolations(page);
});

test('help yourself, alone and with a cook, then cleared with No one', async ({ page, api }) => {
  await openPicnic(page);
  await cooks(page).getByRole('checkbox', { name: en.meal.helpYourself }).check();
  await expect(cooks(page).getByRole('checkbox', { name: 'Ann' })).not.toBeChecked();
  await save(page, api);
  expect(stored(api, picnic.id)?.[0]).toMatchObject({
    attendeeIds: [ann.id, cat.id],
    cookIds: [],
    helpYourself: true
  });
  await backToPlanner(page);
  await expect(picnicChip(page)).toHaveAccessibleName(says(en.cooks.helpYourself));

  await picnicChip(page).click();
  await expect(heading(page, 'Picnic')).toBeVisible();
  await expect(cooks(page).getByRole('checkbox', { name: en.meal.helpYourself })).toBeChecked();
  await cooks(page).getByRole('checkbox', { name: 'Ann' }).check();
  // Each leaves the other alone.
  await expect(cooks(page).getByRole('checkbox', { name: en.meal.helpYourself })).toBeChecked();
  await save(page, api);
  expect(stored(api, picnic.id)?.[0]).toMatchObject({
    attendeeIds: [ann.id, cat.id],
    cookIds: [ann.id],
    helpYourself: true
  });
  const both = fill(en.cooks.withHelpYourself, { names: 'Ann' });
  await backToPlanner(page);
  await expect(picnicChip(page)).toHaveAccessibleName(says(both));
  await page.goto(`/holidays/${holidayId}/meals/${picnic.id}/cook/${picnic.mealtimes[0]!.id}`);
  await expect(page.getByText(both)).toBeVisible();
  await page.goto(`/holidays/${holidayId}`);
  await expect(
    page.getByRole('region', { name: en.overview.next48.heading }).getByText(both)
  ).toBeVisible();

  await openPicnic(page);
  await cooks(page).getByRole('button', { name: en.meal.noOneCooking }).click();
  await expect(cooks(page).getByRole('checkbox', { checked: true })).toHaveCount(0);
  await expect(eating(page).getByRole('checkbox', { checked: true })).toHaveCount(2);
  await save(page, api);
  expect(stored(api, picnic.id)?.[0]).toMatchObject({
    attendeeIds: [ann.id, cat.id],
    cookIds: [],
    helpYourself: false
  });
  await backToPlanner(page);
  await expect(picnicChip(page)).not.toContainText(en.cooks.helpYourself);
  await expect(picnicChip(page)).not.toContainText('Cooking');
});

test('flags a cook who’s away that day, with no Remove', async ({ page, api }) => {
  await page.goto(`/holidays/${holidayId}/plan`);
  await page.getByRole('link', { name: /^Roast/ }).click();
  await expect(heading(page, 'Roast')).toBeVisible();
  const flags = page.getByRole('list', { name: en.meal.away.label });
  await expect(flags).toHaveCount(0);

  await cooks(page).getByRole('checkbox', { name: 'Bob' }).check();
  await expect(flags.getByRole('listitem')).toHaveText([
    fill(en.meal.away.cookFlag, { name: 'Bob', day: 'Sun 27 Dec' })
  ]);
  await expect(flags.getByRole('button')).toHaveCount(0);
  await expectNoAxeViolations(page);

  // Help yourself is never flagged.
  await cooks(page).getByRole('checkbox', { name: en.meal.helpYourself }).check();
  await expect(flags.getByRole('listitem')).toHaveCount(1);
  await save(page, api);
  expect(stored(api, roast.id)?.[0]).toMatchObject({
    attendeeIds: [ann.id],
    cookIds: [bob.id],
    helpYourself: true
  });

  await cooks(page).getByRole('checkbox', { name: 'Bob' }).uncheck();
  await expect(flags).toHaveCount(0);
});

test('changing only the cooks asks before leaving', async ({ page, api }) => {
  await openPicnic(page);
  await cooks(page).getByRole('checkbox', { name: 'Cat' }).check();
  await expect(page.getByText(en.unsaved.status)).toBeVisible();

  await page.goBack({ waitUntil: 'commit' });
  await expect(leaveDialog(page)).toBeVisible();
  await leaveDialog(page).getByRole('button', { name: en.unsaved.stay }).click();
  await expect(leaveDialog(page)).toBeHidden();
  await expect(cooks(page).getByRole('checkbox', { name: 'Cat' })).toBeChecked();

  // Help yourself alone is an edit too.
  await cooks(page).getByRole('checkbox', { name: 'Cat' }).uncheck();
  await expect(page.getByText(en.unsaved.status)).toHaveCount(0);
  await cooks(page).getByRole('checkbox', { name: en.meal.helpYourself }).check();
  await expect(page.getByText(en.unsaved.status)).toBeVisible();
  await page.getByRole('link', { name: en.meal.back }).click();
  await expect(leaveDialog(page)).toBeVisible();
  await leaveDialog(page).getByRole('button', { name: en.unsaved.confirm }).click();
  await expect(heading(page, en.plan.heading)).toBeVisible();
  expect(stored(api, picnic.id)).toEqual(picnic.mealtimes);
  expect(api.requests.filter((r) => r.startsWith('PUT '))).toEqual([]);
});

test('sets a series’ cooks in the grid by keyboard; a new day copies help yourself only', async ({
  page,
  api
}) => {
  await page.goto(`/holidays/${holidayId}/meals/new?date=2026-12-28&slot=lunch`);
  await expect(heading(page, en.meal.newHeading)).toBeVisible();
  await page.getByLabel(en.meal.name).fill('Sandwiches');
  await page.getByRole('radio', { name: en.meal.severalDays }).check();
  await page.getByLabel(en.meal.to, { exact: true }).fill('2026-12-30');
  await expect(cookGrid(page).getByRole('row')).toHaveCount(4);
  // Help yourself is the first column after the day.
  await expect(cookGrid(page).getByRole('columnheader')).toHaveText([
    en.meal.grid.day,
    new RegExp(`^\\s*${en.meal.helpYourself}`),
    /Ann/,
    /Bob/,
    /Cat/
  ]);

  const cell = (label: string) => cookGrid(page).getByRole('checkbox', { name: label });
  const ann28 = cell(fill(en.meal.cookGrid.cell, { name: 'Ann', day: 'Mon 28 Dec' }));
  await tabTo(page, ann28);
  await page.keyboard.press('Space');
  await expect(ann28).toBeChecked();
  const help30 = cell(fill(en.meal.cookGrid.helpYourself, { day: 'Wed 30 Dec' }));
  await tabTo(page, help30);
  await page.keyboard.press('Space');
  await expect(help30).toBeChecked();
  const catEveryDay = cookGrid(page).getByRole('button', {
    name: fill(en.meal.cookGrid.everyDayLabel, { name: 'Cat' })
  });
  await tabTo(page, catEveryDay);
  await page.keyboard.press('Enter');
  await expect(catEveryDay).toHaveAttribute('aria-pressed', 'true');
  // The eaters' grid is untouched.
  await expect(eatGrid(page).getByRole('checkbox', { checked: true })).toHaveCount(9);
  await expectNoOverflow(page);
  await expectNoAxeViolations(page);

  await tabTo(page, page.getByRole('button', { name: en.meal.save }));
  await page.keyboard.press('Enter');
  // Created, the meal reopens under its own URL in a fresh editor, so the
  // brief "Saved." of the first one may be gone already: its name is the sign.
  await expect(heading(page, 'Sandwiches')).toBeVisible();
  const sandwiches = () =>
    api.facts(holidayId)?.meals.find((meal) => meal.name === 'Sandwiches')?.mealtimes;
  await expect.poll(sandwiches).toMatchObject([
    { at: '2026-12-28T12:30', cookIds: [ann.id, cat.id], helpYourself: false },
    { at: '2026-12-29T12:30', cookIds: [cat.id], helpYourself: false },
    { at: '2026-12-30T12:30', cookIds: [cat.id], helpYourself: true }
  ]);

  // A day added next to the help yourself one copies it, with no cooks.
  await page.getByLabel(en.meal.to, { exact: true }).fill('2026-12-31');
  await expect(cookGrid(page).getByRole('row')).toHaveCount(5);
  await expect(cell(fill(en.meal.cookGrid.helpYourself, { day: 'Thu 31 Dec' }))).toBeChecked();
  for (const name of ['Ann', 'Bob', 'Cat']) {
    await expect(cell(fill(en.meal.cookGrid.cell, { name, day: 'Thu 31 Dec' }))).not.toBeChecked();
  }
  await expect(catEveryDay).toHaveAttribute('aria-pressed', 'false');
  await save(page, api);
  const days = sandwiches() ?? [];
  expect(days).toHaveLength(4);
  expect(days[3]).toMatchObject({
    at: '2026-12-31T12:30',
    attendeeIds: days[2]?.attendeeIds,
    cookIds: [],
    helpYourself: true
  });

  await backToPlanner(page);
  const chips = page.getByRole('link', { name: /^Sandwiches/ });
  await expect(chips).toHaveCount(4);
  await expect(chips.nth(0)).toHaveAccessibleName(says(cooking('Ann, Cat')));
  await expect(chips.nth(1)).toHaveAccessibleName(says(cooking('Cat')));
  await expect(chips.nth(2)).toHaveAccessibleName(
    says(fill(en.cooks.withHelpYourself, { names: 'Cat' }))
  );
  await expect(chips.nth(3)).toHaveAccessibleName(says(en.cooks.helpYourself));
  await expectNoOverflow(page);
});
