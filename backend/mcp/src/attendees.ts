// The attendee tools (docs/design/MCP.md, "Tools"): `list_attendees`, the
// People page's two lists, and `update_attendee`, its edits. Attendees are
// who's eating; members are the users who can plan the holiday, with no link
// between them (PROJECT_BRIEF). Away dates never change existing mealtimes
// (DESIGN §2.3).
import type { components } from '#lib/api/types.js';
import { t } from '#lib/i18n/en.js';
import { addAwayDates, awayRangeErrors, removeAwayDates, type DateRange } from '#lib/model/away.js';
import { DIETARY_NEEDS, type DietaryNeed } from '#lib/model/diet.js';
import type { Replay } from './api.js';
import { holidayIdProperty } from './reads.js';
import { guarded, jsonResult, ToolFailure } from './results.js';
import type { Tool } from './tools.js';
import { nameArg, onHoliday, updating, uuidArg, writing } from './writes.js';

/** `list_attendees`: a holiday’s attendees, with their needs, notes and away dates, and its members. */
export function listAttendees(replay: Replay): Tool {
  return {
    name: 'list_attendees',
    description:
      'List a holiday’s attendees in the holiday’s order, with the holiday’s dates: each attendee’s ID, name, dietaryNeeds, awayDates (the date ranges, from and to inclusive, they aren’t there) and custom initials and note (free text such as "hates mushrooms"), if set. With no initials, the app shows automatic ones: the first letters of the first and last words of the name. Also lists the holiday’s members (the people who can plan it) by name; members and attendees aren’t linked.',
    inputSchema: {
      type: 'object',
      properties: { holidayId: holidayIdProperty },
      required: ['holidayId'],
      additionalProperties: false
    },
    annotations: { readOnlyHint: true },
    run: (args, caller) =>
      guarded(async () => {
        const holidayId = uuidArg(args, 'holidayId', 'a holiday’s ID from list_holidays');
        const api = replay(caller.token);
        const [facts, { users }] = await Promise.all([
          onHoliday(holidayId, () => api.get('/holidays/{holidayId}', { holidayId })),
          api.get('/users')
        ]);
        const names = new Map(users.map((user) => [user.sub, user.name]));
        const { holiday } = facts;
        return jsonResult({
          holiday: {
            id: holiday.id,
            name: holiday.name,
            startDate: holiday.startDate,
            endDate: holiday.endDate
          },
          attendees: facts.attendees.map(attendeeView),
          members: facts.members.map(
            (member) => names.get(member.userSub) ?? t('people.members.unknown')
          )
        });
      })
  };
}

type Args = Readonly<Record<string, unknown>>;
type Attendee = components['schemas']['Attendee'];

/** The API's limit on an attendee's away date ranges. */
const maxAwayRanges = 50;

/** The API's limit on an attendee's note, in characters after trimming. */
const maxNoteLength = 500;

/** An attendee as list_attendees shows it. */
function attendeeView(attendee: Attendee) {
  return {
    id: attendee.id,
    name: attendee.name,
    ...(attendee.initials === undefined ? {} : { initials: attendee.initials }),
    dietaryNeeds: DIETARY_NEEDS.filter((need) => attendee.dietaryNeeds.includes(need)),
    awayDates: attendee.awayDates.map(({ from, to }) => ({ from, to })),
    ...(attendee.note ? { note: attendee.note } : {})
  };
}

/** The optional argument as a list of date ranges, checked as the People page checks them. */
function rangesArg(args: Args, name: string): DateRange[] | undefined {
  const value = args[name];
  if (value === undefined) return undefined;
  const shape = `${name} must be a list of date ranges, each { from, to } as holiday-local dates YYYY-MM-DD, inclusive`;
  if (!Array.isArray(value)) throw new ToolFailure(`${shape}.`);
  return value.map((range: unknown) => {
    const { from, to } = (range ?? {}) as { from?: unknown; to?: unknown };
    if (typeof from !== 'string' || typeof to !== 'string') throw new ToolFailure(`${shape}.`);
    const errors = awayRangeErrors({ from, to });
    if (errors.to === 'toBeforeFrom') {
      throw new ToolFailure(`In ${name}, to must be on or after from: ${from} to ${to}.`);
    }
    if (errors.from || errors.to) throw new ToolFailure(`${shape}.`);
    return { from, to };
  });
}

/** The argument as a list of dietary needs in the app's order, or a failure naming it. */
function needsArg(args: Args): DietaryNeed[] | undefined {
  const value = args.dietaryNeeds;
  if (value === undefined) return undefined;
  if (
    !Array.isArray(value) ||
    !value.every((need) => DIETARY_NEEDS.includes(need as DietaryNeed))
  ) {
    throw new ToolFailure(
      `dietaryNeeds must be a list of ${DIETARY_NEEDS.join(', ')}, or [] for none.`
    );
  }
  return DIETARY_NEEDS.filter((need) => value.includes(need));
}

/**
 * The argument as trimmed custom initials, `null` to clear them (given as
 * null or blank), or `undefined` to keep them. The API checks they're 1 or
 * 2 letters or digits.
 */
function initialsArg(args: Args): string | null | undefined {
  const value = args.initials;
  if (value === undefined || value === null) return value;
  if (typeof value !== 'string') {
    throw new ToolFailure(
      'initials must be 1 or 2 letters or digits, or null to go back to automatic initials.'
    );
  }
  return value.trim() || null;
}

/**
 * The argument as a trimmed note, `""` to clear it, or `undefined` to keep
 * it. Counts characters (code points), not UTF-16 units, as the API does.
 */
function noteArg(args: Args): string | undefined {
  const value = args.note;
  if (value === undefined) return undefined;
  const trimmed = typeof value === 'string' ? value.trim() : undefined;
  if (trimmed === undefined || [...trimmed].length > maxNoteLength) {
    throw new ToolFailure(
      `note must be text of at most ${maxNoteLength} characters, or "" for none.`
    );
  }
  return trimmed;
}

/** The changes `update_attendee` is asked for, checked before anything is read. */
function attendeeChanges(args: Args) {
  const name = args.name === undefined ? undefined : nameArg(args, 'name');
  const initials = initialsArg(args);
  const dietaryNeeds = needsArg(args);
  const note = noteArg(args);
  const awayDates = rangesArg(args, 'awayDates');
  const add = rangesArg(args, 'addAwayDates');
  const remove = rangesArg(args, 'removeAwayDates');
  if (awayDates !== undefined && (add !== undefined || remove !== undefined)) {
    throw new ToolFailure(
      'Give awayDates to replace all the away dates, or addAwayDates and removeAwayDates to change some, not both.'
    );
  }
  if (
    [name, initials, dietaryNeeds, awayDates, add, remove, note].every((each) => each === undefined)
  ) {
    throw new ToolFailure(
      'Nothing to change: give a name, initials, dietaryNeeds, awayDates, addAwayDates, removeAwayDates or note.'
    );
  }
  return { name, initials, dietaryNeeds, awayDates, add, remove, note };
}

/** The attendee's away dates with the changes applied, as the People page applies them. */
function newAwayDates(
  attendee: Attendee,
  { awayDates, add, remove }: ReturnType<typeof attendeeChanges>
): DateRange[] {
  if (awayDates !== undefined) return awayDates.reduce(addAwayDates, []);
  let ranges: DateRange[] = [...attendee.awayDates];
  for (const range of remove ?? []) {
    if (!ranges.some((r) => r.from === range.from && r.to === range.to)) {
      throw new ToolFailure(
        `${attendee.name} isn’t away from ${range.from} to ${range.to}, so nothing was saved. list_attendees shows their away dates.`
      );
    }
    ranges = removeAwayDates(ranges, range);
  }
  return (add ?? []).reduce(addAwayDates, ranges);
}

/** `update_attendee`: an attendee’s name, initials, dietary needs, note or away dates, under its version. */
export function updateAttendee(replay: Replay): Tool {
  const rangesProperty = (description: string) => ({
    type: 'array',
    items: {
      type: 'object',
      properties: {
        from: { type: 'string', description: 'The first date away, YYYY-MM-DD.' },
        to: { type: 'string', description: 'The last date away, YYYY-MM-DD, on or after from.' }
      },
      required: ['from', 'to'],
      additionalProperties: false
    },
    description
  });
  return {
    name: 'update_attendee',
    description:
      'Change a holiday’s attendee: their name, their custom initials (null goes back to automatic ones), their dietary needs (replacing the ones they have), their note ("" clears it; like dietary needs, it’s only a note and doesn’t change servings, shopping lists or shortfalls), and the date ranges they’re away (from and to, holiday-local and inclusive): replace them all with awayDates, or add and remove ranges with addAwayDates and removeAwayDates. Leaves the rest as it is. Changing away dates doesn’t change existing mealtimes: get_meals flags anyone eating on a day they’re away, and update_mealtime changes who’s eating. Returns the attendee as list_attendees shows them.',
    inputSchema: {
      type: 'object',
      properties: {
        holidayId: holidayIdProperty,
        attendeeId: { type: 'string', description: 'The attendee’s ID, from list_attendees.' },
        name: { type: 'string', description: 'A new name, 1 to 100 characters.' },
        initials: {
          type: ['string', 'null'],
          description:
            'Custom initials for their icon in the app: 1 or 2 letters or digits, shown in upper case. null or "" goes back to automatic initials.'
        },
        dietaryNeeds: {
          type: 'array',
          items: { type: 'string', enum: DIETARY_NEEDS },
          description: 'Their dietary needs, replacing the ones they have; [] for none.'
        },
        awayDates: rangesProperty(
          `Every range they’re away, replacing the ones they have; [] for none. At most ${maxAwayRanges}.`
        ),
        addAwayDates: rangesProperty('Ranges to add to the ones they’re away.'),
        removeAwayDates: rangesProperty(
          'Ranges to remove from the ones they’re away, each exactly as list_attendees shows it.'
        ),
        note: {
          type: 'string',
          description: `Their note, replacing the one they have: free text such as "hates mushrooms", at most ${maxNoteLength} characters, line breaks kept. "" for none.`
        }
      },
      required: ['holidayId', 'attendeeId'],
      additionalProperties: false
    },
    annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: true },
    run: (args, caller) =>
      writing(async () => {
        const holidayId = uuidArg(args, 'holidayId', 'a holiday’s ID from list_holidays');
        const attendeeId = uuidArg(args, 'attendeeId', 'an attendee’s ID from list_attendees');
        const changes = attendeeChanges(args);
        const api = replay(caller.token);
        const facts = await onHoliday(holidayId, () =>
          api.get('/holidays/{holidayId}', { holidayId })
        );
        const attendee = facts.attendees.find((each) => each.id === attendeeId);
        if (!attendee) {
          throw new ToolFailure(
            `No such attendee on this holiday: ${attendeeId}. list_attendees lists the holiday’s attendees.`
          );
        }
        const awayDates = newAwayDates(attendee, changes);
        if (awayDates.length > maxAwayRanges) {
          throw new ToolFailure(
            `${attendee.name} would be away for ${awayDates.length} date ranges, and the most is ${maxAwayRanges}, so nothing was saved. Replace overlapping ranges with one.`
          );
        }
        const initials = changes.initials === undefined ? attendee.initials : changes.initials;
        const saved = await updating('attendee', 'update_attendee', () =>
          api.put(
            '/holidays/{holidayId}/attendees/{id}',
            { holidayId, id: attendeeId },
            {
              name: changes.name ?? attendee.name,
              ...(initials ? { initials } : {}),
              awayDates,
              dietaryNeeds: changes.dietaryNeeds ?? [...attendee.dietaryNeeds],
              note: changes.note ?? attendee.note,
              version: attendee.version
            }
          )
        );
        const awayChanged = [changes.awayDates, changes.add, changes.remove].some(
          (each) => each !== undefined
        );
        return jsonResult({
          attendee: attendeeView(saved),
          ...(awayChanged
            ? {
                note: 'Existing mealtimes are unchanged: get_meals flags anyone eating on a day they’re away, and update_mealtime changes who’s eating.'
              }
            : {})
        });
      })
  };
}
