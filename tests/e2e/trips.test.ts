// Shopping trips (PHASE_7 item 19): adding one from a shortfall, its shopping
// list, splitting the list with a second trip, sections, and planner markers.
import type { Page } from '@playwright/test';
import { SHOP_SECTIONS } from '../../src/lib/model/sections.js';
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
const beansId = '0190a0b0-0000-7000-8000-0000000000f1';
const peasId = '0190a0b0-0000-7000-8000-0000000000f2';
const chilliId = '0190a0b0-0000-7000-8000-0000000000e1';
const peaChilliId = '0190a0b0-0000-7000-8000-0000000000e2';
const people = ['Ann', 'Bob', 'Cat', 'Dan', 'Eve', 'Fay'].map((name, n) => ({
  id: `0190a0b0-0000-7000-8000-0000000000a${n}`,
  name
}));
const dinner = (n: number, name: string, recipeId: string, at: string, eaters: number) => ({
  id: `0190a0b0-0000-7000-8000-0000000000c${n}`,
  name,
  slot: 'dinner' as const,
  recipeId,
  mealtimes: [
    {
      id: `0190a0b0-0000-7000-8000-0000000000d${n}`,
      at,
      attendeeIds: people.slice(0, eaters).map((person) => person.id),
      cookIds: [],
      helpYourself: false
    }
  ]
});
// A recipe for 4 that uses 2 cans: 6 eating need 3 cans, and 4 eating need 2.
const meals = [
  dinner(1, 'Chilli night', chilliId, '2026-12-26T18:30', 6),
  dinner(2, 'Pea chilli night', peaChilliId, '2026-12-27T18:30', 4)
];
const firstTrip = {
  id: '0190a0b0-0000-7000-8000-0000000000b1',
  name: 'Shopping trip',
  at: '2026-12-26T16:30',
  sections: [...SHOP_SECTIONS],
  status: 'planned' as const
};

const fill = (text: string, params: Record<string, string | number>) =>
  text.replace(/\{(\w+)\}/g, (match, name: string) => String(params[name] ?? match));

const nav = (page: Page) => page.getByRole('navigation', { name: en.holiday.nav.label });
const overviewLink = (page: Page) =>
  nav(page).getByRole('link', { name: new RegExp(`^${en.holiday.nav.overview}`) });
const tripsLink = (page: Page) => nav(page).getByRole('link', { name: en.holiday.nav.trips });
const shortfalls = (page: Page) =>
  page.getByRole('region', { name: en.overview.shortfalls.heading });
const sheet = (page: Page, title: string) => page.getByRole('dialog', { name: title });
const tripList = (page: Page) => page.getByRole('list', { name: en.trips.caption });
/** A trip page's line for an ingredient, in a shop section. */
const listLine = (page: Page, section: string, ingredient: string) =>
  page.getByRole('region', { name: section }).getByRole('listitem').filter({ hasText: ingredient });

async function openTrips(page: Page) {
  await tripsLink(page).click();
  await expect(heading(page, en.trips.heading)).toBeVisible();
}

async function openTrip(page: Page, name: string) {
  await tripList(page).getByRole('link', { name, exact: true }).click();
  await expect(heading(page, name)).toBeVisible();
}

/** Adds a trip from the trips list, covering `sections` (every one unless given). */
async function addTrip(
  page: Page,
  name: string,
  date: string,
  time: string,
  sections?: readonly string[]
) {
  await page.getByRole('button', { name: en.trips.add }).click();
  const dialog = sheet(page, en.trips.sheet.addTitle);
  await expect(dialog).toBeVisible();
  await dialog.getByLabel(en.trips.sheet.name).fill(name);
  await dialog.getByLabel(en.trips.sheet.date).fill(date);
  await dialog.getByLabel(en.trips.sheet.time).fill(time);
  if (sections) {
    await dialog.getByRole('button', { name: en.trips.sheet.noneLabel }).click();
    for (const section of sections) {
      await dialog.getByRole('checkbox', { name: section }).check();
    }
  }
  await dialog.getByRole('button', { name: en.trips.sheet.save }).click();
  await expect(dialog).toBeHidden();
}

async function seed(page: Page, api: MockApi, trips: (typeof firstTrip)[]) {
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
    meals,
    trips,
    stockChanges: [
      {
        id: '0190a0b0-0000-7000-8000-0000000000e9',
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
      },
      {
        id: peaChilliId,
        name: 'Pea chilli',
        servings: 4,
        notes: '',
        deleted: false,
        lines: [
          { ingredientId: beansId, quantity: 2 },
          { ingredientId: peasId, quantity: 1 }
        ]
      }
    ]
  });
  await page.goto('/');
  await submitSignIn(page, normal.email, normal.password);
  await expect(heading(page, greeting(normal.name))).toBeVisible();
}

test.beforeEach(async ({ page }) => {
  // The first morning of the holiday: both dinners are still to come.
  await page.clock.setFixedTime(new Date('2026-12-26T09:00:00+13:00'));
});

test('a trip added from a shortfall card covers it, and lists what to buy', async ({
  page,
  api
}) => {
  await seed(page, api, []);
  await page.goto(`/holidays/${holidayId}`);
  await expect(heading(page, 'Summer')).toBeVisible();
  const chilli = shortfalls(page).getByRole('article', { name: 'Chilli night', exact: true });
  await expect(
    chilli.getByText(
      fill(en.overview.shortfalls.line, {
        missing: 2,
        unit: 'can',
        ingredient: 'Beans',
        needed: 3,
        available: 1
      })
    )
  ).toBeVisible();
  await expect(overviewLink(page)).not.toHaveAccessibleName(en.holiday.nav.overview);
  await expectNoAxeViolations(page);

  await chilli.getByRole('link', { name: en.overview.shortfalls.addTrip }).click();
  await expect(heading(page, en.trips.heading)).toBeVisible();
  const dialog = sheet(page, en.trips.sheet.addTitle);
  await expect(dialog).toBeVisible();
  // 2 hours before the 18:30 dinner.
  await expect(dialog.getByLabel(en.trips.sheet.date)).toHaveValue('2026-12-26');
  await expect(dialog.getByLabel(en.trips.sheet.time)).toHaveValue('16:30');
  await expect(dialog.getByLabel(en.trips.sheet.name)).toHaveValue(en.trips.sheet.defaultName);
  await expectNoAxeViolations(page);
  await dialog.getByRole('button', { name: en.trips.sheet.save }).click();
  await expect(dialog).toBeHidden();
  await expect(page).toHaveURL(new RegExp(`/holidays/${holidayId}/trips$`));
  await expect
    .poll(() => api.facts(holidayId)?.trips)
    .toMatchObject([{ at: '2026-12-26T16:30', sections: [...SHOP_SECTIONS], status: 'planned' }]);
  await expect(
    tripList(page).getByRole('link', { name: en.trips.sheet.defaultName })
  ).toBeVisible();
  await expectNoAxeViolations(page);

  await overviewLink(page).click();
  await expect(heading(page, 'Summer')).toBeVisible();
  await expect(shortfalls(page).getByText(en.overview.shortfalls.none)).toBeVisible();
  await expect(shortfalls(page).getByRole('article')).toHaveCount(0);
  await expect(overviewLink(page)).toHaveAccessibleName(en.holiday.nav.overview);
  await expect(overviewLink(page)).toHaveText(en.holiday.nav.overview);
  await expectNoAxeViolations(page);

  // 3 + 2 needed, 1 in stock.
  await openTrips(page);
  await openTrip(page, en.trips.sheet.defaultName);
  await expect(listLine(page, en.shopSections.pantry, 'Beans')).toHaveText(
    /^\s*Beans\s*4 can\s*Got it\s*$/
  );
  await expect(listLine(page, en.shopSections.frozen, 'Peas')).toHaveText(
    /^\s*Peas\s*1 bag\s*Got it\s*$/
  );
  await expect(tripsLink(page)).toHaveAttribute('aria-current', 'page');
  await expectNoAxeViolations(page);
});

test('a second trip between the dinners splits the list', async ({ page, api }) => {
  await seed(page, api, [firstTrip]);
  await page.goto(`/holidays/${holidayId}/trips`);
  await expect(heading(page, en.trips.heading)).toBeVisible();
  await addTrip(page, 'Top-up', '2026-12-27', '10:00');
  await expect(tripList(page).getByRole('link')).toHaveText(['Shopping trip', 'Top-up']);

  // The first trip lists its own share, and shows the Top-up's to buy ahead.
  await openTrip(page, 'Shopping trip');
  await expect(listLine(page, en.shopSections.pantry, 'Beans')).toHaveText(
    /^\s*Beans\s*2 can\s*Got it\s*\+2 can for Sun\s*$/
  );
  await expect(listLine(page, en.shopSections.frozen, 'Peas')).toHaveText(
    /^\s*Peas\s*1 bag\s*Buy now\s*For Sun\s*$/
  );
  await expect(page.getByRole('button', { name: 'Buy now: Peas' })).toBeVisible();

  await openTrips(page);
  await openTrip(page, 'Top-up');
  await expect(listLine(page, en.shopSections.pantry, 'Beans')).toHaveText(
    /^\s*Beans\s*2 can\s*Got it\s*$/
  );
  await expect(listLine(page, en.shopSections.frozen, 'Peas')).toHaveText(
    /^\s*Peas\s*1 bag\s*Got it\s*$/
  );
});

test('a trip covering only Bakery and Dairy leaves Frozen items on the first trip', async ({
  page,
  api
}) => {
  await seed(page, api, [firstTrip]);
  await page.goto(`/holidays/${holidayId}/trips`);
  await expect(heading(page, en.trips.heading)).toBeVisible();
  await addTrip(page, 'Bread run', '2026-12-27', '10:00', [
    en.shopSections.bakery,
    en.shopSections.dairy
  ]);
  await expect
    .poll(() => api.facts(holidayId)?.trips.find((trip) => trip.name === 'Bread run')?.sections)
    .toEqual(['bakery', 'dairy']);

  await openTrip(page, 'Shopping trip');
  await expect(listLine(page, en.shopSections.frozen, 'Peas')).toHaveText(
    /^\s*Peas\s*1 bag\s*Got it\s*$/
  );
  await expect(listLine(page, en.shopSections.pantry, 'Beans')).toHaveText(
    /^\s*Beans\s*4 can\s*Got it\s*$/
  );

  await openTrips(page);
  await openTrip(page, 'Bread run');
  await expect(page.getByText(en.trip.empty)).toBeVisible();
});

test('the planner marks both trips, and each marker opens its trip', async ({
  page,
  api
}, testInfo) => {
  test.skip(!!testInfo.project.use.isMobile, 'the markers are checked in the desktop table');
  const secondTrip = { ...firstTrip, id: '0190a0b0-0000-7000-8000-0000000000b2', name: 'Top-up' };
  await seed(page, api, [firstTrip, { ...secondTrip, at: '2026-12-27T10:00' }]);
  await page.goto(`/holidays/${holidayId}/plan`);
  await expect(heading(page, en.plan.heading)).toBeVisible();

  const table = page.getByRole('table');
  const marker = (time: string, name: string) =>
    table.getByRole('link', { name: fill(en.plan.tripLabel, { time, name }), exact: true });
  await expect(marker('16:30', 'Shopping trip')).toBeVisible();
  await expect(marker('10:00', 'Top-up')).toBeVisible();
  await expectNoAxeViolations(page);

  await marker('10:00', 'Top-up').click();
  await expect(page).toHaveURL(new RegExp(`/holidays/${holidayId}/trips/${secondTrip.id}$`));
  await expect(heading(page, 'Top-up')).toBeVisible();

  await page.goBack();
  await expect(heading(page, en.plan.heading)).toBeVisible();
  await marker('16:30', 'Shopping trip').click();
  await expect(page).toHaveURL(new RegExp(`/holidays/${holidayId}/trips/${firstTrip.id}$`));
  await expect(heading(page, 'Shopping trip')).toBeVisible();
});

test('every target on the trip page is at least 44 px', async ({ page, api }) => {
  await seed(page, api, [firstTrip]);
  await page.setViewportSize({ width: 412, height: 915 });
  await page.goto(`/holidays/${holidayId}/trips/${firstTrip.id}`);
  await expect(heading(page, 'Shopping trip')).toBeVisible();

  // Visible ones: the find-by-letter column's letters are hidden until it opens.
  const targets = page.locator('main').locator('a:visible, button:visible');
  await expect(targets.first()).toBeVisible();
  for (const target of await targets.all()) {
    const name = (await target.textContent()) ?? '';
    const box = await target.boundingBox();
    expect(box?.height, name).toBeGreaterThanOrEqual(44);
    expect(box?.width, name).toBeGreaterThanOrEqual(44);
  }
});
