// The trip sheet's working copy (PHASE_7 "Decisions", Trip sheet): the
// defaults for a new trip, what a save sends, and the checks before saving.
import type { Schemas } from '#lib/api/client.js';
import type { LocalDateTime } from '#lib/engine/index.js';
import { t } from '#lib/i18n/en.js';
import { addDays, isLocalDate } from '#lib/model/dates.js';
import { SHOP_SECTIONS, type ShopSection } from '#lib/model/sections.js';
import { nameError, type NameError } from './names.js';

export interface TripDraft {
  name: string;
  /** `LocalDate`, or `""` while the date input is empty. */
  date: string;
  /** `HH:mm`, or `""` while the time input is empty. */
  time: string;
  /** The ticked sections, in any order. */
  sections: ShopSection[];
  /**
   * Not edited in the sheet: the stored trip's, so editing a finished trip
   * doesn't reopen it, and `planned` for a new one (PHASE_8 "Decisions").
   */
  status: Schemas['ShoppingTrip']['status'];
}

export type TripFields = Omit<Schemas['TripInput'], 'version'>;

export interface TripErrors {
  name?: NameError;
  date?: 'dateRequired';
  time?: 'timeRequired';
  sections?: 'sectionsRequired';
}

const isTime = (value: string) => /^([01]\d|2[0-3]):[0-5]\d$/u.test(value);

/** Whether `value` is a real `LocalDateTime`, `"YYYY-MM-DDTHH:mm"`. */
function isLocalDateTime(value: string): boolean {
  return (
    value.length === 16 &&
    value[10] === 'T' &&
    isLocalDate(value.slice(0, 10)) &&
    isTime(value.slice(11))
  );
}

const pad = (value: number) => String(value).padStart(2, '0');

/** The next whole hour after `now`: 09:41 gives 10:00, and 10:00 gives 11:00. */
export function nextWholeHour(now: LocalDateTime): LocalDateTime {
  const hour = Number(now.slice(11, 13)) + 1;
  const day = now.slice(0, 10);
  return hour === 24 ? `${addDays(day, 1)}T00:00` : `${day}T${pad(hour)}:00`;
}

/**
 * The sections named in `?sections=` (comma-separated), in `SHOP_SECTIONS`
 * order, ignoring unknown ones; every section when none is known.
 */
function linkedSections(sections: string | null | undefined): ShopSection[] {
  const named = new Set((sections ?? '').split(','));
  const known = SHOP_SECTIONS.filter((section) => named.has(section));
  return known.length > 0 ? known : [...SHOP_SECTIONS];
}

/**
 * A new trip: "Shopping trip", covering every section (or those `?sections=`
 * names), at `at` (from `?new=`) if it's a real `LocalDateTime`, or else at
 * the next whole hour after `now` (holiday-local, taken when the sheet opens).
 */
export function newTripDraft(
  now: LocalDateTime,
  at?: string | null,
  sections?: string | null
): TripDraft {
  const when = at && isLocalDateTime(at) ? at : nextWholeHour(now);
  return {
    name: t('trips.sheet.defaultName'),
    date: when.slice(0, 10),
    time: when.slice(11, 16),
    sections: linkedSections(sections),
    status: 'planned'
  };
}

/** The working copy of a stored trip, for editing it. */
export function draftFromTrip(trip: Schemas['ShoppingTrip']): TripDraft {
  return {
    name: trip.name,
    date: trip.at.slice(0, 10),
    time: trip.at.slice(11, 16),
    sections: [...trip.sections],
    status: trip.status
  };
}

export function tripErrors(draft: TripDraft): TripErrors {
  const errors: TripErrors = {};
  const name = nameError(draft.name);
  if (name) errors.name = name;
  if (!isLocalDate(draft.date)) errors.date = 'dateRequired';
  if (!isTime(draft.time)) errors.time = 'timeRequired';
  if (draft.sections.length === 0) errors.sections = 'sectionsRequired';
  return errors;
}

export const hasErrors = (errors: TripErrors) => Object.keys(errors).length > 0;

/**
 * What a save sends, less the version: the sections in `SHOP_SECTIONS` order,
 * and the draft's status. Only for a draft without errors.
 */
export function tripFields(draft: TripDraft): TripFields {
  const ticked = new Set(draft.sections);
  return {
    name: draft.name.trim(),
    at: `${draft.date}T${draft.time}`,
    sections: SHOP_SECTIONS.filter((section) => ticked.has(section)),
    status: draft.status
  };
}

/**
 * The delete confirm's message. Deleting a trip doesn't delete its purchases
 * (§2.3), so it says how many will stop counting.
 */
export function tripDeleteMessage(purchases: number): string {
  if (purchases === 0) return t('trips.sheet.deleteMessage');
  if (purchases === 1) return t('trips.sheet.deleteMessageOnePurchase');
  return t('trips.sheet.deleteMessagePurchases', { count: purchases });
}

/** What the trip sheet opens for: a new trip (maybe at a time), or a stored one. */
export type TripSheetRequest =
  | { readonly mode: 'new'; readonly at?: string; readonly sections?: string }
  | { readonly mode: 'edit'; readonly tripId: string };
