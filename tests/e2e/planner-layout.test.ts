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
// The table's width in main's 84rem frame: less the 12rem nav and the 1rem gap.
// Up to it the slot columns are equal; past it the extra is shared by weight.
const baseWidth = 71 * rem;
const dateWidth = 6.5 * rem;
// Breakfast (Pancakes and Porridge on day 3) and lunch (the picnic beside the
// series on day 4) each have two meals on one day; the others have one.
const slotWeights = [2, 2, 1, 1, 1];

/** The frame's and table's widths, the column headers' widths (date first), and any sideways scroll. */
const geometry = (page: Page) =>
  page.evaluate(() => {
    const table = document.querySelector('table')!;
    const wrap = table.closest('.table-wrap')!;
    const root = document.documentElement;
    return {
      frame: document.querySelector('.frame')!.getBoundingClientRect().width,
      table: table.getBoundingClientRect().width,
      columns: [...table.querySelectorAll('thead th')].map(
        (th) => th.getBoundingClientRect().width
      ),
      // Strictly: a collapsed border's 1px overflow clips the table's right edge.
      wrapScrolls: wrap.scrollWidth > wrap.clientWidth,
      pageScrolls: root.scrollWidth > root.clientWidth + 1
    };
  });

const showPlan = async (page: Page, width: number) => {
  await page.setViewportSize({ width, height: 900 });
  await expect(page.getByRole('table', { name: en.plan.caption })).toBeVisible();
  return geometry(page);
};

test('desktop: below 90rem the plan keeps its 64rem frame and equal slot columns', async ({
  page
}, testInfo) => {
  test.skip(!testInfo.project.name.startsWith('desktop'), 'the table is the desktop layout');
  const plan = await showPlan(page, 1280);

  expect(plan.frame).toBeCloseTo(64 * rem, 0);
  const [date, ...slots] = plan.columns;
  expect(date).toBeCloseTo(dateWidth, 0);
  for (const slot of slots) expect(slot).toBeCloseTo((plan.table - dateWidth) / 5, 0);
});

// From 90rem (1440px) the frame fills the window, so the table is already 75rem,
// past the 71rem base: there is no viewport where it is uncapped and still equal.
for (const width of [1440, 2560])
  test(`desktop: at ${String(width)}px the plan fills the window and parallel meals widen their slot`, async ({
    page
  }, testInfo) => {
    test.skip(!testInfo.project.name.startsWith('desktop'), 'the table is the desktop layout');
    const plan = await showPlan(page, width);

    // Only the body's 1rem padding lies on each side of the frame.
    expect(plan.frame).toBeCloseTo(width - 2 * rem, 0);
    const extra = plan.table - baseWidth;
    expect(extra).toBeGreaterThan(0);
    const [date, ...slots] = plan.columns;
    expect(date).toBeCloseTo(dateWidth, 0);
    slotWeights.forEach((weight, n) =>
      expect(
        Math.abs(slots[n]! - ((baseWidth - dateWidth) / 5 + (extra * weight) / 7))
      ).toBeLessThan(2)
    );
    expect(slots[0]!).toBeGreaterThan(slots[2]!);
  });

for (const width of [1024, 1280, 1440, 1920, 2560])
  test(`desktop: at ${String(width)}px neither the page nor the table scrolls sideways`, async ({
    page
  }, testInfo) => {
    test.skip(!testInfo.project.name.startsWith('desktop'), 'the table is the desktop layout');
    const plan = await showPlan(page, width);

    expect(plan.wrapScrolls).toBe(false);
    expect(plan.pageScrolls).toBe(false);
  });

test('desktop: other holiday pages keep their 64rem frame on a wide window', async ({
  page
}, testInfo) => {
  test.skip(!testInfo.project.name.startsWith('desktop'), 'the table is the desktop layout');
  await showPlan(page, 1920);

  await page.goto(`/holidays/${holidayId}`);
  await expect(page.locator('.frame')).toBeVisible();
  const overview = await page.locator('.frame').boundingBox();
  expect(overview?.width).toBeCloseTo(64 * rem, 0);
});
