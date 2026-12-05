// The shopping trip tools (docs/design/MCP.md, "Tools"): `create_trip`,
// `update_trip` and `delete_trip`, through `PUT` and `DELETE
// /holidays/{holidayId}/trips/{id}`. Trips are saved as the trip sheet saves
// them (`tripFields`): the name trimmed, sections in the shop's order; a
// change is a patch written under the trip's version. A done trip isn't
// changed or deleted here, nor a trip with purchases deleted
// (docs/plans/MCP_TOOLS.md, question 3): moving a done trip would move when
// its purchases happened, and deleting one would stop them counting.
import type { components } from '#lib/api/types.js';
import { tripFields } from '#lib/components/trip-draft.js';
import { plan as runEngine } from '#lib/engine/index.js';
import { engineCatalogue, engineFacts } from '#lib/engine/inputs.js';
import { SHOP_SECTIONS, type ShopSection } from '#lib/model/sections.js';
import { localNow } from '#lib/stores/local-now.js';
import type { Replay } from './api.js';
import { atArg, holidayIdProperty, noSuchTrip, type Clock } from './reads.js';
import { jsonResult, ToolFailure } from './results.js';
import type { Tool } from './tools.js';
import { tripView } from './views.js';
import {
  createdResult,
  createOnce,
  creating,
  idArg,
  idProperty,
  nameArg,
  onHoliday,
  updating,
  uuidArg,
  writing
} from './writes.js';

type Args = Readonly<Record<string, unknown>>;
type Schemas = components['schemas'];

/** The argument as a non-empty list of shop sections, or a failure naming it. */
function sectionsArg(args: Args): ShopSection[] {
  const { sections } = args;
  if (
    !Array.isArray(sections) ||
    sections.length === 0 ||
    !sections.every((section) => SHOP_SECTIONS.includes(section as ShopSection))
  ) {
    throw new ToolFailure(
      `sections must be a list of at least one of ${SHOP_SECTIONS.join(', ')}.`
    );
  }
  return sections as ShopSection[];
}

/** The changes `update_trip` is asked for, checked before anything is read. */
function tripChanges(args: Args) {
  const name = args.name === undefined ? undefined : nameArg(args, 'name');
  const at = args.at === undefined ? undefined : atArg(args.at);
  const sections = args.sections === undefined ? undefined : sectionsArg(args);
  if (name === undefined && at === undefined && sections === undefined) {
    throw new ToolFailure('Nothing to change: give a name, at or sections.');
  }
  return { name, at, sections };
}

/** `update_trip`: changes to a planned trip's name, time or sections, under its version. */
export function updateTrip(replay: Replay, clock: Clock): Tool {
  return {
    name: 'update_trip',
    description:
      'Change a planned shopping trip: its name, holiday-local time or the shop sections it covers. Leaves the rest as it is; it stays planned. Moving a trip or changing its sections changes what’s on its list and the other trips’. A done trip can’t be changed here: the shopper edits it in the app. Returns the trip as get_trips shows it, with its new item count.',
    inputSchema: {
      type: 'object',
      properties: {
        holidayId: holidayIdProperty,
        tripId: { type: 'string', description: 'The trip’s ID, from get_trips.' },
        name: { type: 'string', description: 'A new name, 1 to 100 characters.' },
        at: {
          type: 'string',
          description: 'A new holiday-local time, YYYY-MM-DDTHH:mm.'
        },
        sections: {
          type: 'array',
          minItems: 1,
          items: { type: 'string', enum: SHOP_SECTIONS },
          description: 'The shop sections it covers, replacing the ones it has.'
        }
      },
      required: ['holidayId', 'tripId'],
      additionalProperties: false
    },
    annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: true },
    run: (args, caller) =>
      writing(async () => {
        const holidayId = uuidArg(args, 'holidayId', 'a holiday’s ID from list_holidays');
        const tripId = uuidArg(args, 'tripId', 'a trip’s ID from get_trips');
        const changes = tripChanges(args);
        const api = replay(caller.token);
        const [facts, catalogue] = await Promise.all([
          onHoliday(holidayId, () => api.get('/holidays/{holidayId}', { holidayId })),
          api.get('/catalogue')
        ]);
        const trip = facts.trips.find((each) => each.id === tripId);
        if (!trip) throw new ToolFailure(noSuchTrip(tripId));
        if (trip.status === 'done') {
          throw new ToolFailure(
            `The trip ${trip.name} is done: the shopper finished it, so it can’t be changed here. Nothing was saved; the shopper can edit it in the app.`
          );
        }
        const at = changes.at ?? trip.at;
        const fields = tripFields({
          name: changes.name ?? trip.name,
          date: at.slice(0, 10),
          time: at.slice(11, 16),
          sections: changes.sections ?? [...trip.sections],
          status: trip.status
        });
        const saved = await updating('trip', 'update_trip', () =>
          api.put(
            '/holidays/{holidayId}/trips/{id}',
            { holidayId, id: tripId },
            { ...fields, version: trip.version }
          )
        );
        // The new list: the plan again, with the trip as saved.
        const trips = facts.trips.map((each) => (each.id === tripId ? saved : each));
        return jsonResult({ trip: tripView(saved, replanned(facts, catalogue, trips, clock)) });
      })
  };
}

/** The trips' plan at holiday-local now, for answering with a trip as get_trips shows it. */
function replanned(
  facts: Schemas['HolidayFacts'],
  catalogue: Schemas['Catalogue'],
  trips: Schemas['ShoppingTrip'][],
  clock: Clock
) {
  return runEngine(
    engineFacts({ ...facts, trips }),
    engineCatalogue(catalogue),
    localNow(clock(), facts.holiday.timeZone)
  );
}

/** Whether a stored trip is the one sent: the same name, time, sections and status. */
function sameTrip(stored: Schemas['ShoppingTrip'], sent: Schemas['TripInput']): boolean {
  return (
    stored.name === sent.name &&
    stored.at === sent.at &&
    stored.status === sent.status &&
    stored.sections.length === sent.sections.length &&
    sent.sections.every((section) => stored.sections.includes(section))
  );
}

/** `create_trip`: a new planned shopping trip, as the trip sheet makes it. */
export function createTrip(replay: Replay, clock: Clock): Tool {
  return {
    name: 'create_trip',
    description:
      'Add a planned shopping trip to a holiday: a name, a holiday-local time and the shop sections it covers (default: all of them). A new trip changes what’s on its list and the other trips’. Returns the trip’s ID and the trip as get_trips shows it, with its item count.',
    inputSchema: {
      type: 'object',
      properties: {
        holidayId: holidayIdProperty,
        name: { type: 'string', description: 'The trip’s name, 1 to 100 characters.' },
        at: { type: 'string', description: 'The holiday-local time, YYYY-MM-DDTHH:mm.' },
        sections: {
          type: 'array',
          minItems: 1,
          items: { type: 'string', enum: SHOP_SECTIONS },
          description: 'Optional: the shop sections it covers. Defaults to all of them.'
        },
        id: idProperty
      },
      required: ['holidayId', 'name', 'at'],
      additionalProperties: false
    },
    annotations: creating,
    run: (args, caller) =>
      writing(async () => {
        const holidayId = uuidArg(args, 'holidayId', 'a holiday’s ID from list_holidays');
        const name = nameArg(args, 'name');
        const at = atArg(args.at);
        const sections = args.sections === undefined ? [...SHOP_SECTIONS] : sectionsArg(args);
        const id = idArg(args);
        const api = replay(caller.token);
        const [facts, catalogue] = await Promise.all([
          onHoliday(holidayId, () => api.get('/holidays/{holidayId}', { holidayId })),
          api.get('/catalogue')
        ]);
        const trip: Schemas['TripInput'] = {
          ...tripFields({
            name,
            date: at.slice(0, 10),
            time: at.slice(11, 16),
            sections,
            status: 'planned'
          }),
          version: 0
        };
        let stored: Schemas['ShoppingTrip'] | undefined;
        const done = await onHoliday(holidayId, () =>
          createOnce(
            id,
            async () => {
              stored = await api.put('/holidays/{holidayId}/trips/{id}', { holidayId, id }, trip);
            },
            async () => {
              const { trips } = await api.get('/holidays/{holidayId}', { holidayId });
              stored = trips.find((each) => each.id === id);
              return stored !== undefined && sameTrip(stored, trip);
            }
          )
        );
        // Set by the write, or by the match that found the trip already saved.
        const saved = stored as Schemas['ShoppingTrip'];
        const trips = [...facts.trips.filter((each) => each.id !== id), saved];
        return createdResult(done, {
          trip: tripView(saved, replanned(facts, catalogue, trips, clock))
        });
      })
  };
}

/** `delete_trip`: a planned trip with nothing bought on it, for good. */
export function deleteTrip(replay: Replay): Tool {
  return {
    name: 'delete_trip',
    description:
      'Delete a planned shopping trip with no purchases recorded on it. This can’t be undone, in the app or here: the answer gives the deleted trip’s name, time and shop sections, enough to make it again with create_trip. Its list moves to the other trips. A done trip, or one with purchases recorded, can’t be deleted here: the shopper deletes it in the app.',
    inputSchema: {
      type: 'object',
      properties: {
        holidayId: holidayIdProperty,
        tripId: { type: 'string', description: 'The trip’s ID, from get_trips.' }
      },
      required: ['holidayId', 'tripId'],
      additionalProperties: false
    },
    annotations: { readOnlyHint: false, destructiveHint: true },
    run: (args, caller) =>
      writing(async () => {
        const holidayId = uuidArg(args, 'holidayId', 'a holiday’s ID from list_holidays');
        const tripId = uuidArg(args, 'tripId', 'a trip’s ID from get_trips');
        const api = replay(caller.token);
        const facts = await onHoliday(holidayId, () =>
          api.get('/holidays/{holidayId}', { holidayId })
        );
        const trip = facts.trips.find((each) => each.id === tripId);
        if (!trip) throw new ToolFailure(noSuchTrip(tripId));
        if (trip.status === 'done') {
          throw new ToolFailure(
            `The trip ${trip.name} is done: the shopper finished it, so it can’t be deleted here. Nothing was deleted; the shopper can delete it in the app.`
          );
        }
        const purchases = facts.stockChanges.filter(
          (change) => change.kind === 'purchase' && change.tripId === tripId
        ).length;
        if (purchases > 0) {
          throw new ToolFailure(
            `The trip ${trip.name} has ${purchases} ${purchases === 1 ? 'purchase' : 'purchases'} recorded, which would stop counting, so it can’t be deleted here. Nothing was deleted; the shopper can delete it in the app.`
          );
        }
        await api.del('/holidays/{holidayId}/trips/{id}', { holidayId, id: tripId });
        return jsonResult({
          deleted: { id: trip.id, name: trip.name, at: trip.at, sections: [...trip.sections] }
        });
      })
  };
}
