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

## Shopping trip: part purchases show what's left

If you buy *part* of the amount, the line looks the same as one bought in
full: "Got 1 of 2 loaf" has the same green tick as "Got 8 clove".

Chosen design (option 1C in the
[options canvas](https://claude.ai/artifact/2bucpr5GRGXogut8N5H9XF)): a
part-got line reads like any line still to get, with the amount left and a
Got it button ("Bread · 1 loaf · Got it"). A quiet line under the name says
"Got 1 already", and opens the line's purchases. Got it opens the sheet
prefilled with what's left. The `short` row state already exists in
`shopping-list.ts`; today it only changes the words.

## Shopping trip: show got, and sections or A–Z

Finding an item to tick off is hard on a long list. Two sliding selectors
under the trip's header (option 2B):

- **To get | All**: hide or show the lines already got. With All, got lines
  sink to the bottom of their section, shaded.
- **Sections | A–Z**: group by shop section, or one list by name with each
  line's section under its name.

Each selector names both choices. Both fit down to a 360 px-wide phone; under
about 340 px the "Sections" label needs smaller text.

## Shopping trip: find by letter

Typing on a phone in a shop is a pain. A filter by the first letter of any
word in the name ("C" finds Cherry tomatoes and Cheddar cheese), kept off the
screen until asked for (option 3C):

- A tab labelled A–Z on the right edge, in a 20 px gutter beside the list so
  it never covers a Got it button, a little above the bottom navigation.
- Tapping it slides out a column of only the letters on this trip's list, over
  a dimmed list. Picking one filters the list, underlines the matching words
  and closes the column.
- A "Starts C ✕" chip in the header shows the filter and clears it.
- The column adds a second column when the letters don't fit the height: about
  13 fit on a normal phone, fewer on a small one. Section 4 of the canvas
  shows this together with the selectors above, including a bigger shop and
  a 360×640 phone.

It must take keystrokes and be fully accessible, without ever bringing up the
phone's on-screen keyboard. So no text input: nothing the system would treat
as a field to type into.

- **Keystrokes:** with a hardware keyboard, typing a letter anywhere on the
  trip page applies that letter's filter, and Escape clears it. Letters not on
  the list do nothing. This is a page-level key handler, not an input, and it
  ignores keys while focus is in a real field such as the Got it sheet.
- **Keyboard:** the tab is a real button with `aria-expanded`. Opening the
  column moves focus to the current letter, or the first one. Arrow keys move
  between letters, Enter or Space picks one, and Escape closes the column and
  returns focus to the tab. Focus stays in the column while it's open.
- **Screen readers:** the column is a labelled group of toggle buttons with
  `aria-pressed`. A polite live region announces the result, "C: 2 items". The
  chip's label says what it clears.

Still to decide: the tab's exact height and position.
