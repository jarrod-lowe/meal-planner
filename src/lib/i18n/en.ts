// All user-facing text (DESIGN §7.1). Components read it through `t()`.
export const en = {
  app: {
    title: 'Meal planner',
    loading: 'Loading…'
  },
  appNav: {
    label: 'Main',
    holidays: 'Holidays',
    recipes: 'Recipes',
    ingredients: 'Ingredients',
    signOut: 'Sign out'
  },
  toasts: {
    label: 'Notifications',
    dismiss: 'Dismiss',
    dismissIcon: '×',
    error: 'Error',
    info: 'Note'
  },
  holiday: {
    refreshFailed: 'Couldn’t refresh the holiday. Showing what was loaded before.',
    loadingTitle: 'Holiday · Meal planner',
    loading: 'Loading the holiday…',
    refresh: 'Refresh',
    refreshing: 'Refreshing…',
    actions: 'Holiday actions',
    allHolidays: 'All holidays',
    backHome: 'Back to your holidays',
    retry: 'Try again',
    errors: {
      heading: 'Can’t open this holiday',
      notFound: 'This holiday doesn’t exist. It may have been deleted.',
      notAMember: 'You’re not a member of this holiday. Ask one of its members to add you.',
      failed: 'Couldn’t load the holiday. Check your connection and try again.'
    },
    nav: {
      label: 'Holiday',
      overview: 'Overview',
      plan: 'Plan',
      trips: 'Trips',
      stock: 'Stock',
      people: 'People',
      alert: '{section}, 1 alert',
      alerts: '{section}, {count} alerts'
    }
  },
  confirm: {
    cancel: 'Cancel'
  },
  unsaved: {
    status: 'Unsaved changes',
    heading: 'Leave without saving?',
    confirm: 'Leave',
    stay: 'Stay'
  },
  people: {
    title: 'People · {name}',
    heading: 'People',
    nameRequired: 'Enter a name.',
    nameTooLong: 'Use 100 characters or fewer.',
    initialsInvalid: 'Use 1 or 2 letters or digits, or leave it blank.',
    icon: {
      overflow: 'Also: {names}',
      overflowCount: '+{count}'
    },
    attendees: {
      heading: 'Attendees',
      intro: 'Everyone eating on the holiday, with or without a login.',
      empty: 'No attendees yet.',
      newName: 'New attendee’s name',
      add: 'Add attendee',
      edit: 'Edit',
      editLabel: 'Edit {name}',
      renameField: 'New name for {name}',
      initialsField: 'Initials (optional)',
      noteField: 'Note',
      noteTooLong: 'Use at most 500 characters.',
      save: 'Save',
      cancel: 'Cancel',
      leaveMessage: 'Your changes to {name} will be lost.',
      saveFailed: 'Couldn’t save the changes to {name}. They’re still here: try again, or cancel.',
      delete: 'Delete',
      deleteLabel: 'Delete {name}',
      deleteHeading: 'Delete {name}?',
      deleteMessage: 'This removes {name} from the holiday. It can’t be undone.',
      deleteConfirm: 'Delete attendee',
      deleteMealsMessage:
        '{name} is eating these meals. Deleting them takes them off each meal first. It can’t be undone.',
      deleteMealsFailed:
        'Couldn’t take {name} off {meal}, so {name} wasn’t deleted. Try again once the plan has caught up.',
      deletingMeals: 'Taking {name} off their meals…',
      away: {
        leaveMessage: 'The away dates you’ve entered for {name} will be lost.',
        list: '{name}’s away dates',
        range: 'Away {dates}',
        remove: 'Remove',
        removeLabel: 'Remove {name}’s away dates, {dates}',
        add: 'Add away dates',
        addLabel: 'Add away dates for {name}',
        legend: 'Away dates for {name}',
        from: 'From',
        to: 'To',
        save: 'Add',
        cancel: 'Cancel',
        dateRequired: 'Enter a date.',
        toBeforeFrom: 'Choose a to date on or after the from date.'
      },
      diet: {
        legend: 'Dietary needs for {name}'
      }
    },
    members: {
      heading: 'Members',
      intro: 'People who can see and change this holiday.',
      you: '(you)',
      unknown: 'Unknown user',
      remove: 'Remove',
      removeLabel: 'Remove {name}',
      leave: 'Leave holiday',
      leaveHeading: 'Leave this holiday?',
      leaveMessage: 'You’ll lose access to {holiday} until another member adds you again.',
      leaveConfirm: 'Leave holiday',
      lastMember:
        'You’re the last member of this holiday, so you can’t leave it. Add another member first.',
      addField: 'User to add',
      choose: 'Choose a user',
      add: 'Add member',
      noneToAdd: 'Every user is already a member.',
      usersLoading: 'Loading users…',
      usersFailed: 'Couldn’t load the list of users.',
      retry: 'Try again'
    }
  },
  overview: {
    title: '{name} · Meal planner',
    dates: 'Dates',
    timeZone: 'Time zone',
    next48: {
      heading: 'Next 48 hours',
      none: 'Nothing in the next 48 hours',
      at: '{day} {time}',
      noRecipe: 'No recipe yet',
      missingRecipe: 'Recipe missing',
      servings: '{count} eating',
      short: 'short of {count} ingredients',
      shortOne: 'short of 1 ingredient',
      shortMark: '!'
    },
    trips: {
      heading: 'Upcoming trips',
      none: 'No upcoming trips',
      all: 'All trips'
    },
    shortfalls: {
      heading: 'Shortfalls',
      none: 'No upcoming shortfalls.',
      past: 'Past shortfalls ({count})',
      mealDay: '{meal}, {day}',
      unknownMeal: 'A meal',
      unknownIngredient: 'An ingredient',
      line: 'Short {missing} {unit} {ingredient} (need {needed}, have {available})',
      stock: '{ingredient} stock',
      addTrip: 'Add a trip before this'
    },
    goingOff: {
      heading: 'Going off',
      unknownMeal: 'A meal',
      unknownIngredient: 'An ingredient',
      card: '{quantity} {unit} {ingredient} may have gone off',
      cardOnHand: '{quantity} {unit} {ingredient} you already have may have gone off',
      onHand: 'A trip won’t replace it while it’s in stock.',
      throwOut: 'Plan to throw it out',
      throwOutLabel: 'Plan to throw it out: {ingredient}',
      bought: '(bought {day})',
      added: '(added {day})',
      usedFor: 'Used for:',
      window: 'A {section} trip between {start} and {end} keeps it fresh.',
      windowAnySection: 'A trip between {start} and {end} keeps it fresh.',
      windowSameDay: 'A {section} trip on {day} before {time} keeps it fresh.',
      windowSameDayAnySection: 'A trip on {day} before {time} keeps it fresh.',
      noWindow: 'One trip can’t keep all of these fresh.',
      before: 'Start with a {section} trip before {end}.',
      beforeAnySection: 'Start with a trip before {end}.',
      thenWindow: 'Then a {section} trip between {start} and {end} keeps it fresh.',
      thenWindowAnySection: 'Then a trip between {start} and {end} keeps it fresh.',
      thenWindowSameDay: 'Then a {section} trip on {day} before {time} keeps it fresh.',
      thenWindowSameDayAnySection: 'Then a trip on {day} before {time} keeps it fresh.',
      thenBefore: 'Then start with a {section} trip before {end}.',
      thenBeforeAnySection: 'Then start with a trip before {end}.',
      thenTrip: 'Then {trip} on {day} buys it fresh.',
      at: '{day} {time}',
      addTrip: 'Add a trip',
      addTripLabel: 'Add a trip for {ingredient}',
      unused: 'Goes off unused ({count})',
      unusedLine: '{quantity} {unit} {ingredient} may go off unused after {day}'
    },
    warnings: {
      heading: 'Warnings',
      none: 'No warnings.',
      unknownMeal: 'A meal',
      unknownRecipe: 'A recipe',
      mealWithoutRecipe: '{meal} has no recipe yet.',
      mealtimeWithoutAttendees: 'No one is eating {meal}.',
      missingRecipe: '{meal} uses a recipe that no longer exists.',
      missingIngredient: '{recipe} uses an ingredient that no longer exists.',
      chooseRecipe: 'Choose a recipe',
      chooseRecipeLabel: 'Choose a recipe for {meal}',
      chooseEaters: 'Choose who’s eating',
      chooseEatersLabel: 'Choose who’s eating {meal}',
      fixRecipe: 'Fix the recipe',
      fixRecipeLabel: 'Fix the recipe {recipe}',
      unknownIngredient: 'an ingredient',
      removedMoreThanStock: 'Removed {excess} {unit} more {ingredient} than was in stock.',
      mealOutsideDates: '{meal} is outside the holiday’s dates.',
      stockChangeOutsideDates:
        'The {ingredient} stock change on {day} is outside the holiday’s dates.',
      stockChangeMissingIngredient:
        'The stock change on {day} uses an ingredient that no longer exists.',
      editMeal: 'Edit the meal',
      editMealLabel: 'Edit {meal}',
      editStockChange: 'Edit the stock change',
      editStockChangeLabel: 'Edit the stock change to {ingredient} on {day}',
      fixStockChange: 'Fix the stock change',
      fixStockChangeLabel: 'Fix the stock change on {day}',
      unknownTrip: 'A trip',
      tripOutsideDates: '{trip} is outside the holiday’s dates.',
      editTrip: 'Edit the trip',
      editTripLabel: 'Edit the trip {trip}',
      tripNotFinished: '{trip}’s time has passed. Finish it, or move it if it hasn’t happened.',
      openTrip: 'Open the trip',
      openTripLabel: 'Open the trip {trip}'
    }
  },
  mutate: {
    refreshHoliday: 'Refresh holiday',
    refreshCatalogue: 'Refresh recipes and ingredients',
    conflict:
      'Someone else changed {item}, so your change wasn’t saved. You’re seeing their version.',
    conflictDeleted: 'Someone else deleted {item}, so your change wasn’t saved.',
    failed: 'Couldn’t save {item}. Check your connection and try again.',
    rejected: 'Couldn’t save {item}: {message}',
    items: {
      holiday: 'the holiday',
      attendees: 'an attendee',
      members: 'a member',
      meals: 'a meal',
      stockChanges: 'a stock change',
      trips: 'a shopping trip',
      recipes: 'a recipe',
      ingredients: 'an ingredient'
    }
  },
  catalogue: {
    refreshFailed: 'Couldn’t refresh the recipes and ingredients. Showing what was loaded before.',
    loading: 'Loading recipes and ingredients…',
    loadFailed: 'Couldn’t load the recipes and ingredients. Check your connection and try again.',
    retry: 'Try again'
  },
  shopSections: {
    produce: 'Produce',
    bakery: 'Bakery',
    'meat-fish': 'Meat and fish',
    dairy: 'Dairy',
    chilled: 'Chilled',
    frozen: 'Frozen',
    pantry: 'Pantry',
    drinks: 'Drinks',
    household: 'Household',
    'corner-shop': 'Corner shop',
    other: 'Other'
  },
  dietaryNeeds: {
    vegetarian: 'Vegetarian',
    'lactose-intolerant': 'Lactose intolerant'
  },
  dietNotes: {
    label: 'Diet notes',
    unsuitable: '{name} ({need}): {recipe} doesn’t suit',
    adaptable: '{name} ({need}): {recipe} is adaptable, see notes',
    separator: '; ',
    /** Hidden after a visible name, so a screen reader hears "Ann. Ann (vegetarian): …". */
    afterName: '. {notes}',
    needs: {
      vegetarian: 'vegetarian',
      'lactose-intolerant': 'lactose intolerant'
    }
  },
  notes: {
    /** Under each note's text box; shown as plain text, so the syntax reads as typed. */
    markdownHelp:
      'You can use markdown: “- [ ]” for a tick-box, “-” or “1.” for a list, *italic* and **bold**.'
  },
  picker: {
    option: '{name} · {unit} · {section}',
    suggestions: 'Add to catalogue',
    addToCatalogue: 'Add to catalogue',
    create: 'Create “{query}”…',
    createNew: 'New ingredient…',
    adding: 'Adding {name}…',
    newIngredient: 'New ingredient'
  },
  recipePicker: {
    option: '{name} · serves {servings}',
    create: 'Create new recipe “{query}”…'
  },
  ingredientForm: {
    leaveMessage: 'Your changes to this ingredient will be lost.',
    name: 'Name',
    unit: 'Unit',
    shopSection: 'Shop section',
    keepsDays: 'Keeps for',
    keepsDaysUnit: 'days after buying',
    keepsDaysHint: 'Leave blank for things that keep, such as tins or pasta.',
    save: 'Save',
    saveAndAdd: 'Save and add another',
    added: 'Added {name} ({unit}).',
    kept: 'Kept the existing {name} ({unit}).',
    cancel: 'Cancel',
    duplicate: 'There’s already an ingredient called {name}, measured in {unit}.',
    duplicateHidden:
      'There’s already an ingredient called {name}, measured in {unit}, but it’s hidden.',
    useExisting: 'Use the existing one',
    showAndUse: 'Show it again and use it',
    keepExisting: 'Keep the existing one',
    showExisting: 'Show the existing one again',
    createAnyway: 'Create anyway',
    saveAnyway: 'Save anyway',
    errors: {
      nameRequired: 'Enter a name.',
      nameTooLong: 'Use 100 characters or fewer.',
      unitRequired: 'Enter a unit, such as g or each.',
      unitTooLong: 'Use 20 characters or fewer.',
      keepsDaysWhole: 'Enter a whole number of days.',
      keepsDaysRange: 'Use 0 to 365 days.'
    }
  },
  recipes: {
    title: 'Recipes · Meal planner',
    heading: 'Recipes',
    search: 'Search recipes',
    showHidden: 'Show hidden',
    new: 'New recipe',
    serves: 'Serves {count}',
    oneIngredient: '1 ingredient',
    ingredientCount: '{count} ingredients',
    hidden: 'Hidden',
    showAgain: 'Show again',
    showAgainLabel: 'Show again: {name}',
    empty: 'No recipes yet. Create one with New recipe.',
    noMatches: 'No recipes match “{query}”.',
    noFilterMatches: 'No recipes match the filters chosen.',
    filter: {
      label: 'Filter by dietary needs',
      any: 'Any',
      suits: 'Suits',
      suitsOrAdaptable: 'Suits or adaptable'
    },
    tags: {
      label: 'Tags',
      onRecipe: 'Tags:'
    },
    suitabilityBadge: '{need}: {suitability}',
    suitability: {
      suits: 'suits',
      adaptable: 'adaptable',
      unsuitable: 'doesn’t suit'
    }
  },
  recipe: {
    title: '{name} · Meal planner',
    newTitle: 'New recipe · Meal planner',
    newHeading: 'New recipe',
    back: 'All recipes',
    backToMeal: 'Back to the meal',
    leaveMessage: 'Your changes to this recipe will be lost.',
    name: 'Name',
    servings: 'Servings',
    notes: 'Notes',
    notesHelp: 'Method, source, or anything else worth remembering.',
    suitability: {
      legend: 'Dietary needs',
      notSet: 'Not set',
      suits: 'Suits',
      adaptable: 'Adaptable – see notes',
      unsuitable: 'Doesn’t suit'
    },
    tags: {
      heading: 'Tags',
      input: 'New tag',
      help: 'Tags help find recipes, such as “BBQ” or “Quick”. Press Enter to add one.',
      add: 'Add tag',
      remove: 'Remove tag {tag}',
      removeIcon: '×',
      full: 'A recipe can have up to 10 tags.'
    },
    lines: 'Ingredients',
    linesHelp: 'Press Enter in a quantity to add another ingredient.',
    ingredientLabel: 'Ingredient, line {n}',
    quantityLabel: 'Quantity, line {n}',
    change: 'Change',
    changeLabel: 'Change the ingredient on line {n}',
    remove: 'Remove',
    removeLabel: 'Remove line {n}',
    addLine: 'Add ingredient',
    alreadyUsed: '{name} ({unit}) is already on line {n}. Change its quantity there instead.',
    unknownIngredient: 'Unknown ingredient',
    hiddenIngredient: 'Hidden',
    save: 'Save recipe',
    saving: 'Saving…',
    saved: 'Saved.',
    hide: 'Hide recipe',
    showAgain: 'Show again',
    hiddenNote: 'This recipe is hidden, so it isn’t offered when planning meals.',
    changedElsewhere: 'This recipe was changed by someone else.',
    loadLatest: 'Load latest',
    usedIn: 'Used in',
    usedInHoliday: 'in {holiday}',
    notUsed: 'Not used in {holiday}.',
    notFound: {
      heading: 'Can’t find this recipe',
      message: 'This recipe doesn’t exist.'
    },
    errors: {
      nameRequired: 'Enter a name.',
      nameTooLong: 'Use 100 characters or fewer.',
      servingsRequired: 'Enter a number of servings above 0.',
      notesTooLong: 'Use 10,000 characters or fewer.',
      tooManyLines: 'Use 200 ingredient lines or fewer.',
      ingredientRequired: 'Choose an ingredient.',
      quantityRequired: 'Enter a quantity above 0.',
      tagTooLong: 'Use 30 characters or fewer for a tag.',
      tooManyTags: 'Use 10 tags or fewer.',
      tagAlreadyThere: 'This recipe already has that tag.'
    }
  },
  slots: {
    breakfast: 'Breakfast',
    lunch: 'Lunch',
    dinner: 'Dinner',
    snacks: 'Snacks',
    other: 'Other'
  },
  mealLabel: {
    withSlot: '{label} · {slot}, {when}',
    slotOnly: '{slot}, {when}'
  },
  plan: {
    title: 'Plan · {name}',
    heading: 'Plan',
    caption: 'Meals by day and meal slot',
    day: 'Day',
    noRecipe: 'No recipe yet',
    missingRecipe: 'Recipe missing',
    servings: '{count} eating',
    add: '+',
    addLabel: 'Add {slot} on {date}',
    addAnother: '+ Add another',
    addAnotherLabel: 'Add another {slot} on {date}',
    runDay: 'day {index} of {length}',
    short: 'short of {count} ingredients',
    shortOne: 'short of 1 ingredient',
    away: '{names} away',
    trip: '{time} {name}',
    tripLabel: 'Shopping trip, {time} {name}',
    tripGlyph: '🧺',
    trips: 'Shopping trips',
    wideView: 'Wide view',
    highlight: {
      label: 'Highlight person',
      status: 'Highlighting {name}',
      cookLabel: 'Highlight cook',
      cookStatus: 'Highlighting {name}’s cooking',
      helpYourself: 'Help yourself',
      helpYourselfStatus: 'Highlighting help yourself',
      noCook: 'No cook',
      noCookStatus: 'Highlighting mealtimes with no cook',
      clear: 'Clear'
    },
    outside: {
      heading: 'Outside the holiday dates',
      intro: 'These meals and trips are before or after the holiday. Open one to move it.',
      meal: '{name} · {date}',
      trip: '{name} · {date} {time}'
    }
  },
  meal: {
    title: '{name} · {holiday}',
    newTitle: 'New meal · {holiday}',
    newHeading: 'New meal',
    back: 'Back to the plan',
    name: 'Name (optional)',
    slot: 'Meal slot',
    date: 'Date',
    from: 'From',
    to: 'To',
    time: 'Time',
    when: 'When',
    oneDay: 'One day',
    severalDays: 'Several days',
    cook: 'Cook',
    cookLabel: 'Cook {day}',
    toOneDay: {
      heading: 'Change to one day?',
      otherDay: 'The other day will be removed when you save.',
      otherDays: 'The other {count} days will be removed when you save.',
      confirm: 'Change to one day'
    },
    recipe: 'Recipe',
    findRecipe: 'Find a recipe',
    noRecipe: 'No recipe yet',
    missingRecipe: 'This meal’s recipe no longer exists.',
    hiddenRecipe: 'Hidden',
    change: 'Change',
    changeLabel: 'Change the recipe',
    remove: 'Remove',
    removeLabel: 'Remove the recipe',
    eating: 'Who’s eating',
    away: {
      label: 'Away that day',
      flag: '{name} is away on {day}',
      cookFlag: '{name} is away on {day} (cooking)',
      takeOff: 'Remove',
      takeOffLabel: 'Remove {name} from {day}'
    },
    everyone: 'Everyone',
    noOne: 'No one',
    noAttendees: 'This holiday has no attendees yet. Add them on People.',
    grid: {
      caption: 'Who’s eating each day',
      day: 'Day',
      cell: '{name}, {day}',
      everyone: 'Everyone',
      everyoneLabel: 'Everyone, {day}',
      everyDay: 'Every day',
      everyDayLabel: '{name}, every day'
    },
    cooking: 'Who’s cooking',
    noOneCooking: 'No one cooking',
    helpYourself: 'Help yourself',
    cookGrid: {
      caption: 'Who’s cooking each day',
      cell: '{name} cooking, {day}',
      everyDayLabel: '{name} cooking, every day',
      helpYourself: 'Help yourself, {day}',
      helpYourselfEveryDay: 'Help yourself, every day'
    },
    preview: {
      heading: 'Ingredients',
      serves: 'Serves {servings} (recipe for {recipeServings}, ×{factor})',
      noRecipe: 'Choose a recipe to see its ingredients.',
      noOne: 'No one is eating, so nothing is used.',
      empty: 'The recipe has no ingredients.',
      ingredient: 'Ingredient',
      quantity: 'Quantity',
      unit: 'Unit',
      days: 'Ingredients for each day',
      day: 'Day',
      servings: 'Servings',
      scale: 'Scale',
      factor: '×{factor}',
      columnUnit: '({unit})',
      short: 'short {missing} {unit}',
      total: 'Total'
    },
    save: 'Save meal',
    saving: 'Saving…',
    saved: 'Saved.',
    delete: 'Delete meal',
    deleteHeading: 'Delete {name}?',
    deleteMessage: 'This removes {name} from the plan. It can’t be undone.',
    deleteConfirm: 'Delete meal',
    changedElsewhere: 'This meal was changed by someone else.',
    loadLatest: 'Load latest',
    leaveMessage: 'Your changes to this meal will be lost.',
    notFound: {
      heading: 'Can’t find this meal',
      message: 'This meal doesn’t exist. It may have been deleted.'
    },
    errors: {
      nameTooLong: 'Use 100 characters or fewer.',
      dateRequired: 'Enter a date.',
      timeRequired: 'Enter a time.',
      toBeforeFrom: 'Choose a to date on or after the from date.',
      tooManyDays: 'Choose 100 days or fewer.'
    }
  },
  /** A mealtime's cooks and help yourself, wherever they're shown (COOKS.md). */
  cooks: {
    label: 'Cooking: {names}',
    helpYourself: 'Help yourself',
    withHelpYourself: 'Cooking: {names}, help yourself'
  },
  cook: {
    title: 'Cook {name} · {holiday}',
    back: 'Back to the meal',
    at: '{day} {time}',
    servings: 'For {servings} · recipe serves {recipeServes}',
    ingredients: 'Ingredients',
    amount: '{quantity} {unit}',
    short: '{missing} {unit} short',
    /** A line or another ingredient that may go off within 3 days (INGREDIENT_LIFETIMES.md). */
    useSoon: 'Use soon',
    /** An item of the Use soon list: "Coleslaw, 1 tub · May go off tomorrow". */
    useSoonItem: '{name}, {quantity} {unit} · {text}',
    noIngredients: 'The recipe has no ingredients.',
    clearTicks: 'Clear ticks',
    notes: 'Notes',
    notScaled: 'Numbers in the notes aren’t scaled.',
    /** The list of the eaters' person notes. */
    personNotes: 'About the eaters',
    nothing: {
      title: 'Nothing to cook · {holiday}',
      heading: 'Nothing to cook here',
      message: 'This mealtime has no recipe, or no one is eating.'
    }
  },
  /** Days left before stock may go off (`src/lib/plan/freshness.ts`). */
  freshness: {
    goneOffDays: 'May have gone off {days} days ago',
    goneOffDay: 'May have gone off 1 day ago',
    goneOffToday: 'May have gone off today',
    offTomorrow: 'May go off tomorrow',
    offInDays: 'May go off in {days} days',
    /** Stock past its keep time, when shopping (`pastKeepText`). */
    pastDays: 'past its {days} days',
    pastDay: 'past its 1 day',
    pastSameDay: 'past the day it’s bought',
    /** After a later trip's day, when this trip's stock would be off by its uses. */
    wouldBe: 'would be {past}',
    freshIfBought: 'Fresh if bought {day} or later',
    /** A line on this trip whose own stock would be used past its keep time. */
    staleFor: '{quantity} is for {days}, {past}',
    /** Word joiners keep a line from breaking at the en dash. */
    dayRange: '{first}\u2060–\u2060{last}',
    /** The Got it sheet: what of the amount bought would be used past its keep time. */
    staleBy: '{quantity} would be {past} by {day}'
  },
  stock: {
    title: 'Stock · {name}',
    heading: 'Stock',
    nowHeading: 'In stock now',
    add: 'Add',
    addLabel: 'Add stock',
    remove: 'Remove',
    removeLabel: 'Remove stock',
    empty: 'Nothing is in stock, and no upcoming meal uses anything yet.',
    quantity: '{quantity} {unit}',
    out: 'Out of stock',
    shortBy: 'Short {missing} {unit} by {day}',
    mayBeOff: 'May be off: {quantity} {unit}',
    goodThrough: 'Good through {day}',
    partOff: '{quantity} {unit} may be off',
    partGood: '{quantity} {unit} good through {day}',
    partSeparator: ' · ',
    throwOut: 'Throw out',
    throwOutLabel: 'Throw out: {ingredient}',
    throwOutNote: 'Thrown out: may have gone off',
    at: '{day} {time}',
    unfinished: {
      label: 'Unfinished trips',
      one: 'Stock includes what {trips} is planned to buy. Finish it to count only what was bought.',
      many: 'Stock includes what {trips} are planned to buy. Finish them to count only what was bought.',
      separator: ', ',
      lastSeparator: ' and ',
      unknownTrip: 'A trip'
    },
    sheet: {
      addTitle: 'Add stock',
      removeTitle: 'Remove stock',
      editAddTitle: 'Edit added stock',
      editRemoveTitle: 'Edit removed stock',
      ingredient: 'Ingredient',
      unknownIngredient: 'An ingredient that no longer exists',
      change: 'Change',
      changeLabel: 'Change the ingredient',
      quantity: 'Quantity',
      date: 'Date',
      time: 'Time',
      note: 'Note (optional)',
      inStock: 'In stock then: {quantity} {unit}',
      moreThanStock: 'That’s more than is in stock. Stock will only go down to 0.',
      save: 'Save',
      cancel: 'Cancel',
      leaveMessage: 'Your changes to this stock change will be lost.',
      delete: 'Delete',
      deleteHeading: 'Delete this stock change?',
      deleteMessage: 'This removes the change to {ingredient} from the stock. It can’t be undone.',
      deleteConfirm: 'Delete stock change',
      errors: {
        ingredientRequired: 'Choose an ingredient.',
        quantityRequired: 'Enter a quantity.',
        quantityPositive: 'Enter a quantity more than 0.',
        dateRequired: 'Enter a date.',
        timeRequired: 'Enter a time.',
        noteTooLong: 'Use 10,000 characters or fewer.'
      }
    },
    history: {
      title: '{ingredient} stock · {name}',
      heading: '{ingredient} stock',
      unit: 'Counted in {unit}',
      back: 'Back to stock',
      now: 'Now',
      nowBalance: 'In stock now: {quantity} {unit}',
      empty: 'Nothing has changed this ingredient’s stock, and no meal uses it.',
      notFound: 'This ingredient doesn’t exist. It may have been deleted.',
      notFoundHeading: 'Can’t find this ingredient',
      caption: 'Stock changes and meals, in order',
      added: 'Added',
      removed: 'Removed',
      trip: '{trip}',
      plannedTrip: '{trip} (planned)',
      unknownTrip: 'A trip',
      unknownMeal: 'A meal',
      edit: 'Edit',
      entryLabel: 'Edit {what} on {at}',
      delta: '{sign}{quantity} {unit}',
      balance: 'Then {quantity} {unit}',
      plus: '+',
      minus: '−'
    }
  },
  trips: {
    title: 'Trips · {name}',
    heading: 'Trips',
    add: 'Add trip',
    empty: 'No shopping trips yet.',
    caption: 'Shopping trips, in order',
    now: 'Now',
    edit: 'Edit',
    editLabel: 'Edit {trip}',
    sheet: {
      addTitle: 'Add trip',
      editTitle: 'Edit trip',
      defaultName: 'Shopping trip',
      name: 'Name',
      date: 'Date',
      time: 'Time',
      sections: 'Sections',
      all: 'All',
      allLabel: 'All: tick every section',
      none: 'None',
      noneLabel: 'None: untick every section',
      save: 'Save',
      cancel: 'Cancel',
      leaveMessage: 'Your changes to this trip will be lost.',
      delete: 'Delete',
      deleteHeading: 'Delete {trip}?',
      deleteMessage: 'This removes the trip and its shopping list. It can’t be undone.',
      deleteMessageOnePurchase:
        'This removes the trip and its shopping list. Its 1 recorded purchase will stop counting. It can’t be undone.',
      deleteMessagePurchases:
        'This removes the trip and its shopping list. Its {count} recorded purchases will stop counting. It can’t be undone.',
      deleteConfirm: 'Delete trip',
      errors: {
        nameRequired: 'Enter a name.',
        nameTooLong: 'Use 100 characters or fewer.',
        dateRequired: 'Enter a date.',
        timeRequired: 'Enter a time.',
        sectionsRequired: 'Choose at least one section'
      }
    }
  },
  trip: {
    title: '{trip} · {name}',
    notFoundTitle: 'Trip · {name}',
    back: 'Back to trips',
    edit: 'Edit trip',
    when: 'When',
    at: '{day} {time}',
    sections: 'Sections',
    allSections: 'All sections',
    sectionSeparator: ', ',
    listHeading: 'Shopping list',
    quantity: '{quantity} {unit}',
    empty: 'Nothing to buy on this trip',
    nothingToBuy: 'Nothing to buy',
    oneItem: '1 item',
    itemCount: '{count} items',
    notFoundHeading: 'Can’t find this trip',
    notFound: 'This trip doesn’t exist. It may have been deleted.',
    allGot: 'Everything on the list is got.',
    show: 'Show',
    toGet: 'To get',
    showAll: 'All',
    order: 'Order',
    bySections: 'Sections',
    byName: 'A–Z'
  },
  findByLetter: {
    tab: 'A–Z',
    tabName: 'A–Z: find by letter',
    dialog: 'Find by letter',
    letters: 'Letters',
    /** The chip under the selectors while a letter is set; a ✕ follows it. */
    chip: 'Starts with {letter}',
    chipClear: '✕',
    chipLabel: 'Clear the filter: starts with {letter}',
    nothing: 'Nothing starting with {letter}.',
    /** The live region, once a letter is set. */
    foundOne: '{letter}: 1 item',
    found: '{letter}: {count} items',
    cleared: 'Filter cleared'
  },
  shopping: {
    gotIt: 'Got it',
    gotItLabel: 'Got it: {ingredient}',
    gotAlreadyLabel: '{already}: {ingredient}',
    tick: '✓',
    dash: '–',
    saving: 'Saving',
    addSomethingElse: 'Add something else',
    status: 'Status',
    finished: 'Finished',
    finish: 'Finish trip',
    reopen: 'Reopen trip',
    shareList: 'Share list',
    copyList: 'Copy list',
    shareListLabel: 'Share list: {trip}',
    copyListLabel: 'Copy list: {trip}',
    listCopied: 'List copied',
    listCopiedTrip: 'List copied: {trip}',
    copyFailed: 'Couldn’t copy the list',
    listHeader: '{trip} · {at}',
    listLine: '- {ingredient}, {quantity} {unit}'
  },
  later: {
    today: 'today',
    inDays: 'in {count} days',
    distance: ' · {distance}',
    one: '+{quantity} for {day}',
    several: '+{quantity} later:',
    trip: '{quantity} for {day}',
    forOne: 'For {day}',
    notOnTrip: 'Not on this trip. Later:',
    buyNow: 'Buy now',
    buyNowLabel: 'Buy now: {ingredient}'
  },
  finishSummary: {
    title: 'Finish {trip}?',
    summary: '{items}; {shortfalls}',
    oneItem: '1 item not bought',
    items: '{count} items not bought',
    noShortfalls: 'this creates no shortfalls',
    oneShortfall: 'this creates 1 shortfall',
    shortfalls: 'this creates {count} shortfalls',
    noneShort: 'Nothing will be short.',
    oneMealShort: '1 meal will be short.',
    mealsShort: '{count} meals will be short.',
    line: '{ingredient}: {quantity} {unit} not bought',
    shortHeading: 'Not bought',
    shortfallsHeading: 'Meals left short',
    shortfall: '{meal} · {day} {time}',
    notGetting: 'You chose not to get {items}.',
    theRestOf: 'the rest of {ingredient}',
    separator: ', ',
    lastSeparator: ' and ',
    unknownMeal: 'A meal',
    finish: 'Finish trip',
    keepShopping: 'Keep shopping'
  },
  notGettingCost: {
    meal: '{meal} on {day}',
    one: 'Without it, {meal} will be short.',
    several: 'Without it, {count} meals will be short: {meals}.',
    none: 'Nothing will be short without it.',
    separator: ', '
  },
  purchase: {
    got: 'Got {quantity} {unit}',
    gotShort: 'Got {recorded} of {quantity} {unit}',
    gotAlready: 'Got {quantity} {unit} already',
    gotExtra: 'Got {quantity} {unit}, not on the list',
    notBought: 'Not bought',
    notGetting: 'Not getting',
    gotNotGettingRest: 'Got {recorded} of {quantity} {unit} · not getting the rest',
    sheet: {
      title: 'Got it: {ingredient}',
      editTitle: 'Edit what you got: {ingredient}',
      unknownIngredient: 'An ingredient that no longer exists',
      quantity: 'Quantity',
      less: 'One less',
      more: 'One more',
      save: 'Save',
      cancel: 'Cancel',
      leaveMessage: 'Your changes to this purchase will be lost.',
      remove: 'Remove',
      somethingElseTitle: 'Add something else',
      ingredient: 'Ingredient',
      changeIngredient: 'Change ingredient',
      lineTitle: 'What you got: {ingredient}',
      purchases: 'Purchases',
      recorded: '{quantity} {unit}',
      recordedBy: '{quantity} {unit} · {name}',
      someone: 'someone',
      edit: 'Edit',
      editPurchase: 'Edit {quantity} {unit} from {name}',
      removePurchase: 'Remove {quantity} {unit} from {name}',
      gotMore: 'Got more',
      close: 'Close',
      notGetting: 'Not getting it',
      notGettingRest: 'Not getting the rest',
      notGettingTitle: 'Not getting: {ingredient}',
      notGettingIt: 'Not getting it on this trip.',
      notGettingTheRest: 'Got {recorded} of {quantity} {unit}; not getting the rest on this trip.',
      getAfterAll: 'Get it after all',
      buyNowTitle: 'Buy now: {ingredient}',
      howMuch: 'How much?',
      thisTripOnly: '{quantity} · this trip only',
      alsoFor: '{quantity} · also for {day}',
      otherAmount: 'Other amount',
      stillNeedTrip: '{trip}, {day}',
      stillNeed: ', will still need {quantity}',
      errors: {
        quantityRequired: 'Enter a quantity.',
        quantityPositive: 'Enter a quantity more than 0.'
      }
    }
  },

  ingredients: {
    title: 'Ingredients · Meal planner',
    heading: 'Ingredients',
    search: 'Search ingredients',
    showHidden: 'Show hidden',
    add: 'Add ingredient',
    addForm: 'New ingredient',
    row: '{name} · {unit}',
    hidden: 'Hidden',
    edit: 'Edit',
    editLabel: 'Edit {name} ({unit})',
    editForm: 'Edit {name}',
    hide: 'Hide',
    hideLabel: 'Hide {name} ({unit})',
    showAgain: 'Show again',
    showAgainLabel: 'Show again: {name} ({unit})',
    empty: 'No ingredients yet. Add one, or search to add common ones.',
    noMatches: 'No ingredients match “{query}”.',
    suggestions: 'Common ingredients to add',
    addSuggestion: 'Add',
    addSuggestionLabel: 'Add {name} ({unit}, {section}) to the catalogue'
  },
  home: {
    title: 'Home · Meal planner',
    greeting: 'Hello, {name}',
    holidaysHeading: 'Your holidays',
    loading: 'Loading your holidays…',
    loadFailed: 'Couldn’t load your holidays. Check your connection and try again.',
    retry: 'Try again',
    empty: 'You’re not in any holidays yet. Create one below.'
  },
  createHoliday: {
    leaveMessage: 'The holiday you’ve started will be lost.',
    heading: 'Create a holiday',
    name: 'Name',
    startDate: 'Start date',
    endDate: 'End date',
    timeZone: 'Time zone',
    timeZoneHelp: 'Where the holiday is. Used to work out the time there.',
    submit: 'Create holiday',
    busy: 'Creating holiday…',
    failed: 'Couldn’t create the holiday. Check your connection and try again.',
    rejected: 'Couldn’t create the holiday: {message}',
    errors: {
      nameRequired: 'Enter a name.',
      nameTooLong: 'Use 100 characters or fewer.',
      startRequired: 'Enter a start date.',
      endRequired: 'Enter an end date.',
      endBeforeStart: 'The end date must be on or after the start date.'
    }
  },
  login: {
    title: 'Sign in · Meal planner',
    email: 'Email',
    password: 'Password',
    newPassword: 'New password',
    confirmPassword: 'Confirm new password',
    passwordHelp: 'At least 12 characters.',
    code: 'Reset code',
    forgotPassword: 'Forgot password?',
    backToSignIn: 'Back to sign in',
    signIn: {
      heading: 'Sign in',
      submit: 'Sign in',
      busy: 'Signing in…'
    },
    newPasswordStep: {
      heading: 'Set a new password',
      intro: 'Choose a password to replace the temporary one you were sent.',
      submit: 'Set password',
      busy: 'Setting password…'
    },
    forgotPasswordStep: {
      heading: 'Reset your password',
      intro: 'Enter your email and we’ll send you a reset code.',
      submit: 'Send code',
      busy: 'Sending code…'
    },
    resetCodeStep: {
      heading: 'Enter your reset code',
      intro: 'If {email} has an account, we’ve sent it a code.',
      submit: 'Reset password',
      busy: 'Resetting password…'
    },
    resetDoneStep: {
      heading: 'Password reset',
      message: 'Your password has been reset. Sign in with your new password.'
    },
    errors: {
      invalidCredentials: 'That email and password don’t match.',
      passwordPolicy: 'That password doesn’t meet the rules. Use at least 12 characters.',
      invalidCode: 'That code is wrong or has expired.',
      tooManyAttempts: 'Too many attempts. Wait a few minutes, then try again.',
      unsupported: 'This account needs a sign-in step the app doesn’t support. Ask an admin.',
      unknown: 'Something went wrong. Try again.',
      mismatch: 'The passwords don’t match.'
    }
  }
} as const;

type Messages = { readonly [key: string]: string | Messages };

/** Dotted paths to the string leaves of `M`, e.g. `'app.title'`. */
export type MessageKey<M> = {
  [K in keyof M & string]: M[K] extends string ? K : `${K}.${MessageKey<M[K]>}`;
}[keyof M & string];

export type Params = Readonly<Record<string, string | number>>;

/**
 * Builds a `t()` for a message object. `{name}` placeholders are replaced from
 * `params`; a placeholder with no matching param is left as-is, so a missing
 * value shows up visibly in the UI rather than crashing the page.
 */
export function translator<M extends Messages>(messages: M) {
  return (key: MessageKey<M>, params?: Params): string => {
    let node: string | Messages | undefined = messages;
    for (const part of key.split('.')) {
      node = typeof node === 'object' ? node[part] : undefined;
    }
    // Unreachable for well-typed keys; fall back to the key itself.
    if (typeof node !== 'string') return key;
    return node.replace(/\{(\w+)\}/g, (match, name: string) =>
      params && Object.hasOwn(params, name) ? String(params[name]) : match
    );
  };
}

export const t = translator(en);
