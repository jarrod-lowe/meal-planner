// Profiles a full plan of a holiday ten times DESIGN §3.7's size. Not part of
// `make test`, as timings vary between machines; run it with `pnpm bench`.
import { expect, test } from 'vitest';
import { plan } from './index.js';
import { LARGE_HOLIDAY_NOW, largeHoliday } from './test/large-holiday.js';

/** PHASE_9 open question 7, as the human decided: about 22 ms is accepted (DESIGN §3.7). */
const TARGET_MS = 30;

test('plans a holiday ten times the expected size in under 30 ms', async ({ bench }) => {
  const { facts, catalogue } = largeHoliday();
  // Every other ingredient keeps 1 to 5 days, so half of them get the batch walk.
  const keeping = {
    ...catalogue,
    ingredients: catalogue.ingredients.map((ingredient, i) =>
      i % 2 === 0 ? { ...ingredient, keepsDays: 1 + ((i / 2) % 5) } : ingredient
    )
  };
  const result = await bench(
    'plan: 1,000 mealtimes, 100 trips, 2,000 changes, 3,000 ingredients, half with keep times',
    () => {
      plan(facts, keeping, LARGE_HOLIDAY_NOW);
    }
  ).run();

  expect(result.latency.mean).toBeLessThan(TARGET_MS);
});
