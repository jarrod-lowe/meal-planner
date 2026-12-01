// The derived plan (DESIGN §7.3): the engine run on the open holiday's facts,
// the catalogue and holiday-local now. It re-derives whenever any of them
// changes, optimistic writes included.
import { plan as runEngine, type LocalDateTime, type Plan } from '#lib/engine/index.js';
import { engineCatalogue, engineFacts } from '#lib/engine/inputs.js';
import { catalogue as appCatalogue, type CatalogueStore } from './catalogue.svelte.js';
import { holiday as appHoliday, type HolidayStore } from './holiday.svelte.js';
import { now as appNow } from './now.svelte.js';

export interface PlanStoreOptions {
  readonly holiday: HolidayStore;
  readonly catalogue: CatalogueStore;
  readonly now: { readonly current: LocalDateTime | null };
}

export class PlanStore {
  readonly #options: PlanStoreOptions;

  /** The plan, or `null` until the holiday, the catalogue and now are all there. */
  readonly plan = $derived.by<Plan | null>(() => {
    const { holiday, catalogue, now } = this.#options;
    const facts = holiday.facts;
    const at = now.current;
    if (!facts || catalogue.status !== 'ready' || at === null) return null;
    return runEngine(engineFacts(facts), engineCatalogue(catalogue), at);
  });

  constructor(options: PlanStoreOptions) {
    this.#options = options;
  }
}

/** The open holiday's plan. */
export const planStore = new PlanStore({
  holiday: appHoliday,
  catalogue: appCatalogue,
  now: appNow
});
