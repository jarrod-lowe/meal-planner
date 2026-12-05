// The attendee tools (docs/design/MCP.md, "Tools"): `list_attendees`, the
// People page's two lists. Attendees are who's eating; members are the users
// who can plan the holiday, with no link between them (PROJECT_BRIEF).
import { t } from '#lib/i18n/en.js';
import { DIETARY_NEEDS } from '#lib/model/diet.js';
import type { Replay } from './api.js';
import { holidayIdProperty } from './reads.js';
import { guarded, jsonResult } from './results.js';
import type { Tool } from './tools.js';
import { onHoliday, uuidArg } from './writes.js';

/** `list_attendees`: a holiday's attendees, with their needs and away dates, and its members. */
export function listAttendees(replay: Replay): Tool {
  return {
    name: 'list_attendees',
    description:
      'List a holiday’s attendees in the holiday’s order, with the holiday’s dates: each attendee’s ID, name, dietaryNeeds and awayDates (the date ranges, from and to inclusive, they aren’t there). Also lists the holiday’s members (the people who can plan it) by name; members and attendees aren’t linked.',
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
          attendees: facts.attendees.map((attendee) => ({
            id: attendee.id,
            name: attendee.name,
            dietaryNeeds: DIETARY_NEEDS.filter((need) => attendee.dietaryNeeds.includes(need)),
            awayDates: attendee.awayDates.map(({ from, to }) => ({ from, to }))
          })),
          members: facts.members.map(
            (member) => names.get(member.userSub) ?? t('people.members.unknown')
          )
        });
      })
  };
}
