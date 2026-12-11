// The planner grid's layout (DESIGN §7.4): a row per day of the holiday, a
// cell per meal slot, and a chip per mealtime in its date's row and its
// meal's slot. A meal's chips on consecutive rows form a run. Where the run's
// chips are alone in their cells on consecutive rows, they're drawn as one
// joined bar; a day the cell shares with another meal breaks the bar. Each
// row also lists its date's shopping trips, in time order.
import type { Schemas } from '#lib/api/client.js';
import type { Shortfall } from '#lib/engine/index.js';
import { awayEaters } from '#lib/model/away.js';
import { datesFrom } from '#lib/model/dates.js';
import { dietNotes, type DietNote } from '#lib/model/diet.js';
import { cooksOf, eatersOf, type Eater } from '#lib/model/eaters.js';
import { servings } from '#lib/model/meals.js';
import { MEAL_SLOTS, type MealSlot } from '#lib/model/slots.js';

type Meal = Schemas['Meal'];
type Mealtime = Schemas['Mealtime'];
type Trip = Schemas['ShoppingTrip'];

/** A chip's place in its run: `index` is 1-based; `length` 1 is a lone chip. */
export interface Run {
  readonly index: number;
  readonly length: number;
}

/**
 * A chip's place in its joined bar: one of a segment of a run's chips, each
 * alone in its cell, on consecutive rows. `none` is a chip drawn on its own.
 */
export type Join = 'none' | 'start' | 'middle' | 'end';

export interface Chip {
  readonly meal: Meal;
  readonly mealtime: Mealtime;
  readonly servings: number;
  /** Its place in the meal's consecutive days, for the "day 3 of 5" label. */
  readonly run: Run;
  /** How it's drawn: joined to the chips above and below, or not. */
  readonly join: Join;
  /** How many distinct ingredients the mealtime is short of, past or upcoming. */
  readonly shortCount: number;
  /** Its eaters who are away that day, in the holiday's order (DESIGN §7.4). */
  readonly away: readonly Schemas['Attendee'][];
  /** Its diet notes for the meal's recipe (DESIGN §2.3): notes, not warnings. */
  readonly diet: readonly DietNote<Schemas['Attendee']>[];
  /** Who's eating, in the holiday's attendee order; an ID that isn't an attendee is left out. */
  readonly eaters: readonly Eater[];
  /** Who's cooking (COOKS.md), in the holiday's attendee order; an ID that isn't an attendee is left out. */
  readonly cooks: readonly Eater[];
  /** Whether the mealtime is marked help yourself (COOKS.md). */
  readonly helpYourself: boolean;
}

export interface PlannerDay {
  /** A `LocalDate`. */
  readonly date: string;
  /** Per slot, in `MEAL_SLOTS` order; parallel meals sorted by time, then meal id. */
  readonly cells: Readonly<Record<MealSlot, readonly Chip[]>>;
  /** The trips on this date, in time order, then by id. */
  readonly trips: readonly Trip[];
}

export interface PlannerGrid {
  readonly days: readonly PlannerDay[];
  /**
   * Meals with a mealtime outside the holiday's dates, in the facts' order,
   * then trips outside them, in time order. A meal has `mealtimes`; a trip doesn't.
   */
  readonly outside: readonly (Meal | Trip)[];
}

type Facts = Pick<Schemas['HolidayFacts'], 'holiday' | 'attendees' | 'meals' | 'trips'> & {
  /** The plan's shortfalls; none if left out. */
  readonly shortfalls?: readonly Pick<Shortfall, 'mealtimeId' | 'ingredientId'>[];
  /** The catalogue's recipes by id, for diet notes; none if left out. */
  readonly recipes?: ReadonlyMap<string, Pick<Schemas['Recipe'], 'suitability'>>;
};

interface Placed {
  meal: Meal;
  mealtime: Mealtime;
  servings: number;
  run: Run;
  join: Join;
  shortCount: number;
  away: readonly Schemas['Attendee'][];
  diet: readonly DietNote<Schemas['Attendee']>[];
  eaters: readonly Eater[];
  cooks: readonly Eater[];
  helpYourself: boolean;
  row: number;
  /** Its cell's chips, itself included. */
  cell: readonly Chip[];
}

const tripsByTime = (a: Trip, b: Trip) => a.at.localeCompare(b.at) || a.id.localeCompare(b.id);

const byTimeThenId = (a: Chip, b: Chip) =>
  a.mealtime.at.localeCompare(b.mealtime.at) ||
  a.meal.id.localeCompare(b.meal.id) ||
  a.mealtime.id.localeCompare(b.mealtime.id);

/** Splits a meal's chips into runs of consecutive rows, and sets each chip's place. */
function markRuns(placed: Placed[]): void {
  placed.sort((a, b) => a.row - b.row || a.mealtime.at.localeCompare(b.mealtime.at));
  let start = 0;
  for (let n = 1; n <= placed.length; n++) {
    const prev = placed[n - 1];
    const here = placed[n];
    if (here && prev && here.row === prev.row + 1) continue;
    const length = n - start;
    for (let i = start; i < n; i++) {
      const chip = placed[i];
      if (chip) chip.run = { index: i - start + 1, length };
    }
    start = n;
  }
}

/** Joins a meal's chips, in row order, where each is alone in its cell on consecutive rows. */
function markJoins(placed: readonly Placed[]): void {
  const joins = (a: Placed | undefined, b: Placed | undefined) =>
    !!a && !!b && b.row === a.row + 1 && a.cell.length === 1 && b.cell.length === 1;
  placed.forEach((chip, n) => {
    const prev = joins(placed[n - 1], chip);
    const next = joins(chip, placed[n + 1]);
    chip.join = prev ? (next ? 'middle' : 'end') : next ? 'start' : 'none';
  });
}

/** Distinct short ingredients, by mealtime id. */
function shortCounts(shortfalls: Facts['shortfalls'] = []): Map<string, number> {
  const short = new Map<string, Set<string>>();
  for (const { mealtimeId, ingredientId } of shortfalls) {
    const ingredients = short.get(mealtimeId) ?? new Set<string>();
    ingredients.add(ingredientId);
    short.set(mealtimeId, ingredients);
  }
  return new Map([...short].map(([id, ingredients]) => [id, ingredients.size]));
}

export function plannerGrid({
  holiday,
  attendees,
  meals,
  trips,
  shortfalls,
  recipes
}: Facts): PlannerGrid {
  const short = shortCounts(shortfalls);
  const cells = new Map<string, { row: number; chips: Chip[] }>();
  const days = datesFrom(holiday.startDate, holiday.endDate).map((date, row) => {
    const cellsOfDay = Object.fromEntries(MEAL_SLOTS.map((slot) => [slot, [] as Chip[]]));
    for (const slot of MEAL_SLOTS)
      cells.set(`${date} ${slot}`, { row, chips: cellsOfDay[slot] ?? [] });
    return { date, cells: cellsOfDay as Record<MealSlot, Chip[]>, trips: [] as Trip[] };
  });

  const outside: (Meal | Trip)[] = [];
  const byMeal: Placed[][] = [];
  for (const meal of meals) {
    const recipe = meal.recipeId === null ? undefined : recipes?.get(meal.recipeId);
    const placed: Placed[] = [];
    let isOutside = false;
    for (const mealtime of meal.mealtimes) {
      const cell = cells.get(`${mealtime.at.slice(0, 10)} ${meal.slot}`);
      if (!cell) {
        isOutside = true;
        continue;
      }
      const chip: Placed = {
        meal,
        mealtime,
        servings: servings(mealtime, attendees),
        run: { index: 1, length: 1 },
        join: 'none',
        shortCount: short.get(mealtime.id) ?? 0,
        away: awayEaters(mealtime, attendees),
        diet: dietNotes(mealtime, attendees, recipe),
        eaters: eatersOf(mealtime, attendees),
        cooks: cooksOf(mealtime, attendees),
        helpYourself: mealtime.helpYourself,
        row: cell.row,
        cell: cell.chips
      };
      placed.push(chip);
      cell.chips.push(chip);
    }
    markRuns(placed);
    byMeal.push(placed);
    if (isOutside) outside.push(meal);
  }
  // Once every cell is filled, so a chip knows whether it's alone.
  for (const placed of byMeal) markJoins(placed);
  for (const { chips } of cells.values()) chips.sort(byTimeThenId);
  const daysByDate = new Map(days.map((day) => [day.date, day]));
  for (const trip of [...trips].sort(tripsByTime)) {
    const day = daysByDate.get(trip.at.slice(0, 10));
    if (day) day.trips.push(trip);
    else outside.push(trip);
  }
  return { days, outside };
}

/**
 * Each slot's column weight (WIDER_PLAN.md): the most chips any one day has in
 * its cell, and at least 1, so an empty slot still gets one chip's width.
 */
export function slotWeights({ days }: Pick<PlannerGrid, 'days'>): Record<MealSlot, number> {
  const weights = Object.fromEntries(MEAL_SLOTS.map((slot) => [slot, 1])) as Record<
    MealSlot,
    number
  >;
  for (const day of days)
    for (const slot of MEAL_SLOTS) weights[slot] = Math.max(weights[slot], day.cells[slot].length);
  return weights;
}
