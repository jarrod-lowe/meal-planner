// Away dates (DESIGN §2.2, §7.4): new mealtimes leave out who's away, and a
// mealtime with someone eating on a day they're away is flagged.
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
const bob = {
  id: '0190a0b0-0000-7000-8000-0000000000a1',
  name: 'Bob',
  awayDates: [{ from: '2026-12-26', to: '2026-12-26' }]
};
const picnicId = '0190a0b0-0000-7000-8000-0000000000c1';
const fill = (text: string, params: Record<string, string>) =>
  text.replace(/\{(\w+)\}/g, (match, name: string) => params[name] ?? match);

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
    attendees: [ann, bob],
    meals: [
      {
        id: picnicId,
        name: 'Picnic',
        slot: 'lunch',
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
      }
    ],
    members: [normal.sub]
  });
  await page.goto('/');
  await submitSignIn(page, normal.email, normal.password);
  await expect(heading(page, greeting(normal.name))).toBeVisible();
});

test('flags someone eating on a day they’re away, and takes them off', async ({ page, api }) => {
  await page.goto(`/holidays/${holidayId}/plan`);
  const away = fill(en.plan.away, { names: 'Bob' });
  const chip = page.getByRole('link', { name: new RegExp(`^Picnic.*${away}$`, 'u') });
  await expect(chip.first()).toBeVisible();
  await expectNoAxeViolations(page);

  await chip.first().click();
  const flags = page.getByRole('list', { name: en.meal.away.label });
  await expect(
    flags.getByText(fill(en.meal.away.flag, { name: 'Bob', day: 'Sat 26 Dec' }))
  ).toBeVisible();
  await expectNoAxeViolations(page);

  await flags
    .getByRole('button', {
      name: fill(en.meal.away.takeOffLabel, { name: 'Bob', day: 'Sat 26 Dec' })
    })
    .click();
  await expect(flags).toBeHidden();
  await expect(
    page.getByRole('group', { name: en.meal.eating }).getByRole('checkbox', { name: 'Bob' })
  ).not.toBeChecked();
  await expect(
    page.getByRole('group', { name: en.meal.eating }).getByRole('checkbox', { name: 'Bob' })
  ).toBeFocused();
  await page.getByRole('button', { name: en.meal.save }).click();

  await expect
    .poll(() => api.holidays.get(holidayId)?.meals.get(picnicId)?.mealtimes[0]?.attendeeIds)
    .toEqual([ann.id]);
});

test('leaves someone away out of a new meal on that day', async ({ page }) => {
  await page.goto(`/holidays/${holidayId}/meals/new?date=2026-12-26&slot=dinner`);

  await expect(
    page.getByRole('group', { name: en.meal.eating }).getByRole('checkbox', { name: 'Ann' })
  ).toBeChecked();
  await expect(
    page.getByRole('group', { name: en.meal.eating }).getByRole('checkbox', { name: 'Bob' })
  ).not.toBeChecked();

  await page
    .getByRole('group', { name: en.meal.eating })
    .getByRole('checkbox', { name: 'Bob' })
    .check();
  await expect(
    page
      .getByRole('list', { name: en.meal.away.label })
      .getByText(fill(en.meal.away.flag, { name: 'Bob', day: 'Sat 26 Dec' }))
  ).toBeVisible();
});
