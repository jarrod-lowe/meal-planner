// The stock view's rows (DESIGN §7.4, Stock): what's in stock now, or used
// from now on, grouped by shop section.
import type { Schemas } from '#lib/api/client.js';
import {
  EPSILON,
  stockAt,
  type LocalDateTime,
  type Plan,
  type Shortfall
} from '#lib/engine/index.js';
import { SHOP_SECTIONS, type ShopSection } from '#lib/model/sections.js';

type Ingredient = Schemas['Ingredient'];

export interface StockRow {
  readonly ingredient: Ingredient;
  /** `stockAt(now)`. */
  readonly balance: number;
  /** Nothing in stock now: `balance` is at most `EPSILON`. */
  readonly out: boolean;
  /** The first shortfall at or after `now`, if any. */
  readonly shortfall?: Shortfall;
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

/**
 * Each ingredient with a balance now, or a mealtime at or after now, in
 * `SHOP_SECTIONS` order, then by name and unit. Ingredients the catalogue
 * doesn't have are left out.
 */
export function stockRows(
  plan: Pick<Plan, 'stock' | 'shortfalls'>,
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
    const row: StockRow = shortfall
      ? { ingredient, balance, out, shortfall }
      : { ingredient, balance, out };
    const rows = sections.get(ingredient.shopSection) ?? [];
    rows.push(row);
    sections.set(ingredient.shopSection, rows);
  }

  return SHOP_SECTIONS.flatMap((section) => {
    const rows = sections.get(section);
    return rows ? [{ section, rows: rows.sort(compare) }] : [];
  });
}
