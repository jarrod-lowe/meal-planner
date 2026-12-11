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
  await expect(page.getByRole('group', { name: en.meal.eating }).getByLabel('Ann')).toBeChecked();
  await expectNoAxeViolations(page);
});

// Two attendees and three dinners, for the highlight tests: one each eats
// alone, and one they share.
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
      attendeeIds: eaters.map((eater) => eater.id),
      cookIds: [],
      helpYourself: false
    }
  ]
});
const together = meal(1, 'Barbecue', '2026-12-26T18:30', [ann, bob]);
const bobOnly = meal(2, 'Takeaway', '2026-12-27T18:30', [bob]);
const annOnly = meal(3, 'Picnic', '2026-12-28T18:30', [ann]);
const seedHighlightPlan = (api: MockApi) =>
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

test('tapping a person in the Highlight person picker fades the chips they aren’t eating at, until Clear', async ({
  page,
  api
}, testInfo) => {
  test.skip(!testInfo.project.use.isMobile, 'taps on the phone list of days');
  seedHighlightPlan(api);
  await page.goto(`/holidays/${holidayId}/plan`);
  await expect(heading(page, en.plan.heading)).toBeVisible();

  const days = page.getByTestId('planner-days');
  const chip = (id: string) => days.locator(`a.chip[href*="${id}"]`);
  const chips = [chip(together.id), chip(bobOnly.id), chip(annOnly.id)];
  for (const each of chips) await expect(each).toHaveCSS('opacity', '1');

  const picker = page.getByRole('group', { name: en.plan.highlight.label });
  const person = (name: string) => picker.getByRole('button', { name, exact: true });
  await expect(person(ann.name)).toHaveAttribute('aria-pressed', 'false');
  await expect(person(bob.name)).toHaveAttribute('aria-pressed', 'false');
  const clear = page.getByRole('button', { name: en.plan.highlight.clear, exact: true });
  await expect(clear).toHaveCount(0);

  // Tap Ann: her button is pressed, and the takeaway, without her, fades.
  await person(ann.name).tap();
  await expect(person(ann.name)).toHaveAttribute('aria-pressed', 'true');
  await expect(person(bob.name)).toHaveAttribute('aria-pressed', 'false');
  await expect(page.getByText(fill(en.plan.highlight.status, { name: ann.name }))).toBeVisible();
  await expect(chip(bobOnly.id)).toHaveClass(/\bfaded\b/);
  await expect(chip(bobOnly.id)).toHaveCSS('opacity', '0.4');
  for (const each of [chip(together.id), chip(annOnly.id)]) {
    await expect(each).not.toHaveClass(/\bfaded\b/);
    await expect(each).toHaveCSS('opacity', '1');
  }

  // Tap Clear: nothing is faded, and no one is pressed.
  await clear.tap();
  for (const each of chips) {
    await expect(each).not.toHaveClass(/\bfaded\b/);
    await expect(each).toHaveCSS('opacity', '1');
  }
  await expect(person(ann.name)).toHaveAttribute('aria-pressed', 'false');
  await expect(person(bob.name)).toHaveAttribute('aria-pressed', 'false');
  await expect(clear).toHaveCount(0);
  await expect(page.getByText(fill(en.plan.highlight.status, { name: ann.name }))).toHaveCount(0);
});

test('tapping a cook in the Highlight cook picker fades the chips they aren’t cooking, until Clear', async ({
  page,
  api
}, testInfo) => {
  test.skip(!testInfo.project.use.isMobile, 'taps on the phone list of days');
  // Bob cooks the barbecue; he eats the takeaway but doesn't cook it.
  api.seed({
    holiday: {
      id: holidayId,
      name: 'Summer',
      timeZone: 'Pacific/Auckland',
      startDate: '2026-12-26',
      endDate: '2026-12-28'
    },
    attendees: [ann, bob],
    meals: [
      {
        ...together,
        mealtimes: together.mealtimes.map((mealtime) => ({ ...mealtime, cookIds: [bob.id] }))
      },
      bobOnly,
      annOnly
    ],
    members: [normal.sub]
  });
  await page.goto(`/holidays/${holidayId}/plan`);
  await expect(heading(page, en.plan.heading)).toBeVisible();

  const days = page.getByTestId('planner-days');
  const chip = (id: string) => days.locator(`a.chip[href*="${id}"]`);
  const chips = [chip(together.id), chip(bobOnly.id), chip(annOnly.id)];
  for (const each of chips) await expect(each).not.toHaveClass(/\bfaded\b/);

  const cooks = page.getByRole('group', { name: en.plan.highlight.cookLabel });
  const cook = cooks.getByRole('button', { name: bob.name, exact: true });
  await expect(cook).toHaveAttribute('aria-pressed', 'false');
  const status = page.getByText(fill(en.plan.highlight.cookStatus, { name: bob.name }));
  const clear = page.getByRole('button', { name: en.plan.highlight.clear, exact: true });
  await expect(clear).toHaveCount(0);

  // Tap Bob: the barbecue he cooks stays; the takeaway he only eats, and the picnic, fade.
  await cook.tap();
  await expect(cook).toHaveAttribute('aria-pressed', 'true');
  await expect(status).toBeVisible();
  await expect(chip(together.id)).not.toHaveClass(/\bfaded\b/);
  await expect(chip(together.id)).toHaveCSS('opacity', '1');
  for (const each of [chip(bobOnly.id), chip(annOnly.id)]) {
    await expect(each).toHaveClass(/\bfaded\b/);
    await expect(each).toHaveCSS('opacity', '0.4');
  }

  // Tap Clear: nothing is faded, and Bob isn't pressed.
  await clear.tap();
  for (const each of chips) {
    await expect(each).not.toHaveClass(/\bfaded\b/);
    await expect(each).toHaveCSS('opacity', '1');
  }
  await expect(cook).toHaveAttribute('aria-pressed', 'false');
  await expect(clear).toHaveCount(0);
  await expect(status).toHaveCount(0);
});

test('tapping No cook fades the chips with a cook or help yourself, until Clear', async ({
  page,
  api
}, testInfo) => {
  test.skip(!testInfo.project.use.isMobile, 'taps on the phone list of days');
  // Bob cooks the barbecue, the takeaway is help yourself, and nobody cooks the picnic.
  api.seed({
    holiday: {
      id: holidayId,
      name: 'Summer',
      timeZone: 'Pacific/Auckland',
      startDate: '2026-12-26',
      endDate: '2026-12-28'
    },
    attendees: [ann, bob],
    meals: [
      {
        ...together,
        mealtimes: together.mealtimes.map((mealtime) => ({ ...mealtime, cookIds: [bob.id] }))
      },
      {
        ...bobOnly,
        mealtimes: bobOnly.mealtimes.map((mealtime) => ({ ...mealtime, helpYourself: true }))
      },
      annOnly
    ],
    members: [normal.sub]
  });
  await page.goto(`/holidays/${holidayId}/plan`);
  await expect(heading(page, en.plan.heading)).toBeVisible();

  const days = page.getByTestId('planner-days');
  const chip = (id: string) => days.locator(`a.chip[href*="${id}"]`);
  const chips = [chip(together.id), chip(bobOnly.id), chip(annOnly.id)];
  for (const each of chips) await expect(each).not.toHaveClass(/\bfaded\b/);

  const cooks = page.getByRole('group', { name: en.plan.highlight.cookLabel });
  const noCook = cooks.getByRole('button', { name: en.plan.highlight.noCook, exact: true });
  await expect(noCook).toHaveAttribute('aria-pressed', 'false');
  const status = page.getByText(en.plan.highlight.noCookStatus);
  const clear = page.getByRole('button', { name: en.plan.highlight.clear, exact: true });
  await expect(clear).toHaveCount(0);
  await expectNoAxeViolations(page);

  // Tap No cook: the picnic nobody cooks stays; the cooked barbecue and the help yourself takeaway fade.
  await noCook.tap();
  await expect(noCook).toHaveAttribute('aria-pressed', 'true');
  await expect(status).toBeVisible();
  await expect(chip(annOnly.id)).not.toHaveClass(/\bfaded\b/);
  await expect(chip(annOnly.id)).toHaveCSS('opacity', '1');
  for (const each of [chip(together.id), chip(bobOnly.id)]) {
    await expect(each).toHaveClass(/\bfaded\b/);
    await expect(each).toHaveCSS('opacity', '0.4');
  }

  // Tap Clear: nothing is faded, and No cook isn't pressed.
  await clear.tap();
  for (const each of chips) {
    await expect(each).not.toHaveClass(/\bfaded\b/);
    await expect(each).toHaveCSS('opacity', '1');
  }
  await expect(noCook).toHaveAttribute('aria-pressed', 'false');
  await expect(clear).toHaveCount(0);
  await expect(status).toHaveCount(0);
  await expectNoAxeViolations(page);
});

test('hovering a person icon fades the chips they aren’t eating at, without moving anything', async ({
  page,
  api
}, testInfo) => {
  test.skip(!!testInfo.project.use.isMobile, 'a mouse hovers in the desktop table');
  seedHighlightPlan(api);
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

test('on a phone, a chip badges the icon of an eater its recipe doesn’t suit, named by the note', async ({
  page,
  api
}, testInfo) => {
  test.skip(!testInfo.project.use.isMobile, 'checks the phone list of days');
  const lasagneId = '0190a0b0-0000-7000-8000-0000000000b1';
  api.seedCatalogue({
    recipes: [
      {
        id: lasagneId,
        name: 'Lasagne',
        servings: 4,
        lines: [],
        notes: '',
        deleted: false,
        suitability: { vegetarian: 'unsuitable' }
      }
    ]
  });
  api.seed({
    holiday: {
      id: holidayId,
      name: 'Summer',
      timeZone: 'Pacific/Auckland',
      startDate: '2026-12-26',
      endDate: '2026-12-28'
    },
    attendees: [{ ...ann, dietaryNeeds: ['vegetarian'] }, bob],
    meals: [{ ...together, recipeId: lasagneId }],
    members: [normal.sub]
  });
  await page.goto(`/holidays/${holidayId}/plan`);
  await expect(heading(page, en.plan.heading)).toBeVisible();

  const chip = page.getByTestId('planner-days').locator(`a.chip[href*="${together.id}"]`);
  const note = 'Ann (vegetarian): Lasagne doesn’t suit';
  const annIcon = chip.getByRole('img', { name: note, exact: true });
  await expect(annIcon).toBeVisible();
  await expect(annIcon).toHaveAttribute('title', note);
  await expect(annIcon.locator('.diet-badge')).toBeVisible();
  await expect(annIcon.locator('.diet-badge')).toHaveAttribute('data-suitability', 'unsuitable');
  // Bob has no note: his icon keeps his name and has no badge.
  const bobIcon = chip.getByRole('img', { name: bob.name, exact: true });
  await expect(bobIcon).toBeVisible();
  await expect(bobIcon.locator('.diet-badge')).toHaveCount(0);
  // No diet text on the chip; the link's name still has the note.
  await expect(chip.getByText(/doesn’t suit/u)).toHaveCount(0);
  await expect(chip).toHaveAccessibleName(/Ann \(vegetarian\): Lasagne doesn’t suit\s*, Bob/u);
  await expectNoAxeViolations(page);
});
