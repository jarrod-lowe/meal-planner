// The stock view's rows (DESIGN §7.4, Stock): what's in stock now, or used
// from now on, grouped by shop section.
import type { Schemas } from '#lib/api/client.js';
import {
  EPSILON,
  dateOf,
  stockAt,
  type Batch,
  type LocalDate,
  type LocalDateTime,
  type Plan,
  type Shortfall
} from '#lib/engine/index.js';
import { SHOP_SECTIONS, type ShopSection } from '#lib/model/sections.js';
import { remainingAt } from './freshness.js';

type Ingredient = Schemas['Ingredient'];

/** Part of a row's stock now: all of what may be off, or what's good through one date. */
export type StockPart =
  | { readonly off: true; readonly quantity: number }
  | { readonly off: false; readonly goodThrough: LocalDate; readonly quantity: number };

export interface StockRow {
  readonly ingredient: Ingredient;
  /** `stockAt(now)`. */
  readonly balance: number;
  /** Nothing in stock now: `balance` is at most `EPSILON`. */
  readonly out: boolean;
  /** The first shortfall at or after `now`, if any. */
  readonly shortfall?: Shortfall;
  /**
   * Only for an ingredient with a keep time and stock now: what's left of its
   * batches now, the part that may be off first, then by good-through date.
   * Batches sharing a date are one part.
   */
  readonly parts?: readonly StockPart[];
  /** What may be off now (its batches are off from now's date or earlier), if any. */
  readonly stale?: number;
}

export interface StockGroup {
  readonly section: ShopSection;
  readonly rows: readonly StockRow[];
}

/** Text order that doesn't depend on the runtime's locale. */
const collator = new Intl.Collator('en', { sensitivity: 'base', numeric: true });
const byId = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

function compare(a: StockRow, b: StockRow): number {
  const x = a.ingredient;
  const y = b.ingredient;
  return (
    collator.compare(x.name, y.name) ||
    byId(x.name, y.name) ||
    collator.compare(x.unit, y.unit) ||
    byId(x.unit, y.unit) ||
    byId(x.id, y.id)
  );
}

/** An ingredient's batches now, as parts; empty when nothing is left of them. */
function partsAt(batches: readonly Batch[] | undefined, now: LocalDateTime): StockPart[] {
  const today = dateOf(now);
  let stale = 0;
  const fresh = new Map<LocalDate, number>();
  for (const { batch, quantity } of remainingAt(batches, now)) {
    if (batch.offFrom <= today) stale += quantity;
    else fresh.set(batch.goodThrough, (fresh.get(batch.goodThrough) ?? 0) + quantity);
  }
  const parts: StockPart[] = stale > EPSILON ? [{ off: true, quantity: stale }] : [];
  for (const goodThrough of [...fresh.keys()].sort()) {
    parts.push({ off: false, goodThrough, quantity: fresh.get(goodThrough) ?? 0 });
  }
  return parts;
}

/** The freshness fields of a row: none when the ingredient has no batches left now. */
function freshness(
  batches: readonly Batch[] | undefined,
  now: LocalDateTime
): Pick<StockRow, 'parts' | 'stale'> {
  const parts = partsAt(batches, now);
  if (parts.length === 0) return {};
  const [first] = parts;
  return first?.off ? { parts, stale: first.quantity } : { parts };
}

/**
 * Each ingredient with a balance now, or a mealtime at or after now, in
 * `SHOP_SECTIONS` order, then by name and unit. Ingredients the catalogue
 * doesn't have are left out.
 */
export function stockRows(
  plan: Pick<Plan, 'stock' | 'shortfalls' | 'batches'>,
  ingredients: readonly Ingredient[],
  now: LocalDateTime
): StockGroup[] {
  const byIngredient = new Map(ingredients.map((item) => [item.id, item]));
  const firstShort = new Map<string, Shortfall>();
  // Shortfalls are in time order, so the first one at or after `now` per
  // ingredient wins. Not `shortfall.past`: that is relative to the plan's own
  // now, which needn't be the time asked for.
  for (const shortfall of plan.shortfalls) {
    if (shortfall.at >= now && !firstShort.has(shortfall.ingredientId)) {
      firstShort.set(shortfall.ingredientId, shortfall);
    }
  }

  const sections = new Map<ShopSection, StockRow[]>();
  for (const [ingredientId, entries] of plan.stock) {
    const ingredient = byIngredient.get(ingredientId);
    if (!ingredient) continue;
    const balance = stockAt(plan, ingredientId, now);
    const upcomingUse = entries.some(
      (entry) => entry.source.type === 'mealtime' && entry.at >= now
    );
    const out = balance <= EPSILON;
    if (out && !upcomingUse) continue;
    const shortfall = firstShort.get(ingredientId);
    const row: StockRow = {
      ingredient,
      balance,
      out,
      ...(shortfall && { shortfall }),
      ...freshness(plan.batches.get(ingredientId), now)
    };
    const rows = sections.get(ingredient.shopSection) ?? [];
    rows.push(row);
    sections.set(ingredient.shopSection, rows);
  }

  return SHOP_SECTIONS.flatMap((section) => {
    const rows = sections.get(section);
    return rows ? [{ section, rows: rows.sort(compare) }] : [];
  });
}
