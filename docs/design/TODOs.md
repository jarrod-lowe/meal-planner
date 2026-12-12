# TODOs

Things that have come up, but not yet passed to the AI to resolve.

## Ingredient lifetimes: what's left

The advisory version is in [INGREDIENT_LIFETIMES.md](../plans/INGREDIENT_LIFETIMES.md)
([proposal](https://claude.ai/artifact/Q3uwh4r9k1sQdQJUdit4P7)). Still to
decide and build:

- **Good through dates.** An optional "good through" date on a manual add or
  a purchase, overriding the ingredient's keep time: for food brought from
  home, or with a printed date. The Got it sheet would prefill it from the
  keep time and store it only when changed.
- **Fresh windows.** Let freshness change the plan: a planned trip's window
  would also end where its stock passes its date, and stock past its date
  would leave the balance. Big shop would then list only what keeps, and
  later uses would become shortfalls ("would be off") with *Add a trip before
  this*. It changes shopping lists, shortfalls and buy-ahead totals, and
  needs new shortfall kinds; perhaps a per-holiday setting.
- **One item, different lifetimes.** The same thing from different sources
  can keep for different times, such as lettuce from the shop versus lettuce
  from the garden. Today that means two ingredients ("Lettuce (shop)" and
  "Lettuce (garden)"), which recipes and shopping lists then treat as
  different things. A per-batch keep time, or good through dates above,
  might cover it.
- **Storage.** A per-holiday factor for places with poor storage, such as a
  chilly bin instead of a fridge.

## README

Add a suitable `README.md`. It should include some helpful screenshots or
mockups. It should describe how the project is useful, and for what. It should
also explain how to deploy it. Keep in mind that this project is Public in
github.

## Unit translations

Sometimes, it would be useful to be able to have an ingredient used in one unit,
also be able to be displayed in another unit. For example, a sandwich recipe
might call for 2 slices of bread. It would be good to be able to set on the
ingredient that X slices = 1 loaf; and then be able to choose which we are using
in the shopping trip "got it" entry.

An advanced feature here might be allowing an ingredient to be in different
units in different recipes, and combine them sensibly into the shop - but that
is a more advanced feature that can be skipped for now if it adds too much
complexity.
