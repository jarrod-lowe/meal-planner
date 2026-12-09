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
const fill = (text: string, params: Record<string, string>) =>
  text.replace(/\{(\w+)\}/g, (match, name: string) => params[name] ?? match);

test.beforeEach(async ({ page, api }) => {
  api.users = [{ sub: normal.sub, name: normal.name }];
  api.seed({
    holiday: {
      id: holidayId,
      name: 'Summer',
      timeZone: 'Pacific/Auckland',
      startDate: '2026-12-26',
      endDate: '2026-12-28'
    },
    attendees: [{ id: '0190a0b0-0000-7000-8000-0000000000a1', name: 'Ann' }],
    members: [normal.sub]
  });
  await page.goto('/');
  await submitSignIn(page, normal.email, normal.password);
  await expect(heading(page, greeting(normal.name))).toBeVisible();
});

test('the planner shows the days, and a + opens a prefilled meal editor', async ({ page }) => {
  await page.goto(`/holidays/${holidayId}/plan`);
  await expect(heading(page, en.plan.heading)).toBeVisible();
  await expect(page).toHaveTitle(fill(en.plan.title, { name: 'Summer' }));
  await expectNoAxeViolations(page);

  // The table on desktop, the list of days on phones: either way, one + is visible.
  const add = page.getByRole('link', {
    name: fill(en.plan.addLabel, { slot: en.slots.dinner, date: 'Sun 27 Dec' })
  });
  await expect(add).toHaveCount(1);
  await add.click();

  await expect(page).toHaveURL(/\/meals\/new\?date=2026-12-27&slot=dinner$/);
  await expect(page.getByLabel(en.meal.name)).toHaveValue('');
  await expect(page.getByLabel(en.meal.time)).toHaveValue('18:30');
  await expect(page.getByLabel('Ann')).toBeChecked();
  await expectNoAxeViolations(page);
});

test('hovering a person icon fades the chips they aren’t eating at, without moving anything', async ({
  page,
  api
}, testInfo) => {
  test.skip(!!testInfo.project.use.isMobile, 'a mouse hovers in the desktop table');
  const ann = { id: '0190a0b0-0000-7000-8000-0000000000a1', name: 'Ann' };
  const bob = { id: '0190a0b0-0000-7000-8000-0000000000a2', name: 'Bob' };
  const meal = (n: number, name: string, at: string, eaters: (typeof ann)[]) => ({
    id: `0190a0b0-0000-7000-8000-0000000000c${n}`,
    name,
    slot: 'dinner' as const,
    recipeId: null,
    mealtimes: [
      {
        id: `0190a0b0-0000-7000-8000-0000000000d${n}`,
        at,
        attendeeIds: eaters.map((eater) => eater.id)
      }
    ]
  });
  const together = meal(1, 'Barbecue', '2026-12-26T18:30', [ann, bob]);
  const bobOnly = meal(2, 'Takeaway', '2026-12-27T18:30', [bob]);
  const annOnly = meal(3, 'Picnic', '2026-12-28T18:30', [ann]);
  api.seed({
    holiday: {
      id: holidayId,
      name: 'Summer',
      timeZone: 'Pacific/Auckland',
      startDate: '2026-12-26',
      endDate: '2026-12-28'
    },
    attendees: [ann, bob],
    meals: [together, bobOnly, annOnly],
    members: [normal.sub]
  });
  await page.goto(`/holidays/${holidayId}/plan`);
  await expect(heading(page, en.plan.heading)).toBeVisible();

  const table = page.getByRole('table', { name: en.plan.caption });
  const chip = (id: string) => table.locator(`a.chip[href*="${id}"]`);
  const chips = [chip(together.id), chip(bobOnly.id), chip(annOnly.id)];
  for (const each of chips) await expect(each).toHaveCSS('opacity', '1');
  const boxes = await Promise.all(chips.map((each) => each.boundingBox()));

  // Hover Ann's icon in the barbecue: the takeaway, without her, fades.
  const annIcons = table.getByRole('img', { name: 'Ann', exact: true });
  await expect(annIcons).toHaveCount(2);
  await annIcons.first().hover();
  await expect(chip(bobOnly.id)).toHaveCSS('opacity', '0.4');
  await expect(chip(together.id)).toHaveCSS('opacity', '1');
  await expect(chip(annOnly.id)).toHaveCSS('opacity', '1');
  // Her icons are ringed in every chip; Bob's aren't.
  for (const icon of await annIcons.all()) {
    await expect(icon).toHaveClass(/\bhighlighted\b/);
    await expect(icon).not.toHaveCSS('outline-color', 'rgba(0, 0, 0, 0)');
  }
  for (const icon of await table.getByRole('img', { name: 'Bob', exact: true }).all()) {
    await expect(icon).not.toHaveClass(/\bhighlighted\b/);
  }
  // Nothing moved.
  expect(await Promise.all(chips.map((each) => each.boundingBox()))).toEqual(boxes);

  // Move the mouse off the icon, onto the heading: everything clears.
  await heading(page, en.plan.heading).hover();
  for (const each of chips) await expect(each).toHaveCSS('opacity', '1');
  for (const icon of await annIcons.all()) {
    await expect(icon).not.toHaveClass(/\bhighlighted\b/);
  }
  expect(await Promise.all(chips.map((each) => each.boundingBox()))).toEqual(boxes);
});
