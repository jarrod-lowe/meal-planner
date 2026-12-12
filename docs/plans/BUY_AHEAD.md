# Buy ahead on a shopping trip

**Goal:** on a planned shopping trip, show what later trips will buy, so the
shopper can buy things early, and make plain what's for this trip and
what's for later. It replaces the "List future shopping trip items" TODO,
with the design chosen there (E4, E5 and E6 on the
[design canvas](https://claude.ai/artifact/42YMXsXB7Ch6jYVGrB3sUj)).

You can:

- open a planned trip and see, under a line's name, what later trips want of
  that ingredient: "+5 L later: 2 L for Tue, 3 L for Tue 24 Dec · in 10 days"
- see ingredients that only later trips want as shaded rows with **Buy now**,
  in name order among the section's rows
- tell from each later trip's label how far off it is: a weekday within 6
  days of this trip, else the date and "in N days" in the warning colour
- open **Got it** or **Buy now** and pick "this trip only" or a running total
  that also covers each later trip, and see what each later trip will still
  need
- buy ahead, and see the later trips' lists shrink, with no change to the
  plan's data
- open a done trip and see it as it is now, with no later items

This is not a numbered phase in
[IMPLEMENTATION_PLAN.md](IMPLEMENTATION_PLAN.md). It's one PR on the branch
`buy-ahead`.

## Decisions

- **No engine or API change.** The engine already counts a purchase on a
  covering trip as stock from that trip's time on, so a later trip's list
  quantity drops by itself. Everything here reads `plan.shoppingLists`.
- **Later trips:** planned trips after this one (by `at`, then id). Done
  trips are left out: they've happened.
- **Later quantity:** a later line's list quantity less what's been recorded
  on that trip, when that's over `EPSILON`.
- **Which ingredients:** those whose shop section this trip covers, from
  every later trip, with no cut-off and no "keeps" filter. "In N days", in the
  warning colour, is the cue to check something keeps. (A filter can come
  later if lists get long.)
- **Day labels,** counted in calendar days from this trip's date to the later
  trip's: 0 days is "today"; 1 to 6 days is the weekday ("Tue"); 7 or more is
  `formatDay`'s date and "in N days" ("Tue 24 Dec · in 10 days").
- **Rows:**
  - A line on this trip's list with later needs keeps its row and its
    control, and gains a dashed box under its name: "+4 for Thu" for one
    later trip, or "+5 L later:" then a line per trip.
  - An ingredient with only later needs gets a shaded row in its section, in
    the list's existing order, with "Not on this trip. Later:" then a line per
    trip (or "For Thu" for one), and a **Buy now** button in a dashed
    secondary style.
  - A section with only later rows still shows, under its heading.
  - Bought ahead, a later-only ingredient becomes this trip's `extra` row as
    now, with a box if later needs are left.
- **Purchase sheet:** when the ingredient has later needs, the sheet shows
  radio picks above the quantity: this trip's remaining quantity (when it's
  on the list), then running totals adding each later trip in order ("6 L ·
  also for Tue"), then "Other amount", which leaves the field as typed.
  Picking sets the quantity. Below it, "*Trip*, *day*, will still need *q*"
  per later trip, from running the engine with the draft purchase added, so
  it's exact. For a later-only ingredient, the title is "Buy now: Yoghurt".
- **Unchanged:** the item count, **Share list**, **Copy list**, the finish
  summary, done trips, the stock and plan screens, and the MCP tools.
- **Accessibility:** the shaded row's button is named "Buy now: Yoghurt". The
  box and labels are text, not colour alone, and the radios are a fieldset
  with a legend.

## Checklist

### PR: "Show later trips' items on a shopping trip"

- [ ] **1. Later needs.** New `src/lib/plan/later-needs.ts`:
  `laterNeeds(plan, trips, tripId)` gives, per ingredient, the later trips'
  quantities in trip order.
  - Tests first, in `src/lib/plan/later-needs.test.ts`: two later trips
    wanting the same ingredient give two entries in time order; a done later
    trip, an earlier trip and this trip are left out; a later line partly
    recorded gives the rest, and fully recorded gives nothing; an unknown
    trip gives an empty map.
- [ ] **2. Day labels.** In `later-needs.ts`, `laterDayLabel(thisAt, laterAt)`
  gives the text and whether it's far, with strings in `src/lib/i18n/en.ts`.
  - Tests first: same date is "today"; 3 days is the weekday; 6 days is the
    weekday; 7 days is the date and "in 7 days"; across a month end.
- [ ] **3. Rows.** `src/lib/plan/shopping-list.ts`: `shoppingListGroups`
  takes the later needs and this trip's sections, attaches later needs to
  rows, and adds later-only rows (a new `later` state) in order.
  `hasSomethingToBuy`, `listSizeText`'s count and `shoppingListText` ignore
  later-only rows.
  - Tests first, in `src/lib/plan/shopping-list.test.ts`: a listed line gets
    its later needs; a later-only ingredient lands in its section in name
    order; one in a section the trip doesn't cover is left out; a section
    with only later rows appears; the count and shared text are unchanged;
    a done trip gets none.
- [ ] **4. Trip page.** `src/lib/components/TripPage.svelte`: the dashed box,
  the shaded later rows and **Buy now**, with colours from `theme.css`.
  - Tests first, in `src/lib/components/TripPage.svelte.test.ts`: the box's
    text for one and for two later trips; a far trip's "in 10 days"; a
    later-only row's **Buy now** opens the sheet for it; a done trip shows no
    later items.
- [ ] **5. Purchase sheet.** `src/lib/components/PurchaseSheet.svelte` and
  `purchase-draft.ts`: the picks, the "will still need" lines and the
  **Buy now** title.
  - Tests first, in `purchase-draft.test.ts` (the running totals) and
    `PurchaseSheet.svelte.test.ts`: picking a total sets the quantity;
    typing selects "Other amount"; the "will still need" lines follow the
    quantity; no picks for an ingredient with no later needs.
- [ ] **6. Docs.**
  - DESIGN.md, *Shopping mode*: later items, day labels and the sheet's
    picks.
  - TODOs.md: remove "List future shopping trip items".
  - Check markdownlint and cSpell.
- [ ] **7. Verify.** Run `make test`, `make test-e2e` and `make deploy-test`,
  then check the "You can" list in the test environment on a phone-sized
  window, in light and dark mode.
