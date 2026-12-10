# TODOs

Things that have come up, but not yet passed to the AI to resolve.

## Recipe search and tags

Goal: an MCP client (and the app) can find recipes by what they are, not only
by name, so "plan two vegetarian-friendly dinners and one BBQ" needs a call or
two rather than a `get_recipe` per recipe.

### Find recipes by suitability

Suitability is already stored, so there's no API or storage change.

- `search_catalogue` gains a `suitability` filter, e.g.
  `{ vegetarian: ["suits", "adaptable"] }`, and its recipe results carry their
  `suitability` and `tags`. `query` becomes optional, so "every vegetarian
  recipe" is one call.
- The recipes list (`RecipeList.svelte`) gets a filter per dietary need.
- The filter is one pure function in `src/lib/catalogue/search.ts`, shared by
  the app and the MCP server.

### Recipe tags

- `Recipe.tags: string[]` (`[]` for recipes stored before): trimmed, compared
  ignoring case, with a limit in the schema (say 10 tags of 1–30 characters).
- Free text, not a fixed list: unlike dietary needs, tags don't have to agree
  with anything else. The tag input suggests existing tags first, as the unit
  field suggests units already used, to avoid "BBQ" and "barbecue" both
  existing.
- Fuzzy search matches tags as well as names, weighted below names, and there's
  an exact `tags` filter in `search_catalogue` and the recipes list.
- Shown as small chips in the recipes list and the recipe editor.
- Touches the OpenAPI schema, Go validation, the recipe editor, and
  `create_recipe` / `update_recipe`.

Open question: free-text tags with suggestions (recommended), or a fixed list?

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

## Copy a shopping list as text

Goal: send a trip's shopping list to someone without a login (e.g. the family
group chat) when they're doing the shop.

- A **Copy list** button in shopping mode puts the trip's list on the
  clipboard as plain text: the trip's name and time, then each shop section as
  a heading, with one item per line ("Milk, 2 l"), in the list's order. On a
  phone, it could offer the system share sheet instead.
- Only what's still to buy: items already obtained on the trip are left out.
- The text is built by a pure function from the shopping list, so it's tested
  without the DOM; the wording comes from `en.ts`.
- A short confirmation ("List copied") is announced to screen readers.

Open question: share sheet on phones (`navigator.share`) as well as the
clipboard, or the clipboard only?

## Tick off ingredients in the cooking view

Goal: the cook can tick each ingredient as it's measured out, so they don't
lose their place with a phone propped up on the bench.

- Each ingredient line in the cooking view (DESIGN §7.4) becomes a checkbox,
  labelled with the line as shown now ("1.5 can Tomatoes"). A ticked line is
  struck through and muted, and stays in place, so the recipe's order holds.
- The ticks are kept only on the device (`localStorage`, keyed by the
  mealtime's ID), so they survive the screen locking or a reload, but nothing
  is stored on the server, and they don't change stock.
- A **Clear ticks** button, shown once something is ticked, starts again.
- Keyboard and screen reader friendly as native checkboxes; the shortfall text
  ("2 can short") stays part of the line's label.

Open question: should ticks expire, e.g. cleared after the mealtime's day, so
storage doesn't build up over a holiday?
