// The trips list (PHASE_7 "Decisions", Trips list): a row per trip, in order,
// and where the Now marker goes.
import type { Schemas } from '#lib/api/client.js';
import type { LocalDateTime, ShoppingListLine } from '#lib/engine/index.js';
import { formatDay } from '#lib/format/dates.js';
import { t } from '#lib/i18n/en.js';
import {
  hasSomethingToBuy,
  listSizeText,
  shoppingListGroups,
  tripSectionsText,
  type ShoppingListGroup
} from '#lib/plan/shopping-list.js';
import { compareTrips } from '#lib/plan/upcoming-trips.js';

export interface TripRow {
  readonly trip: Schemas['ShoppingTrip'];
  /** The day and time: "Sat 2 Jan 10:00". */
  readonly at: string;
  /** "All sections", or "Bakery, Dairy". */
  readonly sections: string;
  /** "4 items", "1 item" or "Nothing to buy". */
  readonly size: string;
  /** The trip's name and time, "Big shop · Sat 2 Jan 10:00", for its share button. */
  readonly label: string;
  /** The trip's list, grouped as the trip page shows it. */
  readonly groups: readonly ShoppingListGroup[];
  /**
   * Whether the row offers its list to share or copy: a planned trip with
   * something left to buy (COPY_SHOPPING_LIST "When it shows").
   */
  readonly canShare: boolean;
}

export interface TripRows {
  readonly rows: readonly TripRow[];
  /**
   * The index of the first row at or after now, where the Now marker goes
   * (`rows.length` if every trip is past); `null` without a now.
   */
  readonly nowIndex: number | null;
}

/** What each trip's list is grouped with: the catalogue's ingredients and the holiday's stock changes. */
export interface TripRowsCatalogue {
  readonly ingredients: readonly Schemas['Ingredient'][];
  readonly stockChanges?: readonly Schemas['StockChange'][];
}

/**
 * The trips by time, then name, then ID, with each one's text. Without
 * `catalogue`, the lists have no groups and no row can share.
 */
export function tripRows(
  trips: readonly Schemas['ShoppingTrip'][],
  shoppingLists: ReadonlyMap<string, readonly ShoppingListLine[]>,
  now: LocalDateTime | null,
  catalogue: TripRowsCatalogue = { ingredients: [] }
): TripRows {
  const rows = [...trips].sort(compareTrips).map((trip): TripRow => {
    const lines = shoppingLists.get(trip.id) ?? [];
    const at = t('trip.at', { day: formatDay(trip.at.slice(0, 10)), time: trip.at.slice(11, 16) });
    const groups = shoppingListGroups(lines, catalogue.ingredients, {
      tripId: trip.id,
      status: trip.status,
      stockChanges: catalogue.stockChanges
    });
    return {
      trip,
      at,
      sections: tripSectionsText(trip.sections),
      size: listSizeText(lines.length),
      label: t('shopping.listHeader', { trip: trip.name, at }),
      groups,
      canShare: trip.status === 'planned' && hasSomethingToBuy(groups)
    };
  });
  if (now === null) return { rows, nowIndex: null };
  const index = rows.findIndex((row) => row.trip.at >= now);
  return { rows, nowIndex: index === -1 ? rows.length : index };
}
