# TODOs

Things that have come up, but not yet passed to the AI to resolve.

## Person note

- `Attendee.note: string` (`""` for none): free text such as "hates
  mushrooms", "arrives late on the 2nd" or "needs the high chair".
- Edited on the People page beside the name and initials, and shown under the
  attendee's name.
- `list_attendees` returns it and `update_attendee` sets it, so an MCP client
  can plan around it.
- Like dietary needs, only a note: it never changes servings, shopping lists or
  shortfalls.

Open question: where else it shows. Recommended: the cooking view, beside the
eaters' diet note badges, and the attendee icon's tooltip in the meal editor.
The smaller option is the People page and MCP only.

## Support markdown in recipe notes

Specifically, so we can have `[ ]` tick-boxes supported. We'd also want them to
use the storage the same as the ingredients ticking does.

We should _only_ do this, if we can handle the markdown safely.
