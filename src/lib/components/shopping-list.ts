// A trip's shopping list (DESIGN §7.4, Shopping mode): the plan's lines for
// the trip, grouped by shop section, with same-named ingredients side by side.
import type { Schemas } from '#lib/api/client.js';
import type { ShoppingListLine } from '#lib/engine/index.js';
import { formatQuantity } from '#lib/format/quantity.js';
import { t } from '#lib/i18n/en.js';
import { SHOP_SECTIONS, type ShopSection } from '#lib/model/sections.js';

type Ingredient = Schemas['Ingredient'];

export interface ShoppingListRow {
  readonly ingredient: Ingredient;
  readonly line: ShoppingListLine;
  /** The list quantity in the display format, with its unit: "0.33 kg". */
  readonly quantity: string;
}

export interface ShoppingListGroup {
  readonly section: ShopSection;
  readonly lines: readonly ShoppingListRow[];
}

/** Text order that doesn't depend on the runtime's locale. */
const collator = new Intl.Collator('en', { sensitivity: 'base', numeric: true });
const byCode = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

function compare(a: ShoppingListRow, b: ShoppingListRow): number {
  const x = a.ingredient;
  const y = b.ingredient;
  return (
    collator.compare(x.name, y.name) ||
    byCode(x.name, y.name) ||
    collator.compare(x.unit, y.unit) ||
    byCode(x.unit, y.unit) ||
    byCode(x.id, y.id)
  );
}

/**
 * The lines in `SHOP_SECTIONS` order, then by name, unit and ID. Sections
 * with no lines, and lines whose ingredient the catalogue doesn't have, are
 * left out.
 */
export function shoppingListGroups(
  lines: readonly ShoppingListLine[],
  ingredients: readonly Ingredient[]
): ShoppingListGroup[] {
  const byId = new Map(ingredients.map((item) => [item.id, item]));
  const sections = new Map<ShopSection, ShoppingListRow[]>();
  for (const line of lines) {
    const ingredient = byId.get(line.ingredientId);
    if (!ingredient) continue;
    const quantity = t('trip.quantity', {
      quantity: formatQuantity(line.listQuantity),
      unit: ingredient.unit
    });
    const rows = sections.get(ingredient.shopSection) ?? [];
    rows.push({ ingredient, line, quantity });
    sections.set(ingredient.shopSection, rows);
  }
  return SHOP_SECTIONS.flatMap((section) => {
    const rows = sections.get(section);
    return rows ? [{ section, lines: rows.sort(compare) }] : [];
  });
}

/** "All sections" for a trip that covers every one, or the names in `SHOP_SECTIONS` order. */
export function tripSectionsText(sections: readonly ShopSection[]): string {
  const covered = new Set(sections);
  if (SHOP_SECTIONS.every((section) => covered.has(section))) return t('trip.allSections');
  return SHOP_SECTIONS.filter((section) => covered.has(section))
    .map((section) => t(`shopSections.${section}`))
    .join(t('trip.sectionSeparator'));
}

/** A trip's list size, from its line count: "4 items", "1 item" or "Nothing to buy". */
export function listSizeText(count: number): string {
  if (count === 0) return t('trip.nothingToBuy');
  if (count === 1) return t('trip.oneItem');
  return t('trip.itemCount', { count });
}
