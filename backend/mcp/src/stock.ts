// The stock tools (docs/design/MCP.md, "Tools"). The creates are each one
// stock-change create, `PUT /holidays/{holidayId}/stock-changes/{id}` with
// version 0 and a client-made ID, so a retry passing the returned `id` never
// writes twice. None of them finishes a trip; the shopper does that in the
// app. `get_stock_changes` lists the changes with their IDs, so
// `update_stock_change` (under the change's version, its kind and a
// purchase's trip fixed) and `delete_stock_change` can name one of any
// kind (docs/plans/MCP_TOOLS.md, question 5).
import type { ApiClient } from '#lib/api/core.js';
import { compareIds } from '#lib/engine/events.js';
import { t } from '#lib/i18n/en.js';
import type { components } from '#lib/api/types.js';
import { localNow } from '#lib/stores/local-now.js';
import type { Replay } from './api.js';
import { atArg, holidayIdProperty, noSuchTrip, type Clock } from './reads.js';
import { guarded, jsonResult, ToolFailure } from './results.js';
import type { InputSchema, Tool } from './tools.js';
import {
  createdResult,
  createOnce,
  creating,
  idArg,
  idProperty,
  near,
  noSuchIngredient,
  noteArg,
  onHoliday,
  quantityArg,
  updating,
  uuidArg,
  writing
} from './writes.js';

type StockChangeInput = components['schemas']['StockChangeInput'];
type StockChange = components['schemas']['StockChange'];
type Args = Readonly<Record<string, unknown>>;

const ingredientIdProperty = {
  type: 'string',
  description: 'The ingredient’s ID, from search_catalogue or get_shopping_list.'
} as const;

const quantityProperty = {
  type: 'number',
  exclusiveMinimum: 0,
  description: 'How much, in the ingredient’s unit.'
} as const;

const holidayIdArg = (args: Args) =>
  uuidArg(args, 'holidayId', 'a holiday’s ID from list_holidays');

/**
 * Fails with `noSuchIngredient` unless the catalogue's `ingredients` have
 * `ingredientId`. The API doesn't check references (DESIGN §5.2) and the
 * engine skips a change to an unknown ingredient, so the tools check here.
 */
function requireIngredient(
  ingredients: readonly { readonly id: string }[],
  ingredientId: string
): void {
  if (!ingredients.some((each) => each.id === ingredientId)) {
    throw new ToolFailure(noSuchIngredient(ingredientId));
  }
}

/**
 * Whether a stored stock change is the one sent: the same kind, ingredient
 * and quantity (within EPSILON), and a purchase's trip or a manual change's
 * time and note (an empty note is stored as none).
 */
export function sameChange(stored: StockChange, sent: StockChangeInput): boolean {
  // The tools don't send not getting yet: one matches only the same mark.
  if (stored.kind === 'notGetting' || sent.kind === 'notGetting') {
    return (
      stored.kind === 'notGetting' &&
      sent.kind === 'notGetting' &&
      stored.ingredientId === sent.ingredientId &&
      stored.tripId === sent.tripId
    );
  }
  if (
    stored.kind !== sent.kind ||
    stored.ingredientId !== sent.ingredientId ||
    !near(stored.quantity, sent.quantity)
  ) {
    return false;
  }
  if (sent.kind === 'purchase') return 'tripId' in stored && stored.tripId === sent.tripId;
  return 'at' in stored && stored.at === sent.at && (stored.note ?? '') === (sent.note ?? '');
}

/**
 * Creates the stock change `id` on the holiday: version 0, safe to retry. On
 * `already-exists` it reads the holiday and asks `same` whether what's stored
 * is the change sent (by default, `sameChange`). `alsoRetryWith` names values
 * a retry should pass alongside the ID when the outcome is unknown.
 */
const putChange = (
  api: ApiClient,
  holidayId: string,
  id: string,
  change: StockChangeInput,
  same: (stored: StockChange) => boolean = (stored) => sameChange(stored, change),
  alsoRetryWith: Readonly<Record<string, string>> = {}
) =>
  onHoliday(holidayId, () =>
    createOnce(
      id,
      () => api.put('/holidays/{holidayId}/stock-changes/{id}', { holidayId, id }, change),
      async () => {
        const { stockChanges } = await api.get('/holidays/{holidayId}', { holidayId });
        const stored = stockChanges.find((each) => each.id === id);
        return stored !== undefined && same(stored);
      },
      alsoRetryWith
    )
  );

/** `record_purchase`: something bought on a trip, planned or done. */
export function recordPurchase(replay: Replay): Tool {
  const inputSchema: InputSchema = {
    type: 'object',
    properties: {
      holidayId: holidayIdProperty,
      tripId: { type: 'string', description: 'The trip’s ID, from get_trips.' },
      ingredientId: ingredientIdProperty,
      quantity: quantityProperty,
      id: idProperty
    },
    required: ['holidayId', 'tripId', 'ingredientId', 'quantity'],
    additionalProperties: false
  };
  return {
    name: 'record_purchase',
    description:
      'Record that something was bought on a shopping trip, planned or done: it counts at the trip’s time and shows as got on the trip’s list. Each call records one more purchase. The trip must be one of the holiday’s, and the ingredient in the catalogue. Returns the purchase’s ID. It doesn’t finish the trip; the shopper does that in the app.',
    inputSchema,
    annotations: creating,
    run: (args, caller) =>
      writing(async () => {
        const holidayId = holidayIdArg(args);
        const tripId = uuidArg(args, 'tripId', 'a trip’s ID from get_trips');
        const ingredientId = uuidArg(args, 'ingredientId', 'an ingredient’s ID');
        const quantity = quantityArg(args, 'quantity');
        const id = idArg(args);
        const api = replay(caller.token);
        // The API doesn't check references (DESIGN §5.2), so check them here.
        const [{ trips }, { ingredients }] = await Promise.all([
          onHoliday(holidayId, () => api.get('/holidays/{holidayId}', { holidayId })),
          api.get('/catalogue')
        ]);
        if (!trips.some((trip) => trip.id === tripId)) throw new ToolFailure(noSuchTrip(tripId));
        requireIngredient(ingredients, ingredientId);
        const created = await putChange(api, holidayId, id, {
          kind: 'purchase',
          tripId,
          ingredientId,
          quantity,
          version: 0
        });
        return createdResult(created);
      })
  };
}

/** A manual stock change tool: `add_stock` or `consume_stock`. */
function manualChange(
  replay: Replay,
  clock: Clock,
  tool: { name: string; description: string; kind: 'add' | 'remove' }
): Tool {
  return {
    name: tool.name,
    description: tool.description,
    inputSchema: {
      type: 'object',
      properties: {
        holidayId: holidayIdProperty,
        ingredientId: ingredientIdProperty,
        quantity: quantityProperty,
        at: {
          type: 'string',
          description: 'When, holiday-local, as YYYY-MM-DDTHH:mm. Defaults to now.'
        },
        note: { type: 'string', description: 'Optional, such as "Brought from home".' },
        id: idProperty
      },
      required: ['holidayId', 'ingredientId', 'quantity'],
      additionalProperties: false
    },
    annotations: creating,
    run: (args, caller) =>
      writing(async () => {
        const holidayId = holidayIdArg(args);
        const ingredientId = uuidArg(args, 'ingredientId', 'an ingredient’s ID');
        const quantity = quantityArg(args, 'quantity');
        const given = args.at === undefined ? undefined : atArg(args.at);
        const note = noteArg(args);
        const id = idArg(args);
        const api = replay(caller.token);
        // The catalogue, to check the ingredient, alongside the holiday when
        // `at` defaults to now in its time zone.
        const [at, { ingredients }] = await Promise.all([
          given ??
            onHoliday(holidayId, () => api.get('/holidays/{holidayId}', { holidayId })).then(
              ({ holiday }) => localNow(clock(), holiday.timeZone)
            ),
          api.get('/catalogue')
        ]);
        requireIngredient(ingredients, ingredientId);
        const change: StockChangeInput = {
          kind: tool.kind,
          ingredientId,
          quantity,
          at,
          ...(note === undefined ? {} : { note }),
          version: 0
        };
        // A defaulted `at` is now, which moves between a call and its retry,
        // so a retry without `at` takes the stored change's time as the
        // original's, and answers with it.
        let storedAt: string | undefined;
        const created = await putChange(
          api,
          holidayId,
          id,
          change,
          (stored) => {
            if (given !== undefined) return sameChange(stored, change);
            if (!('at' in stored) || !sameChange(stored, { ...change, at: stored.at })) {
              return false;
            }
            storedAt = stored.at;
            return true;
          },
          { at }
        );
        return createdResult(created, { at: storedAt ?? at });
      })
  };
}

/** `add_stock`: food added to the holiday's stock by hand. */
export const addStock = (replay: Replay, clock: Clock): Tool =>
  manualChange(replay, clock, {
    name: 'add_stock',
    kind: 'add',
    description:
      'Add food to a holiday’s stock by hand, such as something brought from home, at a time (default: now). The ingredient must be in the catalogue. For something bought on a shopping trip, use record_purchase instead. Returns the stock change’s ID and its time.'
  });

/** `consume_stock`: food removed from the holiday's stock by hand. */
export const consumeStock = (replay: Replay, clock: Clock): Tool =>
  manualChange(replay, clock, {
    name: 'consume_stock',
    kind: 'remove',
    description:
      'Remove food from a holiday’s stock by hand, such as something eaten outside a planned meal, spoiled or given away, at a time (default: now). The ingredient must be in the catalogue. Planned meals use their ingredients already. Returns the stock change’s ID and its time.'
  });

type Schemas = components['schemas'];

/** Stock changes by time, holiday-local, so `null` (a trip that's gone) goes last. */
const byTime = (a: string | null, b: string | null) =>
  a === b ? 0 : a === null ? 1 : b === null ? -1 : a < b ? -1 : 1;

/** Whether a stock change is on a trip: a purchase or a not getting mark. */
const onTrip = (
  change: StockChange
): change is Extract<StockChange, { kind: 'purchase' | 'notGetting' }> =>
  change.kind === 'purchase' || change.kind === 'notGetting';

/**
 * A stock change as get_stock_changes shows it: its ID, kind, ingredient and
 * quantity with its unit, and a manual change's time and note, or a
 * purchase's or not getting mark's trip and the trip's time (`null` for a
 * trip that's gone). A mark has no quantity. Enough to make a manual change
 * or purchase again with add_stock, consume_stock or record_purchase.
 */
export function stockChangeView(
  change: StockChange,
  trips: ReadonlyMap<string, Schemas['ShoppingTrip']>,
  ingredients: ReadonlyMap<string, Schemas['Ingredient']>
) {
  const ingredient = ingredients.get(change.ingredientId);
  const common = {
    id: change.id,
    kind: change.kind,
    ingredientId: change.ingredientId,
    ingredient: ingredient?.name ?? t('overview.shortfalls.unknownIngredient'),
    // A not getting change has no quantity.
    ...('quantity' in change ? { quantity: change.quantity } : {}),
    unit: ingredient?.unit ?? ''
  };
  if (onTrip(change)) {
    const trip = trips.get(change.tripId);
    return { ...common, tripId: change.tripId, trip: trip?.name ?? null, at: trip?.at ?? null };
  }
  return { ...common, at: change.at, ...(change.note ? { note: change.note } : {}) };
}

/** When a stock change counts: a manual change's time, a trip's (`null` if it's gone). */
const changeAt = (change: StockChange, trips: ReadonlyMap<string, Schemas['ShoppingTrip']>) =>
  onTrip(change) ? (trips.get(change.tripId)?.at ?? null) : change.at;

/** The holiday's trips and the catalogue's ingredients, by ID. */
const lookups = (facts: Schemas['HolidayFacts'], catalogue: Schemas['Catalogue']) => ({
  trips: new Map(facts.trips.map((trip) => [trip.id, trip])),
  ingredients: new Map(catalogue.ingredients.map((item) => [item.id, item]))
});

/** `get_stock_changes`: the holiday's manual stock changes, purchases and not getting marks, by time. */
export function getStockChanges(replay: Replay): Tool {
  return {
    name: 'get_stock_changes',
    description:
      'List a holiday’s stock changes by time: food added (kind add) or removed (remove) by hand, purchases recorded on shopping trips (purchase), and the shopper’s marks that an ingredient won’t be got, or got any further, on a trip (notGetting). Each has its ID, kind, ingredient (ID and name), quantity and unit; a manual change its holiday-local time and note, if it has one; a purchase or mark its trip (ID and name) and the trip’s time. A mark has no quantity. A purchase or mark whose trip was deleted has trip and at null, and doesn’t count. Optionally only one ingredient’s changes, or one trip’s purchases and marks. Use the IDs with update_stock_change and delete_stock_change.',
    inputSchema: {
      type: 'object',
      properties: {
        holidayId: holidayIdProperty,
        ingredientId: {
          type: 'string',
          description: 'Optional: only this ingredient’s changes, by its ID.'
        },
        tripId: {
          type: 'string',
          description:
            'Optional: only the purchases and not getting marks on this trip, by its ID from get_trips.'
        }
      },
      required: ['holidayId'],
      additionalProperties: false
    },
    annotations: { readOnlyHint: true },
    run: (args, caller) =>
      guarded(async () => {
        const holidayId = holidayIdArg(args);
        const ingredientId =
          args.ingredientId === undefined
            ? undefined
            : uuidArg(args, 'ingredientId', 'an ingredient’s ID');
        const tripId =
          args.tripId === undefined
            ? undefined
            : uuidArg(args, 'tripId', 'a trip’s ID from get_trips');
        const api = replay(caller.token);
        const [facts, catalogue] = await Promise.all([
          onHoliday(holidayId, () => api.get('/holidays/{holidayId}', { holidayId })),
          api.get('/catalogue')
        ]);
        const { trips, ingredients } = lookups(facts, catalogue);
        const kept = facts.stockChanges.filter(
          (change) =>
            (ingredientId === undefined || change.ingredientId === ingredientId) &&
            (tripId === undefined || (onTrip(change) && change.tripId === tripId))
        );
        // At the same time, manual changes count before trips, as the engine orders them.
        const sorted = kept.sort(
          (a, b) =>
            byTime(changeAt(a, trips), changeAt(b, trips)) ||
            Number(onTrip(a)) - Number(onTrip(b)) ||
            compareIds(a.id, b.id)
        );
        return jsonResult({
          stockChanges: sorted.map((change) => stockChangeView(change, trips, ingredients))
        });
      })
  };
}

const stockChangeIdProperty = {
  type: 'string',
  description: 'The stock change’s ID, from get_stock_changes.'
} as const;

const stockChangeIdArg = (args: Args) =>
  uuidArg(args, 'stockChangeId', 'a stock change’s ID from get_stock_changes');

/** A stock change ID the holiday doesn't have. */
const noSuchStockChange = (id: string) =>
  `No such stock change on this holiday: ${id}. get_stock_changes lists the holiday’s stock changes.`;

/** The holiday, the catalogue, and the stock change `id` on the holiday, or a failure. */
async function loadChange(api: ApiClient, holidayId: string, id: string) {
  const [facts, catalogue] = await Promise.all([
    onHoliday(holidayId, () => api.get('/holidays/{holidayId}', { holidayId })),
    api.get('/catalogue')
  ]);
  const change = facts.stockChanges.find((each) => each.id === id);
  if (!change) throw new ToolFailure(noSuchStockChange(id));
  return { facts, catalogue, change };
}

/** The changes `update_stock_change` is asked for, checked before anything is read. */
function stockChangeChanges(args: Args) {
  const quantity = args.quantity === undefined ? undefined : quantityArg(args, 'quantity');
  const at = args.at === undefined ? undefined : atArg(args.at);
  const note = noteArg(args)?.trim();
  if (quantity === undefined && at === undefined && note === undefined) {
    throw new ToolFailure('Nothing to change: give a quantity, at or note.');
  }
  return { quantity, at, note };
}

/** `update_stock_change`: a stock change's quantity, and a manual change's time and note. */
export function updateStockChange(replay: Replay): Tool {
  return {
    name: 'update_stock_change',
    description:
      'Correct a stock change, a manual one or a purchase: its quantity, and for a manual change its holiday-local time and note ("" clears the note). Leaves the rest as it is; its kind, ingredient and a purchase’s trip can’t change (delete it and record it again instead). A purchase counts at its trip’s time and has no note. A not getting mark has nothing to correct: delete it instead. Returns the stock change as get_stock_changes shows it.',
    inputSchema: {
      type: 'object',
      properties: {
        holidayId: holidayIdProperty,
        stockChangeId: stockChangeIdProperty,
        quantity: { ...quantityProperty, description: 'A new quantity, in the ingredient’s unit.' },
        at: {
          type: 'string',
          description: 'A manual change’s new holiday-local time, YYYY-MM-DDTHH:mm.'
        },
        note: { type: 'string', description: 'A manual change’s new note; "" clears it.' }
      },
      required: ['holidayId', 'stockChangeId'],
      additionalProperties: false
    },
    annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: true },
    run: (args, caller) =>
      writing(async () => {
        const holidayId = holidayIdArg(args);
        const id = stockChangeIdArg(args);
        const changes = stockChangeChanges(args);
        const api = replay(caller.token);
        const { facts, catalogue, change } = await loadChange(api, holidayId, id);
        let sent: StockChangeInput;
        if (change.kind === 'notGetting') {
          throw new ToolFailure(
            'This change says an ingredient won’t be got on a trip: it has no quantity, time or note to change. Nothing was saved; delete_stock_change removes it.'
          );
        } else if (change.kind === 'purchase') {
          if (changes.at !== undefined || changes.note !== undefined) {
            throw new ToolFailure(
              'A purchase counts at its trip’s time and has no note, so only its quantity can change. Nothing was saved; update_trip moves the trip.'
            );
          }
          sent = {
            kind: 'purchase',
            tripId: change.tripId,
            ingredientId: change.ingredientId,
            quantity: changes.quantity ?? change.quantity,
            version: change.version
          };
        } else {
          const note = changes.note ?? change.note;
          sent = {
            kind: change.kind,
            ingredientId: change.ingredientId,
            quantity: changes.quantity ?? change.quantity,
            at: changes.at ?? change.at,
            ...(note === undefined ? {} : { note }),
            version: change.version
          };
        }
        const saved = await updating('stock change', 'update_stock_change', () =>
          api.put('/holidays/{holidayId}/stock-changes/{id}', { holidayId, id }, sent)
        );
        const { trips, ingredients } = lookups(facts, catalogue);
        return jsonResult({ stockChange: stockChangeView(saved, trips, ingredients) });
      })
  };
}

/** `delete_stock_change`: a manual stock change, a purchase or a not getting mark, for good. */
export function deleteStockChange(replay: Replay): Tool {
  return {
    name: 'delete_stock_change',
    description:
      'Delete a stock change: food added or removed by hand, a purchase recorded on a shopping trip, or a not getting mark. This can’t be undone, in the app or here: the answer gives the deleted change as get_stock_changes shows it, enough to make a manual change or purchase again with add_stock, consume_stock or record_purchase; a mark is made again in the app. Two marks for the same trip and ingredient mean one, so to undo a mark, delete each of them.',
    inputSchema: {
      type: 'object',
      properties: { holidayId: holidayIdProperty, stockChangeId: stockChangeIdProperty },
      required: ['holidayId', 'stockChangeId'],
      additionalProperties: false
    },
    annotations: { readOnlyHint: false, destructiveHint: true },
    run: (args, caller) =>
      writing(async () => {
        const holidayId = holidayIdArg(args);
        const id = stockChangeIdArg(args);
        const api = replay(caller.token);
        const { facts, catalogue, change } = await loadChange(api, holidayId, id);
        await api.del('/holidays/{holidayId}/stock-changes/{id}', { holidayId, id });
        const { trips, ingredients } = lookups(facts, catalogue);
        return jsonResult({ deleted: stockChangeView(change, trips, ingredients) });
      })
  };
}
