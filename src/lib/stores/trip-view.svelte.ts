// The shopping trip view (TRIP_VIEW.md) as shared state: the trip page's
// selectors set it and read it to arrange the lines. It starts from this
// device's saved choice and saves each change.
import { readTripView, writeTripView, type TripViewStorage } from '#lib/trip-view.js';

export class TripViewStore {
  readonly #storage: TripViewStorage | null | undefined;
  #showGot = $state(false);
  #bySection = $state(true);

  /** `storage` may be missing: the view then lasts for the page's lifetime. */
  constructor(storage: TripViewStorage | null | undefined) {
    this.#storage = storage;
    const view = readTripView(storage);
    this.#showGot = view.showGot;
    this.#bySection = view.bySection;
  }

  /** Whether got lines show too (**All**). Setting it saves it. */
  get showGot(): boolean {
    return this.#showGot;
  }

  set showGot(showGot: boolean) {
    this.#showGot = showGot;
    this.#save();
  }

  /** Whether lines group by section (**Sections**), not A–Z. Setting it saves it. */
  get bySection(): boolean {
    return this.#bySection;
  }

  set bySection(bySection: boolean) {
    this.#bySection = bySection;
    this.#save();
  }

  #save(): void {
    writeTripView(this.#storage, { showGot: this.#showGot, bySection: this.#bySection });
  }
}

// Reading `localStorage` can throw (a SecurityError), and it's missing outside
// a browser; either reads as none.
function browserStorage(): TripViewStorage | undefined {
  try {
    return globalThis.localStorage;
  } catch {
    return undefined;
  }
}

/** The app's trip view, kept in this device's `localStorage`. */
export const tripView = new TripViewStore(browserStorage());
