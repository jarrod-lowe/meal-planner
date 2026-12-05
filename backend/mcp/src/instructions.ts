// The server's MCP `instructions` (docs/design/MCP.md, "Tools"): the domain
// terms, so the model doesn't guess. Protocol text for the model, not app text,
// so it lives here rather than in en.ts.
export const instructions = [
  'The meal planner plans what a group eats on a holiday, and what to buy for it.',
  'Terms:',
  '- A holiday has dates, a time zone, attendees and members (the people who can plan it). Every time is holiday-local, written YYYY-MM-DDTHH:mm.',
  '- A meal has a slot (breakfast, lunch, dinner, snacks or other), an optional name and an optional recipe. It happens at one or more mealtimes, each with a time and the attendees eating then. A meal with no name goes by its recipe’s name, else its slot: use the labels the tools give.',
  '- A recipe serves a number of people; at each mealtime its ingredients are scaled to the attendees eating.',
  '- An attendee can have dietary needs (vegetarian, lactose-intolerant). A recipe has a suitability for each need: suits, adaptable (its notes say how) or unsuitable; a need it leaves out is not set. A mealtime’s diet notes list each eater with a need its recipe is unsuitable or adaptable for. Dietary needs are only notes for the cook, not warnings: they don’t change servings, shopping lists or shortfalls.',
  '- A shopping trip happens at a time and covers some shop sections. Its shopping list is what the plan says to buy there. A trip is planned until the shopper finishes it in the app, then done; a planned trip whose time has passed is not finished. Purchases recorded on a trip are what was bought.',
  '- Stock is what the holiday has of each ingredient over time: added and removed by hand, bought on trips and used at mealtimes. A shortfall is a mealtime that won’t have enough of an ingredient.',
  'Start with list_holidays, then pass a holiday’s ID to the other tools. Quantities are the app’s numbers, with their units. get_holiday_shopping reads every trip’s shopping list at once; get_shopping_list reads one.',
  'Writes:',
  '- record_purchase records something bought on a trip, planned or done; add_stock and consume_stock add or remove stock by hand. Find ingredient IDs with search_catalogue or get_shopping_list. None of them finishes a trip: the shopper finishes trips in the app.',
  '- get_recipe reads a recipe with its ingredients. create_recipe adds a recipe to the shared catalogue and update_recipe changes one (read it with get_recipe first). update_recipe’s suitability sets the needs it names and leaves the others; null makes a need not set. Give ingredients by ID, or by name: a name finds an existing ingredient, and with a unit creates one that doesn’t exist yet.',
  '- update_ingredient changes an ingredient’s name, unit or shop section (find its ID with search_catalogue). A new unit doesn’t convert the quantities recipes, stock and purchases already have of it. It refuses a name and unit another ingredient already has, naming that ingredient.',
  '- list_attendees lists a holiday’s attendees, with their attendee IDs, dietary needs and away dates, and its members. update_mealtime takes its attendee IDs.',
  '- update_meal changes a meal’s name (null clears it), slot, recipe or time. update_mealtime changes who’s eating at one mealtime: set the attendees, or add and remove some. A meal over several days has one mealtime a day, all at the same time, as the app’s meal editor keeps it: update_meal’s time moves them all, and update_mealtime’s at moves only a meal with one mealtime.',
  '- update_trip changes a planned trip’s name, time or shop sections, which changes what’s on its shopping list and the other trips’. A done trip can’t be changed here: the shopper edits it in the app.',
  '- create_meal adds a meal on one date, or one mealtime a day over several days (date to to), all at one time (default: the slot’s). create_mealtime and delete_mealtime add or remove a day only at a meal’s start or end; to skip a day in the middle, make it two meals. create_trip adds a planned trip, which changes what’s on its shopping list and the other trips’.',
  '- delete_meal, delete_mealtime and delete_trip can’t be undone, in the app or here: each answers with what it deleted, enough to make it again. A done trip, or one with purchases recorded, can’t be deleted here: the shopper deletes it in the app.',
  '- Each update (update_recipe, update_ingredient, update_meal, update_mealtime, update_trip) leaves what you don’t pass as it is. If one says someone else changed the record, nothing was saved: call it again to apply your changes to the latest version.',
  '- Each create (record_purchase, add_stock, consume_stock, create_recipe, create_meal, create_mealtime, create_trip) takes an optional id and returns the new record’s id. To retry a create that failed or timed out, pass the same id again: the one its error names, or one you chose up front. It can’t be saved twice: if the id already holds what you sent, that’s success; if it holds something else, you get an error and should leave id out.',
  '- A write the meal planner refuses comes back as an error saying why; nothing was saved.'
].join('\n');
