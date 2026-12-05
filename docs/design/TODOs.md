# TODOs

Things that have come up, but not yet passed to the AI to resolve.

Operations found missing while planning the Christmas 2026 holiday. Descriptions
follow the style of the existing tools. Grouped by area, highest priority first
within the list below.

## Priority

1. Stock corrections and `update_attendee`
2. Everything else: catalogue tidy-ups and read efficiency

You don't perform these actions; you make the tools available.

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
