// The planner's wide view (WIDER_PLAN.md) as shared state: the plan page's
// toggle sets it, and the holiday layout reads it to widen the frame. It
// starts from this device's saved flag and saves each change.
import { readWideView, writeWideView, type WideViewStorage } from '#lib/wide-view.js';

export class WideViewStore {
  readonly #storage: WideViewStorage | null | undefined;
  #wide = $state(false);

  /** `storage` may be missing: wide view then lasts for the page's lifetime. */
  constructor(storage: WideViewStorage | null | undefined) {
    this.#storage = storage;
    this.#wide = readWideView(storage);
  }

  /** Whether wide view is on. Setting it saves it. */
  get wide(): boolean {
    return this.#wide;
  }

  set wide(wide: boolean) {
    this.#wide = wide;
    writeWideView(this.#storage, wide);
  }
}

// Reading `localStorage` can throw (a SecurityError), and it's missing outside
// a browser; either reads as none.
function browserStorage(): WideViewStorage | undefined {
  try {
    return globalThis.localStorage;
  } catch {
    return undefined;
  }
}

/** The app's wide view, kept in this device's `localStorage`. */
export const wideView = new WideViewStore(browserStorage());
