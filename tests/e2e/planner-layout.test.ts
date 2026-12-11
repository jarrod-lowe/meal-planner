// The planner grid's geometry (DESIGN §7.4): rows grow to fit their chips, and
// a run's chips line up with their days and join into one bar.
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
const recipeId = '0190a0b0-0000-7000-8000-0000000000e1';
const longRecipeId = '0190a0b0-0000-7000-8000-0000000000e2';
const ann = { id: '0190a0b0-0000-7000-8000-0000000000a0', name: 'Ann' };
const mealtime = (n: number, at: string) => ({
  id: `0190a0b0-0000-7000-8000-0000000001${String(n).padStart(2, '0')}`,
  at,
  attendeeIds: [ann.id],
  cookIds: [],
  helpYourself: false
});
const days = [1, 2, 3, 4, 5].map((day) => `2027-01-0${String(day)}`);

const meals = [
  {
    id: '0190a0b0-0000-7000-8000-0000000000c1',
    name: '1–5 Jan Lunch',
    slot: 'lunch' as const,
    recipeId,
    mealtimes: days.map((date, n) => mealtime(n, `${date}T12:30`))
  },
  {
    id: '0190a0b0-0000-7000-8000-0000000000c2',
    name: 'Grandma’s famous slow-roasted celebration dinner with all the trimmings',
    slot: 'dinner' as const,
    recipeId: longRecipeId,
    mealtimes: [mealtime(10, `${days[1]!}T18:30`)]
  },
  {
    id: '0190a0b0-0000-7000-8000-0000000000c3',
    name: 'Pancakes',
    slot: 'breakfast' as const,
    recipeId: null,
    mealtimes: [mealtime(20, `${days[2]!}T08:00`)]
  },
  {
    id: '0190a0b0-0000-7000-8000-0000000000c4',
    name: 'Porridge',
    slot: 'breakfast' as const,
    recipeId: null,
    mealtimes: [mealtime(21, `${days[2]!}T08:30`)]
  },
  {
    // A parallel one-off on one day of the series, earlier so it sorts first.
    id: '0190a0b0-0000-7000-8000-0000000000c5',
    name: 'Picnic',
    slot: 'lunch' as const,
    recipeId: null,
    mealtimes: [mealtime(30, `${days[3]!}T12:00`)]
  }
];

const shots = process.env.PLANNER_SHOTS;

test.beforeEach(async ({ page, api }) => {
  await page.clock.setFixedTime(new Date('2026-12-20T09:00:00+13:00'));
  api.users = [{ sub: normal.sub, name: normal.name }];
  api.seed({
    holiday: {
      id: holidayId,
      name: 'Summer',
      timeZone: 'Pacific/Auckland',
      startDate: days[0]!,
      endDate: days[4]!
    },
    attendees: [ann],
    meals,
    members: [normal.sub]
  });
  api.seedCatalogue({
    ingredients: [],
    recipes: [
      { id: recipeId, name: 'Bolognese', servings: 4, notes: '', deleted: false, lines: [] },
      {
        id: longRecipeId,
        name: 'Slow-roasted lamb shoulder with rosemary, garlic and anchovy',
        servings: 8,
        notes: '',
        deleted: false,
        lines: []
      }
    ]
  });
  await page.goto('/');
  await submitSignIn(page, normal.email, normal.password);
  await expect(heading(page, greeting(normal.name))).toBeVisible();
  await page.goto(`/holidays/${holidayId}/plan`);
  await expect(heading(page, en.plan.heading)).toBeVisible();
});

interface Box {
  top: number;
  bottom: number;
  left: number;
  width: number;
}

/** Each visible chip in the table, with its own box and its table cell's. */
const tableChips = (page: Page) =>
  page.locator('table a.chip').evaluateAll((chips) =>
    chips.map((chip) => {
      const box = (el: Element): Box => {
        const r = el.getBoundingClientRect();
        return { top: r.top, bottom: r.bottom, left: r.left, width: r.width };
      };
      const td = chip.closest('td')!;
      const row = td.closest('tr')!;
      return {
        name: chip.textContent.replace(/\s+/g, ' ').trim(),
        run: chip.getAttribute('data-run'),
        col: td.dataset.col,
        chip: box(chip),
        cell: box(td),
        nextRowTop: row.nextElementSibling?.getBoundingClientRect().top ?? null
      };
    })
  );

test('desktop: rows grow to fit their chips, and a run joins down its days', async ({
  page
}, testInfo) => {
  test.skip(!testInfo.project.name.startsWith('desktop'), 'the table is the desktop layout');
  const table = page.getByRole('table', { name: en.plan.caption });
  await expect(table).toBeVisible();
  if (shots) await table.screenshot({ path: `${shots}/planner-${testInfo.project.name}.png` });

  const chips = await tableChips(page);
  expect(chips).toHaveLength(5 + 1 + 2 + 1);
  for (const { name, chip, cell, nextRowTop } of chips) {
    expect(chip.top, `${name}: top within its day`).toBeGreaterThanOrEqual(cell.top - 0.5);
    expect(chip.bottom, `${name}: bottom within its day`).toBeLessThanOrEqual(cell.bottom + 0.5);
    expect(chip.left, `${name}: within its cell`).toBeGreaterThanOrEqual(cell.left - 0.5);
    expect(chip.left + chip.width, `${name}: within its cell`).toBeLessThanOrEqual(
      cell.left + cell.width + 0.5
    );
    if (nextRowTop !== null)
      expect(chip.bottom, `${name}: clear of the next day`).toBeLessThanOrEqual(nextRowTop + 0.5);
  }

  // Day 4 shares its cell with the picnic, so the bar is days 1–3, and days 4
  // and 5 stand alone.
  const shared = chips.filter((chip) => chip.col === '1').slice(3, 5);
  // The picnic is earlier, so it comes first.
  expect(shared.map((chip) => chip.name)).toEqual([
    expect.stringMatching(/^Picnic/),
    expect.stringMatching(/^1–5 Jan Lunch, day 4 of 5, Bolognese/)
  ]);
  expect(shared.map((chip) => chip.run)).toEqual([null, null]);
  expect(shared[1]!.chip.left).toBeGreaterThanOrEqual(shared[0]!.chip.left + shared[0]!.chip.width);

  const run = chips.filter((chip) => chip.run !== null);
  expect(run.map((chip) => chip.run)).toEqual(['start', 'continued', 'continued']);
  for (let n = 1; n < run.length; n++) {
    const above = run[n - 1]!.chip;
    const here = run[n]!.chip;
    expect(
      Math.abs(here.top - above.bottom),
      `day ${String(n + 1)} meets day ${String(n)}`
    ).toBeLessThanOrEqual(2);
    expect(Math.abs(here.left - above.left), `day ${String(n + 1)} left-aligned`).toBeLessThan(1);
    expect(Math.abs(here.width - above.width), `day ${String(n + 1)} same width`).toBeLessThan(1);
  }
  await expectNoAxeViolations(page);
});

test('phone: each day lists its chips, with the run’s day labels', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== 'phone', 'the list of days is the phone layout');
  const list = page.getByTestId('planner-days');
  await expect(list).toBeVisible();
  for (let day = 1; day <= 5; day++)
    await expect(list.getByText(`day ${String(day)} of 5`, { exact: true })).toBeVisible();
  // Each day's card stands alone, so each shows the name and recipe.
  await expect(list.getByText('1–5 Jan Lunch', { exact: true })).toHaveCount(5);
  for (const name of await list.getByText('1–5 Jan Lunch', { exact: true }).all())
    await expect(name).toBeVisible();
  await expect(list.locator('a.chip', { hasText: 'Bolognese' })).toHaveCount(5);
  if (shots) await page.screenshot({ path: `${shots}/planner-phone.png`, fullPage: true });

  // No chip overlaps the next one down the page.
  const boxes = await list
    .locator('a.chip, a.add, a.another')
    .evaluateAll((links) =>
      links
        .map((link) => link.getBoundingClientRect())
        .map((r) => ({ top: r.top, bottom: r.bottom, left: r.left, right: r.right }))
    );
  for (let a = 0; a < boxes.length; a++)
    for (let b = a + 1; b < boxes.length; b++) {
      const [x, y] = [boxes[a]!, boxes[b]!];
      const overlaps =
        x.top < y.bottom - 0.5 &&
        y.top < x.bottom - 0.5 &&
        x.left < y.right - 0.5 &&
        y.left < x.right - 0.5;
      expect(overlaps, `links ${String(a)} and ${String(b)} overlap`).toBe(false);
    }
  await expectNoAxeViolations(page);
});

const rem = 16;

/** The table's column header widths, date column first, and its scroller's and the page's overflow. */
const geometry = (page: Page) =>
  page.evaluate(() => {
    const frame = document.querySelector('.frame')!.getBoundingClientRect();
    const table = document.querySelector('table')!;
    const wrap = table.closest('.table-wrap')!;
    const root = document.documentElement;
    return {
      frame: { left: frame.left, right: frame.right, width: frame.width },
      window: root.clientWidth,
      table: table.getBoundingClientRect().width,
      columns: [...table.querySelectorAll('thead th')].map(
        (th) => th.getBoundingClientRect().width
      ),
      wrapScrolls: wrap.scrollWidth > wrap.clientWidth + 1,
      pageScrolls: root.scrollWidth > root.clientWidth + 1
    };
  });

test('desktop: the plan fills a wide window, and other holiday pages keep their measure', async ({
  page
}, testInfo) => {
  test.skip(!testInfo.project.name.startsWith('desktop'), 'the table is the desktop layout');
  await page.setViewportSize({ width: 1920, height: 1080 });
  await expect(page.getByRole('table', { name: en.plan.caption })).toBeVisible();

  const plan = await geometry(page);
  expect(plan.table).toBeGreaterThan(84 * rem);
  // Only the body's padding lies between the frame and the window's edge.
  expect(plan.frame.right).toBeGreaterThanOrEqual(plan.window - rem - 1);
  expect(plan.frame.left).toBeLessThanOrEqual(rem + 1);
  expect(plan.pageScrolls).toBe(false);

  await page.goto(`/holidays/${holidayId}`);
  await expect(page.locator('.frame')).toBeVisible();
  const overview = await page.locator('.frame').boundingBox();
  expect(overview?.width).toBeCloseTo(64 * rem, 0);
});

test('desktop: a slot with parallel meals gets a chip’s width for each', async ({
  page
}, testInfo) => {
  test.skip(!testInfo.project.name.startsWith('desktop'), 'the table is the desktop layout');
  await page.setViewportSize({ width: 1920, height: 1080 });
  await expect(page.getByRole('table', { name: en.plan.caption })).toBeVisible();

  // Breakfast (Pancakes and Porridge on day 3) and lunch (the picnic beside the
  // series on day 4) each have two meals on one day; dinner has one.
  const [date, breakfast, lunch, dinner, snacks, other] = (await geometry(page)).columns;
  expect(date).toBeCloseTo(6.5 * rem, 0);
  expect(lunch! / dinner!).toBeCloseTo(2, 1);
  expect(breakfast! / dinner!).toBeCloseTo(2, 1);
  expect(snacks).toBeCloseTo(dinner!, 0);
  expect(other).toBeCloseTo(dinner!, 0);
});

test('desktop: a narrow window scrolls the table sideways, not the page', async ({
  page
}, testInfo) => {
  test.skip(!testInfo.project.name.startsWith('desktop'), 'the table is the desktop layout');
  await page.setViewportSize({ width: 1024, height: 768 });
  await expect(page.getByRole('table', { name: en.plan.caption })).toBeVisible();

  const narrow = await geometry(page);
  expect(narrow.wrapScrolls).toBe(true);
  expect(narrow.pageScrolls).toBe(false);
  // Each slot keeps 10rem per chip: weights 2, 2, 1, 1, 1.
  const [, ...slots] = narrow.columns;
  [2, 2, 1, 1, 1].forEach((weight, n) =>
    expect(slots[n]).toBeGreaterThanOrEqual(weight * 10 * rem - 1)
  );
});
