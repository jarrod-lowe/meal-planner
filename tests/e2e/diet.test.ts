// Dietary needs (DESIGN §2.3, §7.4): tick a need on People, mark a recipe's
// suitability, and see the diet note on the planner and badged in the meal
// editor.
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
const ann = { id: '0190a0b0-0000-7000-8000-0000000000a0', name: 'Ann' };
const lasagneId = '0190a0b0-0000-7000-8000-0000000000b1';
const minceId = '0190a0b0-0000-7000-8000-0000000000b2';
const dinnerId = '0190a0b0-0000-7000-8000-0000000000c1';

test.beforeEach(async ({ page, api }) => {
  await page.clock.setFixedTime(new Date('2026-12-01T09:00:00+13:00'));
  api.users = [{ sub: normal.sub, name: normal.name }];
  api.seedCatalogue({
    ingredients: [
      { id: minceId, name: 'Mince', unit: 'g', shopSection: 'meat-fish', deleted: false }
    ],
    recipes: [
      {
        id: lasagneId,
        name: 'Lasagne',
        servings: 4,
        lines: [{ ingredientId: minceId, quantity: 500 }],
        notes: '',
        deleted: false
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
    attendees: [ann],
    meals: [
      {
        id: dinnerId,
        name: 'Dinner',
        slot: 'dinner',
        recipeId: lasagneId,
        mealtimes: [
          {
            id: '0190a0b0-0000-7000-8000-0000000000d1',
            at: '2026-12-26T18:30',
            attendeeIds: [ann.id]
          }
        ]
      }
    ],
    members: [normal.sub]
  });
  await page.goto('/');
  await submitSignIn(page, normal.email, normal.password);
  await expect(heading(page, greeting(normal.name))).toBeVisible();
});

test('a need ticked on People and a recipe that doesn’t suit give a diet note', async ({
  page,
  api
}) => {
  await page.goto(`/holidays/${holidayId}/people`);
  const needs = page.getByRole('group', { name: 'Dietary needs for Ann' });
  await needs.getByRole('checkbox', { name: en.dietaryNeeds.vegetarian }).check();
  await expect
    .poll(() => api.holidays.get(holidayId)?.attendees.get(ann.id)?.dietaryNeeds)
    .toEqual(['vegetarian']);
  await expect(needs.getByRole('checkbox', { name: en.dietaryNeeds.vegetarian })).toBeChecked();
  await expectNoAxeViolations(page);

  await page.goto(`/recipes/${lasagneId}`);
  await page
    .getByRole('group', { name: en.recipe.suitability.legend })
    .getByRole('combobox', { name: en.dietaryNeeds.vegetarian })
    .selectOption({ label: en.recipe.suitability.unsuitable });
  await page.getByRole('button', { name: en.recipe.save }).click();
  await expect
    .poll(() => api.catalogue.recipes.get(lasagneId)?.suitability)
    .toEqual({ vegetarian: 'unsuitable' });
  await expectNoAxeViolations(page);

  await page.goto(`/holidays/${holidayId}/plan`);
  // Ann's icon on the chip is badged, and named by her note (DIET_NOTE_BADGES.md).
  const note = 'Ann (vegetarian): Lasagne doesn’t suit';
  const chip = page.getByRole('link', { name: /^Dinner.*Lasagne doesn’t suit/u });
  await expect(chip.first()).toBeVisible();
  await expect(chip.first().getByRole('img', { name: note })).toBeVisible();

  // The meal editor has no "Diet notes" list: Ann's icon beside her checkbox
  // is badged, and her checkbox is named by her note after her name
  // (PERSON_EMBLEMS_MORE.md). The phone project runs this on a phone.
  await chip.first().click();
  const annBox = page.getByRole('checkbox', { name: /^Ann\b/u });
  await expect(annBox).toHaveAccessibleName(
    /^Ann\s*\.\s*Ann \(vegetarian\): Lasagne doesn’t suit$/u
  );
  const badge = page.locator('li', { has: annBox }).locator('.diet-badge');
  await expect(badge).toBeVisible();
  await expect(badge).toHaveAttribute('data-suitability', 'unsuitable');
  await expect(page.getByRole('list', { name: en.dietNotes.label })).toHaveCount(0);
  await expectNoAxeViolations(page);
});
