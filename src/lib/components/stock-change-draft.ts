// The stock-change sheet's working copy (DESIGN §7.4, Stock): what it saves,
// and the checks before saving.
import type { Schemas } from '#lib/api/client.js';
import { compareIds } from '#lib/engine/events.js';
import type { LocalDateTime, StockEntry } from '#lib/engine/index.js';
import { isLocalDate } from '#lib/model/dates.js';
import { maxNotesLength } from './recipe-draft.js';

export type StockChangeKind = Schemas['StockChangeKind'];

export interface StockChangeDraft {
  kind: StockChangeKind;
  ingredientId: string | null;
  /** `null` while the quantity input is empty. */
  quantity: number | null;
  /** `LocalDate`, or `""` while the date input is empty. */
  date: string;
  /** `HH:mm`, or `""` while the time input is empty. */
  time: string;
  note: string;
}

export type StockChangeFields = Omit<Schemas['ManualStockChangeInput'], 'version'>;

export interface StockChangeErrors {
  ingredient?: 'ingredientRequired';
  quantity?: 'quantityRequired' | 'quantityPositive';
  date?: 'dateRequired';
  time?: 'timeRequired';
  note?: 'noteTooLong';
}

/** A new change at `now` (holiday-local, taken when the sheet opens). */
export function newDraft(
  kind: StockChangeKind,
  now: LocalDateTime,
  ingredientId: string | null = null
): StockChangeDraft {
  return {
    kind,
    ingredientId,
    quantity: null,
    date: now.slice(0, 10),
    time: now.slice(11, 16),
    note: ''
  };
}

/** The working copy of a stored change, for editing it. */
export function draftFromChange(change: Schemas['ManualStockChange']): StockChangeDraft {
  return {
    kind: change.kind,
    ingredientId: change.ingredientId,
    quantity: change.quantity,
    date: change.at.slice(0, 10),
    time: change.at.slice(11, 16),
    note: change.note ?? ''
  };
}

const isTime = (value: string) => /^([01]\d|2[0-3]):[0-5]\d$/u.test(value);

/** The draft's time, if its date and time are both valid. */
export function draftAt(draft: StockChangeDraft): LocalDateTime | null {
  return isLocalDate(draft.date) && isTime(draft.time) ? `${draft.date}T${draft.time}` : null;
}

export function stockChangeErrors(draft: StockChangeDraft): StockChangeErrors {
  const errors: StockChangeErrors = {};
  if (draft.ingredientId === null) errors.ingredient = 'ingredientRequired';
  const { quantity } = draft;
  if (quantity === null || !Number.isFinite(quantity)) errors.quantity = 'quantityRequired';
  else if (quantity <= 0) errors.quantity = 'quantityPositive';
  if (!isLocalDate(draft.date)) errors.date = 'dateRequired';
  if (!isTime(draft.time)) errors.time = 'timeRequired';
  // The API counts characters (code points), not UTF-16 units.
  if ([...draft.note.trim()].length > maxNotesLength) errors.note = 'noteTooLong';
  return errors;
}

export const hasErrors = (errors: StockChangeErrors) => Object.keys(errors).length > 0;

/**
 * What a save sends, less the version. An empty note is sent as `""` (stored as
 * no note), so an edit clears it in the optimistic copy too. Only for a draft
 * without errors.
 */
export function stockChangeFields(draft: StockChangeDraft): StockChangeFields {
  return {
    kind: draft.kind,
    ingredientId: draft.ingredientId ?? '',
    quantity: draft.quantity ?? 0,
    at: `${draft.date}T${draft.time}`,
    note: draft.note.trim()
  };
}

/**
 * What the stock-change sheet opens for: a new change (maybe prefilled with an
 * ingredient, a quantity, a time and a note; the time defaults to now), or a
 * stored one.
 */
export type SheetRequest =
  | {
      readonly mode: StockChangeKind;
      readonly ingredientId?: string;
      readonly quantity?: number;
      readonly at?: LocalDateTime;
      readonly note?: string;
    }
  | { readonly mode: 'edit'; readonly changeId: string };

/**
 * What's in stock just before a manual change with id `changeId` at `at` would
 * take effect, from an ingredient's plan timeline (`plan.stock`). Events go in
 * the engine's order (`compareEvents`): at the same time, manual changes come
 * first, by id, then trips and mealtimes. When editing a change, pass a
 * timeline planned without it, since it moves the balances after it; its own
 * entry is skipped too.
 */
export function stockBefore(
  entries: readonly StockEntry[] | undefined,
  at: LocalDateTime,
  changeId: string
): number {
  let balance = 0;
  for (const entry of entries ?? []) {
    const { source } = entry;
    if (source.type === 'manual' && source.stockChangeId === changeId) continue;
    const before =
      entry.at < at ||
      (entry.at === at &&
        source.type === 'manual' &&
        compareIds(source.stockChangeId, changeId) < 0);
    if (!before) break;
    balance = entry.balance;
  }
  return balance;
}

/** A removal a link prefills the Remove sheet with (DESIGN §7.2, `?remove=`). */
export interface RemoveQuery {
  readonly ingredientId: string;
  readonly quantity?: number;
  readonly at?: LocalDateTime;
  readonly note?: string;
}

/** The stock route's query for `fields`: `remove=<id>&quantity=<n>&at=<LocalDateTime>&note=<text>`. */
export function removeQuery(fields: RemoveQuery): string {
  const params = new URLSearchParams({ remove: fields.ingredientId });
  if (fields.quantity !== undefined) params.set('quantity', String(fields.quantity));
  if (fields.at !== undefined) params.set('at', fields.at);
  if (fields.note !== undefined) params.set('note', fields.note);
  return params.toString();
}

/**
 * The removal a stock route's query asks for, or `null` without `remove`. A
 * quantity that isn't a positive number, a time that isn't a real
 * `LocalDateTime` and an empty note are left out, so the sheet uses its
 * defaults for them. Whether the ingredient exists is for the caller.
 */
export function removeFromQuery(params: Pick<URLSearchParams, 'get'>): RemoveQuery | null {
  const ingredientId = params.get('remove');
  if (!ingredientId) return null;
  const quantity = Number(params.get('quantity') ?? '');
  const at = params.get('at') ?? '';
  const note = params.get('note') ?? '';
  return {
    ingredientId,
    ...(params.get('quantity') && Number.isFinite(quantity) && quantity > 0 ? { quantity } : {}),
    ...(isLocalDate(at.slice(0, 10)) && at[10] === 'T' && isTime(at.slice(11)) ? { at } : {}),
    ...(note ? { note } : {})
  };
}
