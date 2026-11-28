# Phase 5: Multi-day meals

**Goal:** plan one meal across several days, such as a week of the same
lunch, with the recipe chosen once and who's eating set per day.

You can:

- create "1–5 Jan Lunch" once, choosing the recipe once
- see it as one bar spanning those days on the grid
- mark someone as away for one day, or for all of them, in a who's-eating grid
- change the date range without losing who's eating on the days that remain

This phase is frontend only. The API and engine already support meals with
several mealtimes.

Source: [IMPLEMENTATION_PLAN.md](IMPLEMENTATION_PLAN.md), phase 5. Design
references: DESIGN §2.2 (`Meal`, `Mealtime`), §3.3, §7.4 (planner grid, meal
editor, recipe editor "Used in"), §10 (meal editor component tests).

This PR is stacked on PR 4.2 (#14). It's rebased onto `main` once #14 merges.

## Decisions

- **Range rules** live in a pure module, `src/lib/model/mealtimes.ts`, so they
  can be tested without the editor:
  - **Regenerating** for a new from date, to date and time gives one mealtime
    per day, sorted by date. A day already in range keeps its mealtime ID and
    attendees, and takes the new time. A new day copies the attendees of the
    nearest existing day (the earlier one on a tie), or everyone if there
    are none.
  - **Range limits:** the to date is on or after the from date, and the range
    is at most 100 days (the API's mealtime limit). The range may extend
    outside the holiday dates, as one-day meals can.
  - **Uneven meals:** a stored meal with two mealtimes on one date, or
    different times, keeps its first mealtime per date. The editor uses the
    first mealtime's time for the series.
- **One day ↔ Several days:**
  - Switching from one day to several keeps the mealtime ID, with the to date
    equal to the from date. Switching back keeps the first day's mealtime.
  - Switching back is blocked by a confirm when other days would be removed:
    "The other 4 days will be removed when you save."
  - A stored meal with more than one mealtime opens in **Several days**.
  - This replaces phase 4's rule of sending the extra mealtimes unchanged.
- **Name suggestion** for a range: "1–5 Jan Lunch", "30 Dec–3 Jan Lunch", and
  "30 Dec 2026–3 Jan 2027" only when the years differ. It is still replaced
  only until the user edits the name.
- **Who's-eating grid:**
  - A table with a row per day and a column per attendee. Each cell is a
    checkbox whose accessible name is "Ann, Thu 1 Jan".
  - The row header has a toggle for the whole day, and the column header has
    one for "away for all of these".
  - A toggle is a button with `aria-pressed`: pressed when everyone in that
    row or column is ticked, and pressing it ticks or clears them all.
  - *Everyone* / *No one* still work on the whole grid.
  - Phones scroll the table sideways, with the day column sticky.
- **Preview** for a series: a per-day table, with one row per day showing the
  servings and scale, and the scaled ingredient lines. A totals row shows each
  ingredient's sum across the days.
- **Joined bars:** a meal's mealtimes on consecutive days in one slot column
  are drawn as one bar.
  - Each day keeps its own chip in its own cell, so parallel meals and the
    table stay simple.
  - Chips after the first are styled as a continuation: no top border or
    radius, and no repeated recipe. Each is labelled "1–5 Jan Lunch, day 3
    of 5".
  - The phone list layout shows "day 3 of 5" in the same way, but draws no
    bar: each day's card stands alone and keeps the name and recipe.
  - A gap day breaks the bar into separate runs.
- **"Used in"** on the recipe editor, deferred from phase 3 and missed in
  phase 4:
  - It lists the meals that use the recipe in the currently loaded holiday,
    computed client-side, with links to the meal editor.
  - There's no list when no holiday is loaded, per §7.4 ("loaded holidays
    only, as a convenience").

## PR 5.1: Multi-day meals

- [x] **1. Range rules.** `src/lib/model/mealtimes.ts`: `regenerate()`,
      `rangeOf()` and the range checks above; `suggestName()` takes a range.
  - Tests first: extend and shrink at both ends keep IDs and attendees; new
    days copy the nearest day (earlier on a tie); everyone when empty; time
    change applies to all; 100 vs 101 days; to before from; uneven meals;
    names within a month, across months, across years.
- [x] **2. One day / Several days.** The toggle in `MealEditor.svelte` and
      `meal-draft.ts`: from and to dates and the time; switching keeps the
      mealtime ID; switching back confirms when days would be removed; stored
      multi-day meals open in Several days; save sends every mealtime.
  - Tests first: switch one → several → one with the ID kept; the confirm
    and its cancel; a 5-day meal saves 5 mealtimes; the name follows the
    range until edited.
- [x] **3. Who's-eating grid.** A `WhoIsEating.svelte` table for several days,
      with row and column toggles and grid-wide *Everyone* / *No one*.
  - Tests first: tick and untick one cell; the column toggle takes someone
    off every day; the row toggle; `aria-pressed` states; accessible names;
    keyboard use.
- [x] **4. Range changes keep attendees.** Changing the dates in the editor
      regenerates the mealtimes through item 1.
  - Tests first: away on day 3, extend to 7 days, day 3 still has them away
    and the new days copy day 5; shrinking drops days; IDs are stable.
- [x] **5. Per-day preview.** The series preview table from the engine's
      consumption for the draft.
  - Tests first: a row per day with its servings and scale; totals; a day
    with no one eating shows zero.
- [x] **6. Joined bars.** `planner-grid.ts` marks each chip with its run
      position, and `PlannerCell.svelte` styles continuations; the phone
      layout shows the same.
  - Tests first: a 5-day meal gives one run of 5 with positions; a gap day
    gives two runs; parallel meals keep their own runs; labels.
- [x] **7. "Used in".** A list on the recipe editor from the loaded holiday's
      meals, with links.
  - Tests first: lists the meals using the recipe, sorted by first mealtime;
    none when no holiday is loaded; a meal with no recipe isn't listed.
- [x] **8. E2E.** With the mocked API: create a 5-day lunch, take someone off
      day 3, extend the range to 7 days and check day 3 is kept; the planner
      shows one bar of 7; take someone off every day with the column toggle.
      Axe on the editor in Several days mode and on the planner, desktop and
      Pixel 7.
- [x] **9. Seed.** `make seed-test` adds a 4-day breakfast series, with one
      attendee away on one day.
- [x] **10. Verify in test (human).** The agent runs `make deploy-test` and
      `make seed-test`; the human checks the "You can" list.
- [x] **11. PR and review.** Open the PR; Codex loop.
