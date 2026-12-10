// A trip's shopping list (DESIGN §7.4, Shopping mode): the plan's lines for
// the trip, grouped by shop section, with same-named ingredients side by side,
// and what's been recorded against each.
import type { Schemas } from '#lib/api/client.js';
import { compareIds } from '#lib/engine/events.js';
import { EPSILON, type ShoppingListLine } from '#lib/engine/index.js';
import { formatDay } from '#lib/format/dates.js';
import { formatQuantity } from '#lib/format/quantity.js';
import { t } from '#lib/i18n/en.js';
import { SHOP_SECTIONS, type ShopSection } from '#lib/model/sections.js';

type Ingredient = Schemas['Ingredient'];
type Purchase = Schemas['Purchase'];

/**
 * - `unrecorded`: nothing got yet, on a planned trip
 * - `got`: got the list quantity, or more
 * - `short`: got some, but less than the list
 * - `extra`: got, with nothing on the list (an extra purchase)
 * - `notBought`: nothing got, on a done trip
 */
export type ShoppingListRowState = 'unrecorded' | 'got' | 'short' | 'extra' | 'notBought';

export interface ShoppingListRow {
  readonly ingredient: Ingredient;
  readonly line: ShoppingListLine;
  /** The list quantity in the display format, with its unit: "0.33 kg". */
  readonly quantity: string;
  readonly state: ShoppingListRowState;
  /** What was got, "Got 2 of 4 can", or "Not bought"; `null` while unrecorded. */
  readonly text: string | null;
  /** This trip's purchases of the ingredient, in creation order (by UUIDv7). */
  readonly purchases: readonly Purchase[];
}

export interface ShoppingListGroup {
  readonly section: ShopSection;
  readonly lines: readonly ShoppingListRow[];
}

export interface ShoppingListOptions {
  readonly tripId: string;
  readonly status: Schemas['TripStatus'];
  /** The holiday's stock changes; this trip's purchases are picked from them. */
  readonly stockChanges?: readonly Schemas['StockChange'][];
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

function rowState(line: ShoppingListLine, status: Schemas['TripStatus']): ShoppingListRowState {
  if (line.recordedQuantity <= EPSILON) return status === 'done' ? 'notBought' : 'unrecorded';
  if (line.listQuantity <= EPSILON) return 'extra';
  return line.listQuantity - line.recordedQuantity > EPSILON ? 'short' : 'got';
}

function rowText(state: ShoppingListRowState, line: ShoppingListLine, unit: string): string | null {
  const quantity = formatQuantity(line.listQuantity);
  const recorded = formatQuantity(line.recordedQuantity);
  switch (state) {
    case 'unrecorded':
      return null;
    case 'notBought':
      return t('purchase.notBought');
    case 'extra':
      return t('purchase.gotExtra', { quantity: recorded, unit });
    case 'short':
      return t('purchase.gotShort', { recorded, quantity, unit });
    case 'got':
      return t('purchase.got', { quantity: recorded, unit });
  }
}

/** This trip's purchases, by ingredient, each in creation order. */
function purchasesByIngredient(
  tripId: string,
  stockChanges: readonly Schemas['StockChange'][]
): Map<string, Purchase[]> {
  const byIngredient = new Map<string, Purchase[]>();
  for (const change of stockChanges) {
    if (change.kind !== 'purchase' || change.tripId !== tripId) continue;
    const list = byIngredient.get(change.ingredientId) ?? [];
    list.push(change);
    byIngredient.set(change.ingredientId, list);
  }
  for (const list of byIngredient.values()) list.sort((a, b) => compareIds(a.id, b.id));
  return byIngredient;
}

/**
 * The lines in `SHOP_SECTIONS` order, then by name, unit and ID. Sections
 * with no lines, and lines whose ingredient the catalogue doesn't have, are
 * left out. Without `options`, every line reads as unrecorded on a planned
 * trip, with no purchases.
 */
export function shoppingListGroups(
  lines: readonly ShoppingListLine[],
  ingredients: readonly Ingredient[],
  options?: ShoppingListOptions
): ShoppingListGroup[] {
  const byId = new Map(ingredients.map((item) => [item.id, item]));
  const status = options?.status ?? 'planned';
  const purchases = options
    ? purchasesByIngredient(options.tripId, options.stockChanges ?? [])
    : new Map<string, Purchase[]>();
  const sections = new Map<ShopSection, ShoppingListRow[]>();
  for (const line of lines) {
    const ingredient = byId.get(line.ingredientId);
    if (!ingredient) continue;
    const quantity = t('trip.quantity', {
      quantity: formatQuantity(line.listQuantity),
      unit: ingredient.unit
    });
    const state = rowState(line, status);
    const rows = sections.get(ingredient.shopSection) ?? [];
    rows.push({
      ingredient,
      line,
      quantity,
      state,
      text: rowText(state, line, ingredient.unit),
      purchases: purchases.get(ingredient.id) ?? []
    });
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

/** What's left to buy on a row: the list quantity, the rest of a short line, or nothing. */
function leftToBuy(row: ShoppingListRow): number {
  switch (row.state) {
    case 'unrecorded':
      return row.line.listQuantity;
    case 'short':
      return row.line.listQuantity - row.line.recordedQuantity;
    case 'got':
    case 'extra':
    case 'notBought':
      return 0;
  }
}

/** Whether a trip's list, from `shoppingListGroups`, has an unrecorded or short line. */
export function hasSomethingToBuy(groups: readonly ShoppingListGroup[]): boolean {
  return groups.some((group) => group.lines.some((row) => leftToBuy(row) > EPSILON));
}

/**
 * A trip's list as plain text to send (COPY_SHOPPING_LIST "Format"): the
 * trip's name and time, a blank line, then each section with something left
 * to buy as a heading and its `- Milk, 2 l` lines, with a blank line between
 * sections. Got, extra and not-bought lines are left out.
 */
export function shoppingListText(
  trip: Pick<Schemas['ShoppingTrip'], 'name' | 'at'>,
  groups: readonly ShoppingListGroup[]
): string {
  const at = t('trip.at', { day: formatDay(trip.at.slice(0, 10)), time: trip.at.slice(11, 16) });
  const sections = groups.flatMap((group) => {
    const lines = group.lines.flatMap((row) => {
      const quantity = leftToBuy(row);
      if (quantity <= EPSILON) return [];
      return [
        t('shopping.listLine', {
          ingredient: row.ingredient.name,
          quantity: formatQuantity(quantity),
          unit: row.ingredient.unit
        })
      ];
    });
    return lines.length > 0 ? [[t(`shopSections.${group.section}`), ...lines].join('\n')] : [];
  });
  return [t('shopping.listHeader', { trip: trip.name, at }), ...sections].join('\n\n');
}
