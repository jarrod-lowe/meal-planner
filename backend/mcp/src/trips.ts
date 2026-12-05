// The shopping trip tools (docs/design/MCP.md, "Tools"): `update_trip`,
// through `PUT /holidays/{holidayId}/trips/{id}`. A patch read and written
// under the trip's version, saved as the trip sheet saves (`tripFields`):
// the name trimmed, sections in the shop's order. A done trip isn't changed
// here (docs/plans/MCP_TOOLS.md, question 3): moving it would move when its
// purchases happened.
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
import { nameArg, onHoliday, updating, uuidArg, writing } from './writes.js';

type Args = Readonly<Record<string, unknown>>;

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
        const plan = runEngine(
          engineFacts({ ...facts, trips }),
          engineCatalogue(catalogue),
          localNow(clock(), facts.holiday.timeZone)
        );
        return jsonResult({ trip: tripView(saved, plan) });
      })
  };
}
