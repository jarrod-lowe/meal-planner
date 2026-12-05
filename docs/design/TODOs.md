# TODOs

Things that have come up, but not yet passed to the AI to resolve.

Operations found missing while planning the Christmas 2026 holiday. Descriptions
follow the style of the existing tools. Grouped by area, highest priority first
within the list below.

## Priority

1. Meals, mealtimes and trips: create and delete them; `get_holiday_shopping`
2. Stock corrections and `update_attendee`
3. Everything else: catalogue tidy-ups and read efficiency

You don't perform these actions; you make the tools available.

## Meals

A meal is the container (slot, name, recipe). Its mealtimes are child records,
each with a time and attendees. Changes at meal level apply to every mealtime.
Changes at mealtime level apply to one occasion.

### create_meal

Add a meal to a holiday: its slot, an optional name and recipe, and at least one
mealtime. Each mealtime has a holiday-local time (YYYY-MM-DDTHH:mm) and the
attendees eating then (default: everyone on the holiday at that time). Takes an
optional id for safe retries. Returns the meal as get_meals shows it.

### delete_meal

Remove a meal and all its mealtimes. Its ingredients stop counting towards
shopping lists and stock.

### create_mealtime

Add a mealtime to an existing meal: a holiday-local time and the attendees
eating (default: everyone on the holiday at that time). Takes an optional id for
safe retries.

### delete_mealtime

Remove one mealtime from a meal. Deleting a meal's last mealtime is refused: use
delete_meal instead.

## Shopping trips

### create_trip

Add a shopping trip to a holiday: its name, holiday-local time
(YYYY-MM-DDTHH:mm) and the shop sections it covers (default: all). Takes an
optional id for safe retries. Returns the trip's ID.

### delete_trip

Remove a planned trip with no recorded purchases. Its items move to the trips
around it, as the plan decides. Refused for a done trip or one with purchases.

### get_holiday_shopping

Every trip's shopping list for a holiday in one call, grouped by trip and then
by shop section.

## Stock

### delete_stock_change / delete_purchase

Remove a stock change or recorded purchase by its ID, such as one recorded by
mistake. Stock and shopping lists are recalculated. Alternatively, allow
correcting its quantity.

## People

### update_attendee

Change an attendee's name, dietary needs or dates. Changing their dates doesn't
change existing mealtimes' attendees unless asked to.

## Catalogue

### create_ingredient

Add an ingredient to the shared catalogue without a recipe: name, unit and shop
section. Refused if an ingredient with that name and unit exists, naming it.
Takes an optional id for safe retries.

### hide_recipe / hide_ingredient

Hide a recipe or ingredient from the pickers and search, keeping it wherever
it's already used. Also unhide.

### where_used

For an ingredient: the recipes that use it, with quantities. For a recipe: the
holidays and meals that use it.

## Reading

### get_meals filters

Optional from/to dates and slot, to read part of a holiday. A compact option
that gives each mealtime's eating count and diet notes but not the full attendee
list.
