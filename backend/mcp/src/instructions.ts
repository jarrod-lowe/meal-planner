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
  'Start with list_holidays, then pass a holiday’s ID to the other tools. Quantities are the app’s numbers, with their units.',
  'Writes:',
  '- record_purchase records something bought on a trip, planned or done; add_stock and consume_stock add or remove stock by hand. Find ingredient IDs with search_catalogue or get_shopping_list. None of them finishes a trip: the shopper finishes trips in the app.',
  '- get_recipe reads a recipe with its ingredients. create_recipe adds a recipe to the shared catalogue and update_recipe changes one (everything you don’t pass stays as it is; read it with get_recipe first). update_recipe’s suitability sets the needs it names and leaves the others; null makes a need not set. Give ingredients by ID, or by name: a name finds an existing ingredient, and with a unit creates one that doesn’t exist yet. If update_recipe says someone else changed the recipe, nothing was saved: call it again to apply your changes to the latest version.',
  '- update_ingredient changes an ingredient’s name, unit or shop section (find its ID with search_catalogue; what you don’t pass stays as it is). A new unit doesn’t convert the quantities recipes, stock and purchases already have of it. It refuses a name and unit another ingredient already has, naming that ingredient. If it says someone else changed the ingredient, nothing was saved: call it again.',
  '- Each create (record_purchase, add_stock, consume_stock, create_recipe) takes an optional id and returns the new record’s id. To retry a create that failed or timed out, pass the same id again: the one its error names, or one you chose up front. It can’t be saved twice: if the id already holds what you sent, that’s success; if it holds something else, you get an error and should leave id out.',
  '- A write the meal planner refuses comes back as an error saying why; nothing was saved.'
].join('\n');
