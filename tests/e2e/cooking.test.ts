// The cooking view (DESIGN §7.4, Cooking): from a stored meal's Cook link to
// one mealtime's recipe, scaled by the plan, with its shortfalls, diet notes
// and the recipe's notes.
import type { Page } from '@playwright/test';
import { expect, test } from './fixtures.js';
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
const tomatoesId = '0190a0b0-0000-7000-8000-0000000000f1';
const beansId = '0190a0b0-0000-7000-8000-0000000000f2';
const minceId = '0190a0b0-0000-7000-8000-0000000000f3';
const chilliId = '0190a0b0-0000-7000-8000-0000000000e1';
const people = ['Ann', 'Bob', 'Cat', 'Dan', 'Eve', 'Fay'].map((name, n) => ({
  id: `0190a0b0-0000-7000-8000-0000000000a${n}`,
  name,
  // Ann is vegetarian, and the chilli has mince: her diet note shows.
  ...(n === 0 ? { dietaryNeeds: ['vegetarian' as const] } : {})
}));
const eating = (count: number) => people.slice(0, count).map((person) => person.id);
// Six eat a recipe for 4: everything is scaled by 1.5.
const chilliNight = {
  id: '0190a0b0-0000-7000-8000-0000000000c1',
  name: 'Chilli night',
  slot: 'dinner' as const,
  recipeId: chilliId,
  mealtimes: [
    { id: '0190a0b0-0000-7000-8000-0000000000d1', at: '2026-12-26T18:30', attendeeIds: eating(6) }
  ]
};
// A series: six on Sunday, two on Monday.
const chilliRun = {
  id: '0190a0b0-0000-7000-8000-0000000000c2',
  name: 'Chilli run',
  slot: 'lunch' as const,
  recipeId: chilliId,
  mealtimes: [
    { id: '0190a0b0-0000-7000-8000-0000000000d2', at: '2027-01-03T12:00', attendeeIds: eating(6) },
    { id: '0190a0b0-0000-7000-8000-0000000000d3', at: '2027-01-04T12:30', attendeeIds: eating(2) }
  ]
};

const fill = (text: string, params: Record<string, string | number>) =>
  text.replace(/\{(\w+)\}/g, (match, name: string) => String(params[name] ?? match));
const ingredients = (page: Page) =>
  page.getByRole('list', { name: en.cook.ingredients }).getByRole('listitem');
const annNote = 'Ann (vegetarian): Chilli doesn’t suit';
// Ann's eater icon is badged, and named and titled by her note.
const expectAnnBadged = async (page: Page) => {
  const icon = page.getByRole('img', { name: annNote, exact: true });
  await expect(icon).toBeVisible();
  await expect(icon).toHaveAttribute('title', annNote);
  await expect(icon.locator('.diet-badge')).toBeVisible();
  await expect(icon.locator('.diet-badge')).toHaveAttribute('data-suitability', 'unsuitable');
  await expect(page.getByRole('img', { name: 'Ann', exact: true })).toHaveCount(0);
};
const cookPath = (mealId: string, mealtimeId: string) =>
  `/holidays/${holidayId}/meals/${mealId}/cook/${mealtimeId}`;

test.beforeEach(async ({ page, api }) => {
  // Before the holiday, so every mealtime is still to come.
  await page.clock.setFixedTime(new Date('2026-12-20T09:00:00+13:00'));
  api.users = [{ sub: normal.sub, name: normal.name }];
  api.seed({
    holiday: {
      id: holidayId,
      name: 'Summer',
      timeZone: 'Pacific/Auckland',
      startDate: '2026-12-26',
      endDate: '2027-01-05'
    },
    attendees: people,
    meals: [chilliNight, chilliRun],
    // Plenty of tomatoes, but one can of beans for Saturday's three: 2 can short.
    // No mince and no trips, so all of it is short.
    stockChanges: [
      {
        id: '0190a0b0-0000-7000-8000-0000000001a0',
        kind: 'add',
        ingredientId: tomatoesId,
        quantity: 20,
        at: '2026-12-26T08:00'
      },
      {
        id: '0190a0b0-0000-7000-8000-0000000001b0',
        kind: 'add',
        ingredientId: beansId,
        quantity: 1,
        at: '2026-12-26T08:00'
      }
    ],
    members: [normal.sub]
  });
  api.seedCatalogue({
    ingredients: [
      { id: tomatoesId, name: 'Tomatoes', unit: 'can', shopSection: 'pantry', deleted: false },
      { id: beansId, name: 'Beans', unit: 'can', shopSection: 'pantry', deleted: false },
      { id: minceId, name: 'Mince', unit: 'g', shopSection: 'meat-fish', deleted: false }
    ],
    recipes: [
      {
        id: chilliId,
        name: 'Chilli',
        servings: 4,
        // Not alphabetical: the cooking view keeps the recipe's order.
        lines: [
          { ingredientId: tomatoesId, quantity: 1 },
          { ingredientId: minceId, quantity: 500 },
          { ingredientId: beansId, quantity: 2 }
        ],
        notes: 'Brown the mince.\nSimmer for 20 minutes.',
        suitability: { vegetarian: 'unsuitable' },
        deleted: false
      }
    ]
  });
  await page.goto('/');
  await submitSignIn(page, normal.email, normal.password);
  await expect(heading(page, greeting(normal.name))).toBeVisible();
});

test.describe('on a phone', () => {
  test.skip(({ isMobile }) => !isMobile, 'the cooking view is phone-first');

  test('cook a meal from its Cook link: scaled, short and with its notes', async ({ page }) => {
    await page.goto(`/holidays/${holidayId}/meals/${chilliNight.id}`);
    await expect(heading(page, 'Chilli night')).toBeVisible();
    const cook = page.getByRole('link', { name: en.meal.cook, exact: true });
    await expect(cook).toHaveAttribute(
      'href',
      cookPath(chilliNight.id, chilliNight.mealtimes[0]!.id)
    );
    // At the top, beside Delete meal: on screen without scrolling.
    await expect(cook).toBeInViewport();
    await expect(page.getByRole('button', { name: en.meal.delete })).toBeInViewport();
    await cook.click();

    await expect(page).toHaveURL(cookPath(chilliNight.id, chilliNight.mealtimes[0]!.id));
    await expect(heading(page, 'Chilli night')).toBeVisible();
    await expect(page.getByText('Sat 26 Dec 18:30')).toBeVisible();
    await expect(
      page.getByText(fill(en.cook.servings, { servings: 6, recipeServes: 4 }))
    ).toBeVisible();
    // Everyone eating, each named by an icon. Ann's is badged and named by
    // her note instead (PERSON_EMBLEMS_MORE.md); the others have no badge.
    await expectAnnBadged(page);
    for (const person of people.slice(1)) {
      const icon = page.getByRole('img', { name: person.name, exact: true });
      await expect(icon).toBeVisible();
      await expect(icon.locator('.diet-badge')).toHaveCount(0);
    }

    // In the recipe's order, each with its unit; only the short lines say so.
    const lines = ingredients(page);
    await expect(lines).toHaveCount(3);
    await expect(lines.nth(0)).toHaveText(/^\s*1\.5 can\s+Tomatoes\s*$/);
    await expect(lines.nth(1)).toContainText('750 g');
    await expect(lines.nth(1)).toContainText('Mince');
    await expect(lines.nth(1)).toContainText(fill(en.cook.short, { missing: 750, unit: 'g' }));
    await expect(lines.nth(2)).toContainText('3 can');
    await expect(lines.nth(2)).toContainText('Beans');
    await expect(lines.nth(2)).toContainText(fill(en.cook.short, { missing: 2, unit: 'can' }));

    await expect(
      page.getByRole('list', { name: en.dietNotes.label }).getByText(annNote)
    ).toBeVisible();

    const notes = page.getByRole('region', { name: en.cook.notes });
    await expect(notes).toContainText('Brown the mince.');
    await expect(notes).toContainText('Simmer for 20 minutes.');
    await expect(notes.getByText(en.cook.notScaled)).toBeVisible();

    // Nothing makes the phone's page scroll sideways.
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth
    );
    expect(overflow).toBeLessThanOrEqual(0);
    await expectNoAxeViolations(page);

    await page.getByRole('link', { name: en.cook.back }).click();
    await expect(page).toHaveURL(`/holidays/${holidayId}/meals/${chilliNight.id}`);
    await expect(heading(page, 'Chilli night')).toBeVisible();
  });

  test('tick off a line, keep it across a reload, then clear the ticks', async ({ page }) => {
    await page.goto(cookPath(chilliNight.id, chilliNight.mealtimes[0]!.id));
    await expect(heading(page, 'Chilli night')).toBeVisible();
    const boxes = page.getByRole('list', { name: en.cook.ingredients }).getByRole('checkbox');
    await expect(boxes).toHaveCount(3);
    const tomatoes = page.getByRole('checkbox', { name: '1.5 can Tomatoes', exact: true });
    const clear = page.getByRole('button', { name: en.cook.clearTicks });
    // Nothing ticked yet, so there's nothing to clear.
    await expect(clear).toHaveCount(0);

    // Tapping the line's text ticks it.
    await ingredients(page).nth(0).getByText('Tomatoes').tap();
    await expect(tomatoes).toBeChecked();
    await expect(boxes.nth(1)).not.toBeChecked();
    await expect(boxes.nth(2)).not.toBeChecked();
    await expect(clear).toBeVisible();

    // The tick is kept on the device.
    await page.reload();
    await expect(heading(page, 'Chilli night')).toBeVisible();
    await expect(tomatoes).toBeChecked();
    await expect(boxes.nth(1)).not.toBeChecked();

    await clear.tap();
    for (const box of await boxes.all()) await expect(box).not.toBeChecked();
    await expect(clear).toHaveCount(0);
    await expectNoAxeViolations(page);
  });
});

test('the Cook link is reached and followed by keyboard', async ({ page }) => {
  await page.goto(`/holidays/${holidayId}/meals/${chilliNight.id}`);
  await expect(heading(page, 'Chilli night')).toBeVisible();
  await tabTo(page, page.getByRole('link', { name: en.meal.cook, exact: true }));
  await page.keyboard.press('Enter');

  await expect(page).toHaveURL(cookPath(chilliNight.id, chilliNight.mealtimes[0]!.id));
  await expect(heading(page, 'Chilli night')).toBeVisible();
  await expect(ingredients(page)).toHaveCount(3);
});

test('each day of a series links to its own mealtime', async ({ page }) => {
  await page.goto(`/holidays/${holidayId}/meals/${chilliRun.id}`);
  await expect(heading(page, 'Chilli run')).toBeVisible();
  await expect(page.getByRole('link', { name: en.meal.cook, exact: true })).toHaveCount(0);
  const monday = page.getByRole('link', { name: fill(en.meal.cookLabel, { day: 'Mon 4 Jan' }) });
  await expect(
    page.getByRole('link', { name: fill(en.meal.cookLabel, { day: 'Sun 3 Jan' }) })
  ).toHaveAttribute('href', cookPath(chilliRun.id, chilliRun.mealtimes[0]!.id));
  await monday.click();

  await expect(page).toHaveURL(cookPath(chilliRun.id, chilliRun.mealtimes[1]!.id));
  await expect(heading(page, 'Chilli run')).toBeVisible();
  await expect(page.getByText('Mon 4 Jan 12:30')).toBeVisible();
  // Two eat: half the recipe, and nothing in the notes changes.
  await expect(
    page.getByText(fill(en.cook.servings, { servings: 2, recipeServes: 4 }))
  ).toBeVisible();
  // Only Monday's two eaters have icons; Ann's is badged with her note.
  await expectAnnBadged(page);
  await expect(page.getByRole('img', { name: 'Bob', exact: true })).toBeVisible();
  await expect(page.getByRole('img', { name: 'Cat', exact: true })).toHaveCount(0);
  const lines = ingredients(page);
  await expect(lines.nth(0)).toContainText('0.5 can');
  await expect(lines.nth(1)).toContainText('250 g');
  await expect(lines.nth(2)).toContainText('1 can');
  await expect(
    page.getByRole('list', { name: en.dietNotes.label }).getByText(annNote)
  ).toBeVisible();
  await expectNoAxeViolations(page);
});

// Person notes (PERSON_NOTE.md): written on People, shown under the name
// there and beside the recipe for the mealtimes that person eats at. The
// phone project runs this on a phone.
test('a person note written on People shows in the cooking view', async ({ page, api }) => {
  const bob = people[1]!;
  const note = 'Hates coriander';
  await page.goto(`/holidays/${holidayId}/people`);
  await expect(heading(page, en.people.heading)).toBeVisible();
  await page
    .getByRole('button', { name: fill(en.people.attendees.editLabel, { name: 'Bob' }) })
    .click();
  await page.getByRole('textbox', { name: en.people.attendees.noteField, exact: true }).fill(note);
  await page.getByRole('button', { name: en.people.attendees.save, exact: true }).click();
  await expect.poll(() => api.holidays.get(holidayId)?.attendees.get(bob.id)?.note).toBe(note);
  const bobItem = page
    .getByRole('list', { name: en.people.attendees.heading })
    .getByRole('listitem')
    .filter({ hasText: 'Bob' });
  await expect(bobItem.getByText(note, { exact: true })).toBeVisible();
  await expectNoAxeViolations(page);

  await page.goto(cookPath(chilliNight.id, chilliNight.mealtimes[0]!.id));
  await expect(heading(page, 'Chilli night')).toBeVisible();
  const notes = page.getByRole('list', { name: en.cook.personNotes });
  // The eater's name, then their note below it.
  await expect(notes.getByRole('listitem')).toHaveCount(1);
  await expect(notes.getByRole('listitem').getByText('Bob', { exact: true })).toBeVisible();
  await expect(notes.getByRole('listitem').getByText(note, { exact: true })).toBeVisible();
  await expectNoAxeViolations(page);
});
