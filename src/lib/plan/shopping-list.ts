// A trip's shopping list (DESIGN §7.4, Shopping mode): the plan's lines for
// the trip, grouped by shop section, with same-named ingredients side by side,
// and what's been recorded against each.
import type { Schemas } from '#lib/api/client.js';
import { compareIds } from '#lib/engine/events.js';
import {
  EPSILON,
  type Batch,
  type LocalDateTime,
  type ShoppingListLine
} from '#lib/engine/index.js';
import { formatDay } from '#lib/format/dates.js';
import { formatQuantity } from '#lib/format/quantity.js';
import { t } from '#lib/i18n/en.js';
import { SHOP_SECTIONS, type ShopSection } from '#lib/model/sections.js';
import { tripBatchStale } from './freshness.js';
import { staleForText, type LaterNeed } from './later-needs.js';

type Ingredient = Schemas['Ingredient'];
type Purchase = Schemas['Purchase'];

/**
 * - `unrecorded`: nothing got yet, on a planned trip
 * - `got`: got the list quantity, or more
 * - `short`: got some, but less than the list
 * - `extra`: got, with nothing on the list (an extra purchase)
 * - `notBought`: nothing got, on a done trip
 * - `notGetting`: marked not getting on this trip (a `notGetting` change),
 *   with less than the list got: none, or part; planned or done. Counts as
 *   done: not shared or left to buy
 * - `later`: not on this trip's list, but a later trip wants it (it can be
 *   bought ahead); not counted, shared or left to buy
 */
export type ShoppingListRowState =
  'unrecorded' | 'got' | 'short' | 'extra' | 'notBought' | 'notGetting' | 'later';

export interface ShoppingListRow {
  readonly ingredient: Ingredient;
  readonly line: ShoppingListLine;
  /**
   * The list quantity in the display format, with its unit: "0.33 kg". On a
   * `later` row, the later trips' total.
   */
  readonly quantity: string;
  readonly state: ShoppingListRowState;
  /**
   * What was got, "Got 2 of 4 can", "Not bought", "Not getting" or "Got 1 of 2
   * loaf · not getting the rest"; `null` while unrecorded or later.
   */
  readonly text: string | null;
  /**
   * On a `short` row, the amount still to get with its unit, "1 loaf";
   * otherwise `null`.
   */
  readonly left: string | null;
  /** On a `short` row, what was got so far: "Got 1 loaf already"; otherwise `null`. */
  readonly alreadyText: string | null;
  /** This trip's purchases of the ingredient, in creation order (by UUIDv7). */
  readonly purchases: readonly Purchase[];
  /** What later trips want of the ingredient, in trip order; empty when none. */
  readonly later: readonly LaterNeed[];
  /**
   * On a planned trip, when mealtimes would eat some of this trip's own stock
   * of the ingredient past its keep time: "3 head is for Wed–Fri, past its 3
   * days". Otherwise `null`.
   */
  readonly stale: string | null;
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
  /**
   * What later trips want, from `laterNeeds`. Attached to rows, and those not
   * on this list become `later` rows. Ignored on a done trip.
   */
  readonly later?: ReadonlyMap<string, readonly LaterNeed[]>;
  /** The sections this trip covers; `later` rows only come from these. Default: all. */
  readonly sections?: readonly ShopSection[];
  /** This trip's time, for the days a `stale` text names. */
  readonly at?: LocalDateTime;
  /** `plan.batches`: a planned trip's rows get `stale` from this trip's batch. */
  readonly batches?: ReadonlyMap<string, readonly Batch[]>;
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
  const below = line.listQuantity - line.recordedQuantity > EPSILON;
  if (line.notGetting && below) return 'notGetting';
  if (line.recordedQuantity <= EPSILON) return status === 'done' ? 'notBought' : 'unrecorded';
  if (line.listQuantity <= EPSILON) return 'extra';
  return below ? 'short' : 'got';
}

function rowText(state: ShoppingListRowState, line: ShoppingListLine, unit: string): string | null {
  const quantity = formatQuantity(line.listQuantity);
  const recorded = formatQuantity(line.recordedQuantity);
  switch (state) {
    case 'unrecorded':
      return null;
    case 'notBought':
      return t('purchase.notBought');
    case 'notGetting':
      return line.recordedQuantity <= EPSILON
        ? t('purchase.notGetting')
        : t('purchase.gotNotGettingRest', { recorded, quantity, unit });
    case 'later':
      return null;
    case 'extra':
      return t('purchase.gotExtra', { quantity: recorded, unit });
    case 'short':
      return t('purchase.gotShort', { recorded, quantity, unit });
    case 'got':
      return t('purchase.got', { quantity: recorded, unit });
  }
}

const quantityText = (quantity: number, unit: string) =>
  t('trip.quantity', { quantity: formatQuantity(quantity), unit });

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
 * trip, with no purchases. With `options.later` on a planned trip, rows get
 * their later needs, and an ingredient only later trips want gets a `later`
 * row when the trip covers its section. With `options.at` and
 * `options.batches` on a planned trip, rows of an ingredient with a keep time
 * get `stale` from this trip's batch.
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
  const later: ReadonlyMap<string, readonly LaterNeed[]> =
    (status === 'planned' ? options?.later : undefined) ?? new Map();
  const covered = new Set(options?.sections ?? SHOP_SECTIONS);
  const staleText = (ingredient: Ingredient): string | null => {
    const { keepsDays } = ingredient;
    if (status !== 'planned' || !options?.at || keepsDays === undefined) return null;
    const stale = tripBatchStale(options.batches?.get(ingredient.id), options.tripId);
    return stale ? staleForText(options.at, stale, ingredient.unit, keepsDays) : null;
  };
  const sections = new Map<ShopSection, ShoppingListRow[]>();
  const add = (row: ShoppingListRow) => {
    const rows = sections.get(row.ingredient.shopSection) ?? [];
    rows.push(row);
    sections.set(row.ingredient.shopSection, rows);
  };
  const listed = new Set<string>();
  for (const line of lines) {
    const ingredient = byId.get(line.ingredientId);
    if (!ingredient) continue;
    listed.add(ingredient.id);
    const state = rowState(line, status);
    add({
      ingredient,
      line,
      quantity: quantityText(line.listQuantity, ingredient.unit),
      state,
      text: rowText(state, line, ingredient.unit),
      left:
        state === 'short'
          ? quantityText(line.listQuantity - line.recordedQuantity, ingredient.unit)
          : null,
      alreadyText:
        state === 'short'
          ? t('purchase.gotAlready', {
              quantity: formatQuantity(line.recordedQuantity),
              unit: ingredient.unit
            })
          : null,
      purchases: purchases.get(ingredient.id) ?? [],
      later: later.get(ingredient.id) ?? [],
      stale: staleText(ingredient)
    });
  }
  for (const [ingredientId, needs] of later) {
    const ingredient = byId.get(ingredientId);
    if (!ingredient || listed.has(ingredientId) || !covered.has(ingredient.shopSection)) continue;
    const total = needs.reduce((sum, need) => sum + need.quantity, 0);
    add({
      ingredient,
      line: { ingredientId, listQuantity: 0, recordedQuantity: 0 },
      quantity: quantityText(total, ingredient.unit),
      state: 'later',
      text: null,
      left: null,
      alreadyText: null,
      purchases: [],
      later: needs,
      stale: null
    });
  }
  return SHOP_SECTIONS.flatMap((section) => {
    const rows = sections.get(section);
    return rows ? [{ section, lines: rows.sort(compare) }] : [];
  });
}

/** How a trip page shows its list (DESIGN §7.4): the two selectors, and the lines got in this visit. */
export interface ArrangeOptions {
  /** **All** (`true`) or **To get** (`false`). */
  readonly showGot: boolean;
  /** **Sections** (`true`) or **A–Z** (`false`). */
  readonly bySection: boolean;
  /** Ingredient IDs got in this visit: with **To get**, still shown, in place. */
  readonly keep: ReadonlySet<string>;
  /**
   * Whether **All** moves got and extra rows to the end (the default). A done
   * trip passes `false`, so its rows keep their order.
   */
  readonly sink?: boolean;
  /**
   * Find by letter: when set, only lines with a word starting with this
   * letter (`nameInitials`), after the rest of the view, kept lines included.
   */
  readonly letter?: string | null;
}

/**
 * A group the trip page draws. `section` is `null` for the one A–Z group;
 * each row's own section is `row.ingredient.shopSection`.
 */
export interface ArrangedGroup {
  readonly section: ShopSection | null;
  readonly lines: readonly ShoppingListRow[];
}

/** Where a name's words split: whitespace, hyphens and slashes. */
const WORD_BREAK = /[\s\-/]+/u;
/** Combining marks, left by NFD after the letter they accent. */
const COMBINING_MARKS = /\p{M}/gu;

/**
 * The letters find by letter matches a name by: the first letter of each
 * word, split on whitespace, hyphens and slashes, with accents dropped
 * ("Éclair" gives E) and upper-cased. A word starting with anything but a
 * letter A–Z after that gives none. Each letter is given once, in the order
 * its first word comes: "Cherry cheddar bites" gives C, B.
 */
export function nameInitials(name: string): string[] {
  const letters = new Set<string>();
  for (const word of name.split(WORD_BREAK)) {
    const first = wordInitial(word);
    if (first !== null) letters.add(first);
  }
  return [...letters];
}

/** A word's letter for `nameInitials`, or `null` when it starts with anything but A–Z. */
function wordInitial(word: string): string | null {
  const first = word.normalize('NFD').replace(COMBINING_MARKS, '').charAt(0).toUpperCase();
  return /^[A-Z]$/u.test(first) ? first : null;
}

/** A piece of a name, as typed; `match` when it's a word starting with the letter. */
export interface NamePart {
  readonly text: string;
  readonly match: boolean;
}

/**
 * A name in pieces for find by letter to underline: each word starting with
 * `letter` (by `nameInitials`'s rules) is a `match` part, and the text between
 * them, separators included, is kept verbatim in parts between. The parts
 * join back to `name`. Without a letter, the name is one part; an empty name
 * gives none.
 */
export function nameParts(name: string, letter: string | null): NamePart[] {
  if (name === '') return [];
  if (letter === null) return [{ text: name, match: false }];
  const parts: NamePart[] = [];
  let rest = '';
  // Splitting on a captured break keeps the separators, at the odd indexes.
  name.split(new RegExp(`(${WORD_BREAK.source})`, 'u')).forEach((piece, index) => {
    if (index % 2 === 0 && piece !== '' && wordInitial(piece) === letter) {
      if (rest !== '') parts.push({ text: rest, match: false });
      parts.push({ text: piece, match: true });
      rest = '';
    } else {
      rest += piece;
    }
  });
  if (rest !== '') parts.push({ text: rest, match: false });
  return parts;
}

const hasInitial = (row: ShoppingListRow, letter: string) =>
  nameInitials(row.ingredient.name).includes(letter);

/**
 * The letters find by letter offers for an arrangement: every line's
 * `nameInitials`, sorted and unique. The trip page passes its arrangement
 * without a letter, so a letter is offered only when it would show something.
 */
export function offeredLetters(arranged: readonly ArrangedGroup[]): string[] {
  const letters = new Set(
    arranged.flatMap((group) => group.lines.flatMap((row) => nameInitials(row.ingredient.name)))
  );
  return [...letters].sort(byCode);
}

/** Got, extra and not-getting rows: hidden by **To get**, and sunk to the end by **All**. */
const isDone = (row: ShoppingListRow) =>
  row.state === 'got' || row.state === 'extra' || row.state === 'notGetting';

/**
 * Turns `shoppingListGroups` into what the trip page draws. **To get** hides
 * got, extra and not-getting rows, except those in `keep`, which stay where
 * they were. **All** keeps every row, with got, extra and not-getting rows
 * moved to the end of their group, in order; with `sink: false`, in their
 * own order. **A–Z** gives one group of every row, by name (`compare`).
 * With `letter`, only rows with a word starting with it are left. Groups
 * left empty are dropped, so nothing left gives `[]`.
 */
export function arrangeRows(
  groups: readonly ShoppingListGroup[],
  { showGot, bySection, keep, sink = true, letter = null }: ArrangeOptions
): ArrangedGroup[] {
  const arrange = (rows: readonly ShoppingListRow[]): ShoppingListRow[] =>
    letter === null ? view(rows) : view(rows).filter((row) => hasInitial(row, letter));
  const view = (rows: readonly ShoppingListRow[]): ShoppingListRow[] => {
    if (!showGot) return rows.filter((row) => !isDone(row) || keep.has(row.ingredient.id));
    if (!sink) return [...rows];
    return [...rows.filter((row) => !isDone(row)), ...rows.filter(isDone)];
  };
  const arranged: ArrangedGroup[] = bySection
    ? groups.map((group) => ({ section: group.section, lines: arrange(group.lines) }))
    : [{ section: null, lines: arrange(groups.flatMap((group) => group.lines).sort(compare)) }];
  return arranged.filter((group) => group.lines.length > 0);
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
    case 'notGetting':
    case 'later':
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
 * sections. Got, extra, not-bought and not-getting lines are left out.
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
