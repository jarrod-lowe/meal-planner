import type { Page } from '@playwright/test';
import { expect, test } from './fixtures.js';
import { en, fakeUsers, greeting, heading, submitSignIn } from './helpers.js';

// The narrowest phone we support: nothing may make the page scroll sideways.
const { normal } = fakeUsers;
const holidayId = '0190a0b0-0000-7000-8000-000000000001';
const beansId = '0190a0b0-0000-7000-8000-0000000000f1';
const chilliId = '0190a0b0-0000-7000-8000-0000000000e1';
// A long, unbreakable name makes the who's-eating grid far wider than the screen.
const people = ['Ann', 'Bartholomewmaximilianwolfeschlegel', 'Cat'].map((name, n) => ({
  id: `0190a0b0-0000-7000-8000-0000000000a${n}`,
  name
}));
const everyone = people.map((person) => person.id);
// Three days of chilli, and no beans in stock: Overview's badge shows.
const chilliSeries = {
  id: '0190a0b0-0000-7000-8000-0000000000c1',
  name: 'Chilli week',
  slot: 'dinner' as const,
  recipeId: chilliId,
  mealtimes: ['2027-01-01', '2027-01-02', '2027-01-03'].map((date, n) => ({
    id: `0190a0b0-0000-7000-8000-0000000000d${n}`,
    at: `${date}T18:30`,
    attendeeIds: everyone,
    cookIds: [],
    helpYourself: false
  }))
};

const nav = (page: Page) => page.getByRole('navigation', { name: en.holiday.nav.label });

/** How far the page scrolls sideways, in pixels. */
const pageOverflow = (page: Page) =>
  page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

/**
 * The text of each absolutely positioned element inside a sideways scroller
 * whose containing block is outside that scroller.
 */
const escapedScrollers = (page: Page) =>
  page.evaluate(() =>
    [...document.querySelectorAll<HTMLElement>('body *')]
      .filter((element) => getComputedStyle(element).position === 'absolute')
      .filter((element) => {
        let scroller = element.parentElement;
        while (scroller && getComputedStyle(scroller).overflowX === 'visible') {
          scroller = scroller.parentElement;
        }
        if (!scroller || scroller === document.body) return false;
        const block = element.offsetParent;
        return !block || !scroller.contains(block);
      })
      .map((element) => element.textContent?.trim() ?? '')
  );

test.use({ viewport: { width: 320, height: 640 } });

test.beforeEach(async ({ page, api }) => {
  await page.clock.setFixedTime(new Date('2026-12-20T09:00:00+13:00'));
  api.users = [{ sub: normal.sub, name: normal.name }];
  api.seed({
    holiday: {
      id: holidayId,
      name: 'Summer',
      timeZone: 'Pacific/Auckland',
      startDate: '2027-01-01',
      endDate: '2027-01-05'
    },
    attendees: people,
    meals: [chilliSeries],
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

test('the who’s-eating grid scrolls inside itself, not the page', async ({ page }) => {
  await page.goto(`/holidays/${holidayId}/meals/${chilliSeries.id}`);
  const grid = page.getByRole('table', { name: en.meal.grid.caption });
  await expect(grid.getByRole('row')).toHaveCount(4);
  const box = await grid.boundingBox();
  expect(box?.width, 'the grid is wider than the screen').toBeGreaterThan(320);

  expect(await pageOverflow(page)).toBeLessThanOrEqual(0);
  // Visually hidden text is absolute: unless its scroller is its containing
  // block, it escapes the scroller and can widen the page with other fonts.
  expect(await escapedScrollers(page)).toEqual([]);
});

test('the tab bar fits, with Overview’s badge showing', async ({ page }) => {
  await page.goto(`/holidays/${holidayId}`);
  await expect(heading(page, 'Summer')).toBeVisible();
  const links = nav(page).getByRole('link');
  await expect(links).toHaveCount(5);
  await expect(links.first().locator('.badge')).toBeVisible();

  expect(await pageOverflow(page)).toBeLessThanOrEqual(0);
  const bar = await nav(page).boundingBox();
  expect(bar?.width).toBeLessThanOrEqual(320);
  // Equal tabs, whatever their content: no tab's text crowds the others.
  const widths = await nav(page)
    .getByRole('listitem')
    .evaluateAll((items) => items.map((item) => item.getBoundingClientRect().width));
  expect(Math.max(...widths) - Math.min(...widths)).toBeLessThan(1);
  for (const link of await links.all()) {
    const fits = await link.evaluate((element) => {
      const tab = element.getBoundingClientRect();
      const cell = element.parentElement?.getBoundingClientRect();
      return (
        element.scrollWidth <= element.clientWidth &&
        !!cell &&
        tab.left >= cell.left &&
        tab.right <= cell.right &&
        tab.left >= 0 &&
        tab.right <= document.documentElement.clientWidth
      );
    });
    expect(fits, `${(await link.textContent()) ?? ''} fits its tab`).toBe(true);
  }
  // The badge sits on the tab's top-right corner, half over its top edge.
  const corner = await links.first().evaluate((element) => {
    const tab = element.getBoundingClientRect();
    const badge = element.querySelector('.badge')?.getBoundingClientRect();
    return badge
      ? { right: tab.right - badge.right, middle: badge.top + badge.height / 2 - tab.top }
      : null;
  });
  expect(corner?.right).toBeGreaterThanOrEqual(0);
  expect(corner?.right).toBeLessThan(8);
  expect(Math.abs(corner?.middle ?? Infinity)).toBeLessThan(1);
});
