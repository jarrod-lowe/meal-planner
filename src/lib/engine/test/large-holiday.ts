// A synthetic holiday ten times DESIGN §3.7's expected size, for the
// benchmark: 1,000 mealtimes, 100 trips, 2,000 stock changes and 3,000
// ingredients over 100 days. It's the same every time.
import type { MealSlot } from '#lib/model/slots.js';
import { SHOP_SECTIONS } from '#lib/model/sections.js';
import { factsBuilder } from './facts-builder.js';

const DAYS = 100;
const START = Date.UTC(2027, 0, 1);

/** The holiday's `n`th day (from 0), as `YYYY-MM-DD`. */
const day = (n: number) => new Date(START + n * 86_400_000).toISOString().slice(0, 10);

/** The first planned trip's day: trips before it are done and in the past. */
const NOW_DAY = 30;
export const LARGE_HOLIDAY_NOW = `${day(NOW_DAY)}T00:00`;

/** Ten meals a day: every slot twice, as for two groups eating apart. */
const MEALS: [MealSlot, string][] = [
  ['breakfast', '08:00'],
  ['lunch', '12:30'],
  ['snacks', '15:00'],
  ['dinner', '18:30'],
  ['other', '12:00']
];

/** A small seeded generator (mulberry32), so the holiday is fixed. */
function random(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 2 ** 32;
  };
}

export function largeHoliday() {
  const next = random(2027);
  const int = (max: number) => Math.floor(next() * max);

  const b = factsBuilder({ startDate: day(0), endDate: day(DAYS - 1) });
  const attendees = b.attendees(...Array.from({ length: 10 }, (_, i) => `Attendee ${i}`));
  const ingredients = Array.from({ length: 3000 }, (_, i) =>
    b.ingredient(`Ingredient ${i}`, 'g', SHOP_SECTIONS[i % SHOP_SECTIONS.length])
  );
  const recipes = Array.from({ length: 300 }, (_, i) =>
    b.recipe(
      `Recipe ${i}`,
      4,
      Array.from({ length: 8 }, () => [ingredients[int(3000)]!, 1 + int(500)])
    )
  );

  for (let d = 0; d < DAYS; d++) {
    for (const group of [0, 1]) {
      for (const [slot, time] of MEALS) {
        const eaters = attendees.slice(group * 5, group * 5 + 1 + int(5));
        b.meal({ slot, at: `${day(d)}T${time}`, recipe: recipes[int(300)]!, eaters });
      }
    }
  }

  // A trip each morning before breakfast. The first planned one covers every
  // section, so nothing after now runs short; the others cover a rotating
  // five of the sections.
  const trips = Array.from({ length: DAYS }, (_, d) => {
    const sections =
      d === NOW_DAY
        ? [...SHOP_SECTIONS]
        : Array.from({ length: 5 }, (_, k) => SHOP_SECTIONS[(d + 2 * k) % SHOP_SECTIONS.length]!);
    return b.trip(`Trip ${d}`, `${day(d)}T07:00`, sections, {
      status: d < NOW_DAY ? 'done' : 'planned'
    });
  });

  // 1,500 adds, and 300 removes each taking part of an add at the same time
  // (minted after it, so it sorts after it), so none takes more than there is.
  for (let i = 0; i < 1500; i++) {
    const ingredient = ingredients[(i * 2) % 3000]!;
    const at = `${day(int(DAYS))}T06:00`;
    const quantity = 100 + int(1000);
    b.add(ingredient, quantity, at);
    if (i < 300) b.remove(ingredient, 1 + int(quantity - 1), at);
  }
  for (let i = 0; i < 200; i++) {
    b.purchase(trips[int(NOW_DAY)]!.id, ingredients[int(3000)]!, 1 + int(1000));
  }

  return b.build();
}
