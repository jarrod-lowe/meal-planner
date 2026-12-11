// The planner grid's geometry (DESIGN §7.4): rows grow to fit their chips, and
// a run's chips line up with their days and join into one bar; and wide view
// (WIDER_PLAN.md) widens the frame and keeps each chip line on one line.
import type { Page } from '@playwright/test';
import { expect, test } from './fixtures.js';
import type { MockApi, SeedHoliday } from './mock-api.js';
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

test.describe('the grid', () => {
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
    expect(shared[1]!.chip.left).toBeGreaterThanOrEqual(
      shared[0]!.chip.left + shared[0]!.chip.width
    );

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

    // A first-column chip's focus ring isn't hidden under the sticky day cell's
    // border (STICKY_DAY_COLUMN.md).
    const pancakes = table.locator('td[data-col="0"] a.chip').first();
    await pancakes.focus();
    const [ring, day] = await pancakes.evaluate((el) => {
      const style = getComputedStyle(el);
      return [
        el.getBoundingClientRect().left -
          parseFloat(style.outlineOffset) -
          parseFloat(style.outlineWidth),
        el.closest('tr')!.querySelector('th')!.getBoundingClientRect().right
      ];
    });
    expect(ring, 'the focus ring clears the day column').toBeGreaterThanOrEqual(day - 0.5);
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
});

// Wide view (WIDER_PLAN.md): the frame grows past 84rem to fit the grid, up to
// the window, and each chip line stays on one line. Measured at 1440px, where
// the normal plan frame is capped at 84rem.
test.describe('wide view', () => {
  const wideRecipeId = '0190a0b0-0000-7000-8000-0000000000e3';
  const roast = {
    id: longRecipeId,
    name: 'Slow-roasted lamb shoulder with rosemary, garlic and anchovy',
    servings: 8,
    notes: '',
    deleted: false,
    lines: []
  };
  const curry = {
    id: wideRecipeId,
    name: 'Coconut fish curry with lemongrass, kaffir lime and jasmine rice',
    servings: 6,
    notes: '',
    deleted: false,
    lines: []
  };
  const dinner = (n: number, name: string, recipe: string, at: string) => ({
    id: `0190a0b0-0000-7000-8000-0000000002${String(n).padStart(2, '0')}`,
    name,
    slot: 'dinner' as const,
    recipeId: recipe,
    mealtimes: [mealtime(40 + n, at)]
  });
  /**
   * Two parallel dinners on day 2, long enough to wrap in normal view; a
   * breakfast run over days 1–3, whose first day (with its name) is wider than
   * the rest; the other days sparse.
   */
  const parallel = [
    dinner(1, 'Grandma’s slow-roasted celebration dinner', longRecipeId, `${days[1]!}T18:00`),
    dinner(2, 'The cousins’ curry night by the barbecue', wideRecipeId, `${days[1]!}T18:30`),
    {
      id: '0190a0b0-0000-7000-8000-0000000002f0',
      name: 'Toast',
      slot: 'breakfast' as const,
      recipeId: null,
      mealtimes: [mealtime(90, `${days[3]!}T08:00`)]
    },
    {
      id: '0190a0b0-0000-7000-8000-0000000002f1',
      name: 'Big cooked breakfast out on the deck',
      slot: 'breakfast' as const,
      recipeId: null,
      mealtimes: [0, 1, 2].map((day) => mealtime(91 + day, `${days[day]!}T08:00`))
    }
  ];
  /** So many long parallel dinners that the grid is wider than the window. */
  const crowded = [1, 2, 3, 4, 5].map((n) =>
    dinner(
      n,
      `Parallel dinner number ${String(n)} with a deliberately long name`,
      n % 2 ? longRecipeId : wideRecipeId,
      `${days[1]!}T18:${String(n * 5).padStart(2, '0')}`
    )
  );

  async function openPlan(page: Page, api: MockApi, meals: SeedHoliday['meals']) {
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
    api.seedCatalogue({ ingredients: [], recipes: [roast, curry] });
    await page.goto('/');
    await submitSignIn(page, normal.email, normal.password);
    await expect(heading(page, greeting(normal.name))).toBeVisible();
    await page.goto(`/holidays/${holidayId}/plan`);
    await expect(heading(page, en.plan.heading)).toBeVisible();
  }

  const toggle = (page: Page) => page.getByRole('button', { name: en.plan.wideView });
  const frameWidth = (page: Page) =>
    page.locator('.frame').evaluate((el) => el.getBoundingClientRect().width);
  const wrapScroll = (page: Page) =>
    page
      .locator('.table-wrap')
      .evaluate((el) => ({ scroll: el.scrollWidth, client: el.clientWidth }));
  const pageScrolls = (page: Page) =>
    page.evaluate(() => document.scrollingElement!.scrollWidth > window.innerWidth);

  /** The widths of a joined bar's chips, day by day. */
  const runWidths = (page: Page) =>
    page
      .locator('table a.chip[data-run]')
      .evaluateAll((chips) => chips.map((chip) => chip.getBoundingClientRect().width));

  /**
   * How many lines each visible line of each chip in the table takes, from its
   * text's client rects: a rect starts a new line when it sits wholly below the
   * line before.
   */
  const chipLines = (page: Page) =>
    page.locator('table a.chip').evaluateAll((chips) =>
      chips.flatMap((chip) =>
        [...chip.querySelectorAll(':scope > span:not(.visually-hidden, .dot)')].map((line) => {
          const range = document.createRange();
          range.selectNodeContents(line);
          const rects = [...range.getClientRects()]
            .filter((r) => r.width > 0 && r.height > 0)
            .sort((a, b) => a.top - b.top);
          let lines = 0;
          let bottom = -Infinity;
          for (const r of rects) {
            if (r.top >= bottom - 1) lines++;
            bottom = Math.max(bottom, r.bottom);
          }
          return { text: line.textContent.replace(/\s+/g, ' ').trim(), lines };
        })
      )
    );

  test.describe('at 1440px', () => {
    test.use({ viewport: { width: 1440, height: 900 } });
    test('widens the frame for parallel chips on one line each, and remembers it', async ({
      page,
      api
    }, testInfo) => {
      test.skip(testInfo.project.name !== 'desktop', 'wide view is a desktop layout');
      await openPlan(page, api, parallel);
      const button = toggle(page);
      await expect(button).toBeVisible();
      await expect(button).toHaveAttribute('aria-pressed', 'false');

      // Normal view: the roomy frame's 84rem cap, and the long chips wrap.
      const normalWidth = await frameWidth(page);
      expect(normalWidth).toBeCloseTo(84 * 16, 0);
      const wrapped = await chipLines(page);
      expect(wrapped.length).toBeGreaterThan(0);
      expect(
        wrapped.some(({ lines }) => lines > 1),
        'some chip line wraps in normal view'
      ).toBe(true);
      if (shots) await page.screenshot({ path: `${shots}/wide-off.png`, fullPage: true });

      await button.click();
      await expect(button).toHaveAttribute('aria-pressed', 'true');
      await expect(page.locator('table.wide')).toBeVisible();
      if (shots) await page.screenshot({ path: `${shots}/wide-on.png`, fullPage: true });

      const wideWidth = await frameWidth(page);
      const innerWidth = await page.evaluate(() => window.innerWidth);
      expect(wideWidth, 'wider than 84rem').toBeGreaterThan(normalWidth + 1);
      expect(wideWidth, 'no wider than the window').toBeLessThanOrEqual(innerWidth);
      // Capped at the window, short of the page's own padding.
      expect(wideWidth, 'as wide as the window allows').toBeGreaterThan(innerWidth - 64);
      for (const { text, lines } of await chipLines(page))
        expect(lines, `"${text}" on one line`).toBe(1);
      // The breakfast run's days line up as one bar, though its first is widest.
      const widths = await runWidths(page);
      expect(widths).toHaveLength(3);
      for (const [n, width] of widths.entries())
        expect(Math.abs(width - widths[0]!), `day ${String(n + 1)} as wide as day 1`).toBeLessThan(
          1
        );
      expect(await pageScrolls(page), 'the page does not scroll sideways').toBe(false);
      await expectNoAxeViolations(page);

      // On this device, it stays on.
      await page.reload();
      await expect(heading(page, en.plan.heading)).toBeVisible();
      await expect(toggle(page)).toHaveAttribute('aria-pressed', 'true');
      await expect(page.locator('table.wide')).toBeVisible();
      expect(await frameWidth(page)).toBeCloseTo(wideWidth, 0);

      // Off again: today's frame.
      await toggle(page).click();
      await expect(toggle(page)).toHaveAttribute('aria-pressed', 'false');
      await expect(page.locator('table.wide')).toHaveCount(0);
      expect(await frameWidth(page)).toBeCloseTo(normalWidth, 0);
    });

    test('past the window, the grid scrolls sideways and the page does not', async ({
      page,
      api
    }, testInfo) => {
      test.skip(testInfo.project.name !== 'desktop', 'wide view is a desktop layout');
      await openPlan(page, api, crowded);
      await toggle(page).click();
      await expect(toggle(page)).toHaveAttribute('aria-pressed', 'true');
      await expect(page.locator('table.wide')).toBeVisible();

      const innerWidth = await page.evaluate(() => window.innerWidth);
      expect(await frameWidth(page)).toBeLessThanOrEqual(innerWidth);
      const wrap = await wrapScroll(page);
      expect(wrap.scroll, 'the grid scrolls').toBeGreaterThan(wrap.client);
      expect(await pageScrolls(page), 'the page does not scroll sideways').toBe(false);
      for (const { text, lines } of await chipLines(page))
        expect(lines, `"${text}" on one line`).toBe(1);
    });

    // STICKY_DAY_COLUMN.md: the day column stays at the left as the grid
    // scrolls, and the meals slide beneath it.
    test('the day column stays at the left as the grid scrolls', async ({
      page,
      api
    }, testInfo) => {
      test.skip(testInfo.project.name !== 'desktop', 'wide view is a desktop layout');
      await openPlan(page, api, crowded);
      const wrap = page.locator('.table-wrap');
      const dayColumn = () =>
        wrap.evaluate((el) => {
          const left = (cell: Element | null) => cell!.getBoundingClientRect().left;
          const day = el.querySelector('tbody th[scope="row"]')!;
          const r = day.getBoundingClientRect();
          const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
          return {
            wrap: el.getBoundingClientRect().left,
            day: r.left,
            corner: left(el.querySelector('thead th')),
            hitsDay: hit !== null && day.contains(hit)
          };
        });

      // Normal view: the day column starts at the wrap's left edge, as before.
      const normal = await dayColumn();
      expect(Math.abs(normal.day - normal.wrap)).toBeLessThanOrEqual(1);
      expect(Math.abs(normal.corner - normal.wrap)).toBeLessThanOrEqual(1);
      expect(normal.hitsDay).toBe(true);

      await toggle(page).click();
      await expect(toggle(page)).toHaveAttribute('aria-pressed', 'true');
      await expect(page.locator('table.wide')).toBeVisible();
      const scroll = await wrapScroll(page);
      expect(scroll.scroll, 'the grid scrolls').toBeGreaterThan(scroll.client);
      await wrap.evaluate((el) => {
        el.scrollLeft = el.scrollWidth;
      });
      expect(await wrap.evaluate((el) => el.scrollLeft)).toBeGreaterThan(0);
      if (shots) await page.screenshot({ path: `${shots}/sticky-day-column.png`, fullPage: true });

      const scrolled = await dayColumn();
      expect(Math.abs(scrolled.day - scrolled.wrap), 'the day cell stays').toBeLessThanOrEqual(1);
      expect(
        Math.abs(scrolled.corner - scrolled.wrap),
        'the top-left cell stays'
      ).toBeLessThanOrEqual(1);
      expect(scrolled.hitsDay, 'nothing is drawn over the day cell').toBe(true);

      // Focusing a chip scrolled beneath the day column brings it out, ring and all.
      const chip = page.locator('td[data-col="2"] a.chip').nth(1);
      const before = await wrap.evaluate((el) => el.scrollLeft);
      await chip.focus();
      const after = await wrap.evaluate((el) => el.scrollLeft);
      expect(after, 'the grid scrolls back to the chip').toBeLessThan(before);
      const [ring, day] = await chip.evaluate((el) => {
        const outset =
          parseFloat(getComputedStyle(el).outlineOffset) +
          parseFloat(getComputedStyle(el).outlineWidth);
        return [
          el.getBoundingClientRect().left - outset,
          el.closest('tr')!.querySelector('th')!.getBoundingClientRect().right
        ];
      });
      expect(ring, 'the focus ring clears the day column').toBeGreaterThanOrEqual(day - 0.5);
    });

    // A link already inside the scrollport but beneath the day column isn't
    // scrolled to by focus alone: the grid reserves the day column's width.
    for (const { how, target, from, key } of [
      // The first dinner chip, from the link before it (in the lunch column).
      { how: 'Tab', target: 'td[data-row="1"][data-col="2"] a', from: -1, key: 'Tab' },
      // The first dinner chip, from the one after it.
      { how: 'Shift+Tab', target: 'td[data-row="1"][data-col="2"] a', from: 1, key: 'Shift+Tab' },
      // The first dinner chip, from the snacks cell on its right.
      {
        how: 'an arrow key',
        target: 'td[data-row="1"][data-col="2"] a',
        from: 'td[data-row="1"][data-col="3"] a',
        key: 'ArrowLeft'
      },
      // A "+" link, from the one on its right.
      {
        how: 'an arrow key to a "+"',
        target: 'td[data-row="0"][data-col="2"] a',
        from: 'td[data-row="0"][data-col="3"] a',
        key: 'ArrowLeft'
      }
    ] as const)
      test(`a link beneath the day column comes out when reached by ${how}`, async ({
        page,
        api
      }, testInfo) => {
        test.skip(testInfo.project.name !== 'desktop', 'wide view is a desktop layout');
        await openPlan(page, api, crowded);
        await toggle(page).click();
        await expect(page.locator('table.wide')).toBeVisible();

        const links = page.locator('table a');
        const goal = page.locator(target).first();
        const index = await goal.evaluate((el) =>
          [...document.querySelectorAll('table a')].indexOf(el)
        );
        const start =
          typeof from === 'number' ? links.nth(index + from) : page.locator(from).first();
        await start.focus();

        // Slide the goal partly beneath the day column, its centre still clear.
        const scrolled = await goal.evaluate((el) => {
          const wrap = el.closest('.table-wrap')!;
          const day = el.closest('tr')!.querySelector('th')!.getBoundingClientRect().right;
          wrap.scrollLeft += el.getBoundingClientRect().left - (day - 12);
          return el.getBoundingClientRect().left < day;
        });
        expect(scrolled, 'the link starts beneath the day column').toBe(true);

        await page.keyboard.press(key);
        await expect(goal).toBeFocused();
        const shown = await goal.evaluate((el) => {
          const style = getComputedStyle(el);
          const outset = parseFloat(style.outlineOffset) + parseFloat(style.outlineWidth);
          const r = el.getBoundingClientRect();
          const day = el.closest('tr')!.querySelector('th')!.getBoundingClientRect().right;
          // The centre of its visible part: a "+" can be wider than the grid.
          const end = Math.min(r.right, el.closest('.table-wrap')!.getBoundingClientRect().right);
          const hit = document.elementFromPoint((r.left + end) / 2, r.top + r.height / 2);
          return { ring: r.left - outset, day, hits: hit !== null && el.contains(hit) };
        });
        expect(shown.ring, 'the focus ring clears the day column').toBeGreaterThanOrEqual(
          shown.day - 0.5
        );
        expect(shown.hits, 'the link is on top at its visible centre').toBe(true);
      });
  });

  // On a wider window the same grid fits: the frame is as wide as its content,
  // not the window, and nothing scrolls.
  test.describe('at 2560px', () => {
    test.use({ viewport: { width: 2560, height: 1000 } });

    test('the frame fits its content, short of the window', async ({ page, api }, testInfo) => {
      test.skip(testInfo.project.name !== 'desktop', 'wide view is a desktop layout');
      await openPlan(page, api, parallel);
      const normalWidth = await frameWidth(page);
      expect(normalWidth).toBeCloseTo(84 * 16, 0);

      await toggle(page).click();
      await expect(toggle(page)).toHaveAttribute('aria-pressed', 'true');
      await expect(page.locator('table.wide')).toBeVisible();
      if (shots) await page.screenshot({ path: `${shots}/wide-2560.png`, fullPage: true });

      const wideWidth = await frameWidth(page);
      const innerWidth = await page.evaluate(() => window.innerWidth);
      expect(wideWidth, 'wider than 84rem').toBeGreaterThan(normalWidth + 1);
      expect(wideWidth, 'fits its content, short of the window').toBeLessThan(innerWidth - 64);
      const wrap = await wrapScroll(page);
      expect(wrap.scroll, 'the grid does not scroll').toBeLessThanOrEqual(wrap.client);
      expect(await pageScrolls(page), 'the page does not scroll sideways').toBe(false);
      for (const { text, lines } of await chipLines(page))
        expect(lines, `"${text}" on one line`).toBe(1);
      // Centred.
      const box = await page.locator('.frame').evaluate((el) => el.getBoundingClientRect());
      expect(Math.abs(box.left - (innerWidth - box.right))).toBeLessThan(2);
    });
  });

  test('phone: there is no Wide view button', async ({ page, api }, testInfo) => {
    test.skip(testInfo.project.name !== 'phone', 'the phone layout');
    await openPlan(page, api, parallel);
    await expect(page.getByTestId('planner-days')).toBeVisible();
    // Rendered, but not shown (nor in the accessibility tree).
    await expect(page.locator('.wide-view-toggle')).toHaveCount(1);
    await expect(page.locator('.wide-view-toggle')).toBeHidden();
    await expect(toggle(page)).toHaveCount(0);
  });
});
