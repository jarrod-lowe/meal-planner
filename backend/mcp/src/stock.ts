// The stock write tools (docs/design/MCP.md, "Tools"): each one stock-change
// create, `PUT /holidays/{holidayId}/stock-changes/{id}` with version 0 and a
// client-made ID, so a retry passing the returned `id` never writes twice.
// None of them finishes a trip; the shopper does that in the app.
import { ApiError, type ApiClient } from '#lib/api/core.js';
import type { components } from '#lib/api/types.js';
import { localNow } from '#lib/stores/local-now.js';
import type { Replay } from './api.js';
import { atArg, holidayIdProperty, noSuchHoliday, noSuchTrip, type Clock } from './reads.js';
import { ToolFailure } from './results.js';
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
  quantityArg,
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

/** Runs `run` against the holiday, saying an unknown holiday (or one you're not in) is no such holiday. */
async function onHoliday<T>(holidayId: string, run: () => Promise<T>): Promise<T> {
  try {
    return await run();
  } catch (error) {
    if (error instanceof ApiError && [403, 404].includes(error.status)) {
      throw new ToolFailure(noSuchHoliday(holidayId));
    }
    throw error;
  }
}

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
