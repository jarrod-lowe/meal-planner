// What later shopping trips will buy (BUY_AHEAD.md): shown on a planned trip so
// the shopper can buy ahead. Read from the plan's shopping lists; nothing here
// changes the plan.
import type { Schemas } from '#lib/api/client.js';
import { compareIds } from '#lib/engine/events.js';
import {
  EPSILON,
  addDays,
  dateOf,
  type LocalDate,
  type LocalDateTime,
  type Plan,
  type StockEntry
} from '#lib/engine/index.js';
import { formatDay } from '#lib/format/dates.js';
import { formatQuantity } from '#lib/format/quantity.js';
import { t } from '#lib/i18n/en.js';
import { pastKeepText, type TripStale } from './freshness.js';

type ShoppingTrip = Schemas['ShoppingTrip'];
type Ingredient = Pick<Schemas['Ingredient'], 'id' | 'shopSection' | 'keepsDays'>;

/** What one later trip still wants of an ingredient. */
export interface LaterNeed {
  readonly trip: ShoppingTrip;
  /** The later line's list quantity less what's recorded on it; over `EPSILON`. */
  readonly quantity: number;
  /** The ingredient's keep time, when it has one (and `laterNeeds` was given the ingredients). */
  readonly keepsDays?: number;
  /**
   * With `keepsDays`: the dates of the mealtimes in the later trip's window
   * (after it, up to the next trip covering the ingredient's section) that
   * take stock, in order.
   */
  readonly uses?: readonly LocalDate[];
}

/** By `at`, then id, as the engine orders trips (DESIGN §3.4). */
function compareTrips(a: ShoppingTrip, b: ShoppingTrip): number {
  return a.at !== b.at ? (a.at < b.at ? -1 : 1) : compareIds(a.id, b.id);
}

/**
 * The dates of the mealtimes that take stock in `trip`'s window: after its
 * entry in the ingredient's timeline, and before `next`, the next trip
 * covering the ingredient (mealtimes at `next.at` come after it).
 */
function windowUses(
  stock: readonly StockEntry[],
  trip: ShoppingTrip,
  next: ShoppingTrip | undefined
): LocalDate[] {
  const start = stock.findIndex(
    (entry) => entry.source.type === 'trip' && entry.source.tripId === trip.id
  );
  const uses: LocalDate[] = [];
  if (start < 0) return uses;
  for (const entry of stock.slice(start + 1)) {
    if (next && entry.at >= next.at) break;
    if (entry.source.type === 'mealtime' && entry.delta < -EPSILON) uses.push(dateOf(entry.at));
  }
  return uses;
}

/**
 * By ingredient id, what the planned trips after `tripId` (by `at`, then id)
 * still want, in trip order. Done trips are left out. Empty for an unknown
 * trip. For `ingredients` with a keep time, each need also gets `keepsDays`
 * and its window's `uses`, from `plan.stock`.
 */
export function laterNeeds(
  plan: Pick<Plan, 'shoppingLists'> & Partial<Pick<Plan, 'stock'>>,
  trips: readonly ShoppingTrip[],
  tripId: string,
  ingredients: readonly Ingredient[] = []
): Map<string, LaterNeed[]> {
  const needs = new Map<string, LaterNeed[]>();
  const current = trips.find((trip) => trip.id === tripId);
  if (!current) return needs;
  const ordered = [...trips].sort(compareTrips);
  const keeping = new Map(
    ingredients.filter((item) => item.keepsDays !== undefined).map((item) => [item.id, item])
  );
  const later = ordered.filter(
    (trip) => trip.status === 'planned' && compareTrips(trip, current) > 0
  );
  for (const trip of later) {
    for (const line of plan.shoppingLists.get(trip.id) ?? []) {
      const quantity = line.listQuantity - line.recordedQuantity;
      if (quantity <= EPSILON) continue;
      const list = needs.get(line.ingredientId) ?? [];
      const ingredient = keeping.get(line.ingredientId);
      if (ingredient?.keepsDays === undefined) {
        list.push({ trip, quantity });
      } else {
        const next = ordered.find(
          (other) =>
            compareTrips(other, trip) > 0 && other.sections.includes(ingredient.shopSection)
        );
        const stock = plan.stock?.get(line.ingredientId) ?? [];
        list.push({
          trip,
          quantity,
          keepsDays: ingredient.keepsDays,
          uses: windowUses(stock, trip, next)
        });
      }
      needs.set(line.ingredientId, list);
    }
  }
  return needs;
}

/**
 * A later trip's day, from this trip's:
 * - `day`: "today", the weekday ("Tue") within 6 days, else the date
 *   ("Tue 24 Dec"), with non-breaking spaces so it wraps whole
 * - `distance`: "in 10 days" when 7 or more days off, else `null`; the UI
 *   shows it after the day, in the warning colour
 * - `far`: whether `distance` is set
 * - `days`: calendar days between the two dates
 */
export interface LaterDayLabel {
  readonly day: string;
  readonly distance: string | null;
  readonly far: boolean;
  readonly days: number;
}

const weekdayFormat = new Intl.DateTimeFormat('en-GB', { weekday: 'short', timeZone: 'UTC' });

const DAY_MS = 24 * 60 * 60 * 1000;

function utcDate(at: LocalDateTime): number {
  const [year = 0, month = 1, day = 1] = at.slice(0, 10).split('-').map(Number);
  return Date.UTC(year, month - 1, day);
}

// Non-breaking spaces, so a narrow line wraps before the date or distance,
// never inside it ("Mon 28 / Dec").
const unbroken = (text: string) => text.replace(/ /g, ' ');

/** Counted in calendar days, from the date parts of the two times. */
export function laterDayLabel(thisAt: LocalDateTime, laterAt: LocalDateTime): LaterDayLabel {
  const later = utcDate(laterAt);
  const days = Math.round((later - utcDate(thisAt)) / DAY_MS);
  if (days <= 0) return { day: t('later.today'), distance: null, far: false, days };
  if (days < 7) {
    return { day: weekdayFormat.format(new Date(later)), distance: null, far: false, days };
  }
  return {
    day: unbroken(formatDay(laterAt.slice(0, 10))),
    distance: unbroken(t('later.inDays', { count: days })),
    far: true,
    days
  };
}

/**
 * A later need's day label (`laterDayLabel`), with what it says about
 * freshness when the ingredient has a keep time (the buy-ahead cue):
 * - `distance` and `far` drop the 7-day "in N days" cue
 * - `off`: "would be past its 4 days" when stock bought on this trip would be
 *   off by one of the need's uses (dated on or after this trip's date plus
 *   `keepsDays` plus 1), else `null`
 * - `fresh`: then "Fresh if bought Tue 29 Dec or later": the last use's date
 *   less `keepsDays`
 */
export interface LaterNeedLabel extends LaterDayLabel {
  readonly off: string | null;
  readonly fresh: string | null;
}

export function laterNeedLabel(thisAt: LocalDateTime, need: LaterNeed): LaterNeedLabel {
  const label = laterDayLabel(thisAt, need.trip.at);
  const { keepsDays } = need;
  if (keepsDays === undefined) return { ...label, off: null, fresh: null };
  const kept = { ...label, distance: null, far: false };
  const last = need.uses?.at(-1);
  if (last === undefined) return { ...kept, off: null, fresh: null };
  const freshFrom = addDays(last, -keepsDays);
  if (freshFrom <= dateOf(thisAt)) return { ...kept, off: null, fresh: null };
  return {
    ...kept,
    off: t('freshness.wouldBe', { past: pastKeepText(keepsDays) }),
    fresh: t('freshness.freshIfBought', { day: unbroken(formatDay(freshFrom)) })
  };
}

const quantityText = (quantity: number, unit: string) =>
  t('trip.quantity', { quantity: formatQuantity(quantity), unit });

/** A date's label from this trip's time, as later trips' days are named. */
const dayOf = (thisAt: LocalDateTime, date: LocalDate) =>
  laterDayLabel(thisAt, `${date}T00:00`).day;

/**
 * On a line of this trip whose own stock would be eaten stale: "3 head is for
 * Wed–Fri, past its 3 days", or "for Wed" for one day.
 */
export function staleForText(
  thisAt: LocalDateTime,
  stale: TripStale,
  unit: string,
  keepsDays: number
): string {
  const first = dayOf(thisAt, stale.dates[0] ?? dateOf(thisAt));
  const last = dayOf(thisAt, stale.dates.at(-1) ?? dateOf(thisAt));
  return t('freshness.staleFor', {
    quantity: quantityText(stale.quantity, unit),
    days: first === last ? first : t('freshness.dayRange', { first, last }),
    past: pastKeepText(keepsDays)
  });
}

/** In the Got it sheet: "3 l would be past its 4 days by Thu", from its first stale day. */
export function staleByText(
  thisAt: LocalDateTime,
  stale: TripStale,
  unit: string,
  keepsDays: number
): string {
  return t('freshness.staleBy', {
    quantity: quantityText(stale.quantity, unit),
    past: pastKeepText(keepsDays),
    day: dayOf(thisAt, stale.dates[0] ?? dateOf(thisAt))
  });
}
