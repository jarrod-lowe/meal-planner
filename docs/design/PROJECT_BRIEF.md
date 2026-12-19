# Project Brief

<!-- The brief is written as unwrapped prose. -->
<!-- markdownlint-disable MD013 -->

## Project Overview

This app will be a meal planner, suitable for a group to collaborate on meal planning and shopping for a holiday trip.

## Environment

It will deploy into AWS. `../dnd-planner` is an example of an AWS deployed project, with GitHub pipelines, security (etc.) steps, and deployment. We will deploy into the same account. We can borrow concepts from it that work for us, but the UI does not need to be modelled on the dnd-planner one.

Hostnames are under the parent domain `wildsea.lowe.kiwi`:

* Production: `meal-planner.wildsea.lowe.kiwi`
* Test: `meal-planner-test.wildsea.lowe.kiwi`

We will use Cognito for auth (no Google integration at this time). Users are created by an admin; there is no self-signup. It will be a web app.

## Use cases

Users need to be able to assign recipes to meals, develop shopping lists from that, and put things from our shopping lists into stock. Some complexities include:

* Shopping trips happen at specific times
* Not all shopping trips can obtain all items (e.g. a trip to a corner shop only, or a trip where frozen items cannot be included)
* Not every person attends every meal
* Some meals will need to be duplicated (e.g. Dinner A and Dinner B) to support times when not everyone can eat the same meal
* Some meals will be generic (e.g. Lunch from Jan 1 to Jan 5), and I don't want to plan each day of them separately
* I want the system to handle scaling recipes to the number of people eating then
* We need to be able to record what we have, and consume items out of stock (sometimes extra food gets used!)
* Last-minute changes happen: mealtimes may be added, removed or changed at any time, and everything must still come out correctly

The views must make the common tasks easy:

* Adding and editing a recipe
* Adding a meal and its mealtimes
* Assigning people and a recipe to a meal or mealtime
* Shopping (e.g. showing the list and adding items to stock)
* Adding arbitrary ingredients to stock, and removing them
* Identifying a shortfall (not enough stock for an upcoming mealtime)

## Concepts

These are the concepts, with standardised names. Use these names consistently in code and UI.

### Holiday

A _holiday_ is the top-level container: it holds the attendees, meals, mealtimes, shopping trips and stock for one trip. Recipes and ingredients are not part of a holiday; they are shared across all holidays, and every user can edit them. There is one version of each recipe: editing it affects every holiday that uses it, including past ones, which is acceptable because old holidays aren't important.

Any user can create a holiday, and then add other users to it. All members of a holiday have equal rights, including adding and removing users; the creator has no extra rights.

### User

A _user_ is a person who can log in (a Cognito account). Users are members of holidays.

### Attendee

An _attendee_ is a person who will be catered for at some point during a holiday. Attendees are separate from users: someone can be an attendee without a login (e.g. a child), and a user need not be an attendee.

An attendee can have _away dates_: date ranges, holiday-local and inclusive, when they aren't there. A new mealtime on a day someone is away leaves them out of its attendees by default (they can still be ticked back in). Existing mealtimes are never changed by away dates; instead, a mealtime with an attendee who is away that day is flagged so someone can review it.

An attendee can have _dietary needs_, from a fixed list: vegetarian and lactose intolerant. They are only notes: a mealtime whose recipe doesn't suit one of its attendees' needs, or needs adapting for it, says so, so whoever is cooking can plan around it. They never change servings, shopping lists or shortfalls, and are never warnings. Lactose intolerance is never a hard limit (there are pills for it).

An attendee can have a _person note_: free text for the planners and whoever is cooking, such as "hates mushrooms", "arrives late on the 2nd" or "needs the high chair". Like dietary needs, it is only a note: it never changes servings, shopping lists or shortfalls. It belongs to the attendee, so to one holiday.

Notes (a recipe's notes, a person note, and a manual stock change's note) can use simple formatting: bulleted and numbered lists, italic and bold, and tick-boxes. Whoever is cooking can tick a note's tick-boxes in the cooking view, on their own device; elsewhere the tick-boxes only show what was written.

An attendee has _initials_: one or two letters or digits that, in a coloured circle, identify them at a glance. They are the attendee's custom initials if set, else automatic ones: the first letter of the first and last words of their name, ignoring anything in brackets ("Jarrod Lowe" is "JL", "Bob (kid)" is "B"). Two attendees can share initials; their colours and custom initials tell them apart.

### Ingredient

An _ingredient_ is a thing we eat or cook with, and the unit we count it in. It consists of:

* A name
* A unit
* A _shop section_ (e.g. Produce, Dairy, Frozen, Bakery, Pantry), so shoppers can pick up things from nearby aisles together; the Corner shop section is for things bought separately at a small local shop
* An optional _keep time_: how many days it keeps after buying. It's blank for things that keep, such as tins or pasta

E.g. "Sugar, grams, Pantry", or "Lettuce, head, Produce, keeps 3 days".

There is no unit conversion. "Cereal, box" and "Cereal, kg" are two different ingredients; wherever ingredients are listed (especially shopping lists), ones with the same name should appear side by side so a human can deal with them.

Recipes, stock and shopping lists all refer to an ingredient plus a quantity, e.g. "Sugar, 500 grams".

### Recipe

A _recipe_ is a named recipe, including:

* A number of _servings_
* A list of ingredients, each with a quantity
* An optional free-text area (method, notes, source, etc.)
* Its _suitability_ for each dietary need: it suits the need, it's adaptable (the notes say how, e.g. tofu instead of meat), or it's unsuitable. A need can also be left not set, which says nothing
* Its _tags_: free-text labels such as "BBQ" or "Quick", to help find it. They're not from a fixed list, but adding one suggests the tags other recipes already use, so the same thing isn't tagged two ways

### Meal

A _meal_ is something we plan to eat, e.g. "Jan 1 Dinner", "Jan 2 Dinner", "Jan 1 - 5 Lunch", "Jan 1 - 10 Snacks".

A meal may have a recipe assigned to it. We must also support a meal _not_ having a recipe yet, while we are still deciding.

A meal has one or more mealtimes. A generic meal (e.g. "Jan 1 - 5 Lunch") has one mealtime per day, all sharing the meal's recipe, so the recipe is chosen once. A one-off meal (e.g. "Jan 1 Dinner") has a single mealtime; the UI should make that case feel like one thing rather than two.

Multi-course meals are rare. They can be handled as separate meals with mealtimes that follow each other.

### Mealtime

A _mealtime_ is one occurrence of a meal: the point in time when it is eaten, and who eats it.

A mealtime has some of the holiday's attendees assigned to it. The number of _servings_ for a mealtime is the count of its attendees. There are no servings overrides.

Attendees can differ between the mealtimes of one meal (e.g. someone is away for lunch on Jan 3).

A mealtime's _cooks_ are the attendees cooking it: none or more of the holiday's attendees, set per mealtime, so each day of a generic meal can differ. A cook need not be one of the mealtime's attendees, and isn't added to them. It's only a label: cooks never change servings, shopping lists or shortfalls, give no warnings, and a mealtime with no cooks is normal. A cook who is away that day is flagged, like an attendee who is.

A mealtime marked _help yourself_ is one its attendees make themselves (e.g. a make-your-own sandwich lunch). It's only a label too, and independent of the cooks: a mealtime can have cooks, help yourself, both or neither.

Because not every person can eat the same food, there may be mealtimes at the same time ("Dinner A" and "Dinner B"). These are simply two meals, each with a mealtime at the same time. This likely doesn't need any specific support in code; the design just must not make it impossible.

### Stock

_Stock_ is the quantity of each ingredient we have at a given point in time. It changes through:

* **Manual additions**: arbitrary ingredients added to stock (e.g. things brought from home, or bought outside a planned shopping trip)
* **Manual removals**: arbitrary ingredients consumed out of stock (e.g. extra food got used)
* **Shopping trip purchases**: items recorded as obtained on a shopping trip
* **Mealtime consumption**: each mealtime automatically consumes its recipe's scaled ingredients at the time of the mealtime

Each of these happens at a point in time.

For an ingredient with a keep time, the stock added at one time (a manual addition, or what a shopping trip buys or is planned to buy) is a _batch_. A batch is _good through_ the date it was added plus the keep time, and _off from_ the day after; times of day play no part. Uses and removals take from the oldest batch first. A mealtime that takes from a batch on or after its off-from date is a _stale use_; stock left in a batch at the end of its good-through date that no later mealtime eats _goes off unused_; and stock with three days or less left is shown as _use soon_. E.g. lettuce that keeps 3 days, bought on Sat 26 Dec, is good through Tue 29 Dec and off from Wed 30 Dec.

Freshness is advice only: it never changes shopping lists, stock or shortfalls. Stale stock still counts as stock.

### Shopping Trip

A _shopping trip_ is a point in time when we are going to acquire more stock.

Each shopping trip lists the shop sections it can obtain from (by default, all of them). For example, a corner-shop trip might only cover Bakery and Dairy, and a trip with no freezer access covers everything except Frozen.

### Shopping List

A shopping trip's _shopping list_ is the ingredients to buy on that trip. Quantities are summed per ingredient across mealtimes, then reduced by the stock we will have. E.g. if one mealtime needs 3 cans of beans and another needs 2, and we will have 1 can in stock, the list wants 4 cans.

The list covers the mealtimes after the trip, up to the next shopping trip that can also obtain that ingredient. It is grouped by shop section, with same-named ingredients side by side.

While shopping, we must be able to:

* Mark an item on the list as obtained, adding it to stock (with the quantity editable, since we may buy more or less than listed)
* Leave an item not obtained
* Decide not to get an item, or the rest of one, on this trip
* Add arbitrary ingredients to stock that were not on the list

_Not getting_ is a shopper's decision that an ingredient won't be got, or got any further, on one shopping trip: for example, the shop has none, or its pack sizes would mean buying far more than needed. From then on that trip counts only what was recorded of the ingredient. The shortfalls this causes stay: they're the reminder to scale a recipe down.

### Shortfall

A _shortfall_ happens when a mealtime is reached and stock can't satisfy its ingredients. Each shortfall is an alert, shown so we can fix it (e.g. by adding a shopping trip, or changing the meal).

## Cross-concepts

Here are some of the interconnections between concepts. This section doesn't repeat things from above; it just adds the non-obvious ones.

* **Time.** Mealtimes, shopping trips and manual stock changes have dates and times, local to the holiday. Ordering comes from these. Things at the same time are fine (e.g. Dinner A and Dinner B). The UI should make entering times easy, e.g. sensible defaults for breakfast, lunch and dinner.
* **Scaling.** A recipe used at a mealtime has its ingredients scaled by mealtime servings ÷ recipe servings (e.g. mealtime=8, recipe=4 → double all ingredients). Scaled quantities are shown as-is, with no rounding or special handling for staples; humans can work out what to do with "1.5 eggs".
* **Processing.** Stock, shopping lists and shortfalls are worked out by processing the whole holiday in time order: manual stock changes, shopping trip purchases and mealtime consumption. Any change (adding, removing or editing a mealtime, recipe, trip or stock change) means re-processing everything. A holiday is under ~30 days, so this is cheap.
* **Planned vs recorded purchases.** When looking ahead, upcoming shopping trips are assumed to obtain everything on their lists, so shortfalls only show where no trip can cover the need. Once a shopping trip has happened, only what was actually recorded as obtained counts. The same goes for an ingredient the shopper is not getting on an upcoming trip.

## Non-functional requirements

* **Mobile.** Viewing a shopping list, adding items from it to stock, and adding arbitrary ingredients to stock must work well in a mobile web browser. Other views may be desktop-first.
* **Collaboration.** Several people may use a holiday at once. Refresh-to-see-changes is sufficient.

## UI Helpfulness

The UI should be helpful, aiding us in entering things. E.g., assigning a recipe to a meal should not require perfectly typing the recipe's name; and adding an ingredient to a recipe or to stock should make it easy to pick ingredients we have already added (keeping the same unit and shop section), and possibly even from a list of common ingredients we define in the repo.

## Non-goals

These are out of scope at this time:

* Google (or other social) login, and self-signup
* Unit conversion
* Servings overrides (e.g. half portions for children)
* Rounding scaled quantities, or treating staples specially
* Offline use
* Real-time updates between users
* Budgeting or cost splitting
* Nutrition tracking
