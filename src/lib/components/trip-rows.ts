// The trips list (PHASE_7 "Decisions", Trips list): a row per trip, in order,
// and where the Now marker goes.
import type { Schemas } from '#lib/api/client.js';
import type { LocalDateTime, ShoppingListLine } from '#lib/engine/index.js';
import { formatDay } from '#lib/format/dates.js';
import { t } from '#lib/i18n/en.js';
import { listSizeText, tripSectionsText } from '#lib/plan/shopping-list.js';
import { compareTrips } from '#lib/plan/upcoming-trips.js';

export interface TripRow {
  readonly trip: Schemas['ShoppingTrip'];
  /** The day and time: "Sat 2 Jan 10:00". */
  readonly at: string;
  /** "All sections", or "Bakery, Dairy". */
  readonly sections: string;
  /** "4 items", "1 item" or "Nothing to buy". */
  readonly size: string;
}

export interface TripRows {
  readonly rows: readonly TripRow[];
  /**
   * The index of the first row at or after now, where the Now marker goes
   * (`rows.length` if every trip is past); `null` without a now.
   */
  readonly nowIndex: number | null;
}

/** The trips by time, then name, then ID, with each one's text. */
export function tripRows(
  trips: readonly Schemas['ShoppingTrip'][],
  shoppingLists: ReadonlyMap<string, readonly ShoppingListLine[]>,
  now: LocalDateTime | null
): TripRows {
  const rows = [...trips].sort(compareTrips).map((trip) => ({
    trip,
    at: t('trip.at', { day: formatDay(trip.at.slice(0, 10)), time: trip.at.slice(11, 16) }),
    sections: tripSectionsText(trip.sections),
    size: listSizeText(shoppingLists.get(trip.id)?.length ?? 0)
  }));
  if (now === null) return { rows, nowIndex: null };
  const index = rows.findIndex((row) => row.trip.at >= now);
  return { rows, nowIndex: index === -1 ? rows.length : index };
}
