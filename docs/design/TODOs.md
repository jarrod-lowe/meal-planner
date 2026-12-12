# TODOs

Things that have come up, but not yet passed to the AI to resolve.

## List future shopping trip items

It would be useful to, in a shopping trip, see items that would be purchased in
a future shopping trip. Particularly for things that don't go off, this could be
handy as you could choose to purchase them early, possibly getting a better
deal. But, it must be clear.

Chosen design (E4, E5 and E6 on the
[design canvas](https://claude.ai/artifact/42YMXsXB7Ch6jYVGrB3sUj)):

- **On this trip's row.** An ingredient already on this trip's list keeps one
  row, with **Got it**. A dashed box under its name lists what later trips
  want: "+5 L later: 2 L for Tue, 3 L for Tue 24 Dec · in 10 days".
- **Only on later trips.** An ingredient that only later trips want gets a
  shaded row with a **Buy now** button, in name order among the section's
  rows, listing each later trip's share.
- **Days.** A later trip within 6 days of this one is named by its weekday
  ("Tue"). From 7 days, by its date and how far, in the warning colour
  ("Tue 24 Dec · in 10 days").
- **Buying.** **Got it** and **Buy now** open the purchase sheet, which offers
  running totals: this trip only, then each later trip's amount added in turn.
  It shows what each later trip will still need. Stock is used in time order,
  so buying more covers the earliest later trip first.
