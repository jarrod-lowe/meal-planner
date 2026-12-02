// The read tools (docs/design/MCP.md, "Tools"). Each fetches the holiday and
// the catalogue once, in parallel, runs the engine at holiday-local now, and
// renders what the app shows: meals by their labels, lists grouped as the
// trip page groups them, quantities in the display format with their units.
import { ApiError, type ApiClient } from '#lib/api/core.js';
import type { components } from '#lib/api/types.js';
import { searchIngredients, searchRecipes } from '#lib/catalogue/search.js';
import { stockRows } from '#lib/plan/stock-rows.js';
import { compareTrips } from '#lib/plan/upcoming-trips.js';
import { compareIds, compareMealtimes } from '#lib/engine/events.js';
import {
  EPSILON,
  plan as runEngine,
  type LocalDateTime,
  type Meal,
  type Plan
} from '#lib/engine/index.js';
import { engineCatalogue, engineFacts } from '#lib/engine/inputs.js';
import { formatDay } from '#lib/format/dates.js';
import { formatQuantity } from '#lib/format/quantity.js';
import { t } from '#lib/i18n/en.js';
import { isAwayOn } from '#lib/model/away.js';
import { DIETARY_NEEDS } from '#lib/model/diet.js';
import { eaters, servings } from '#lib/model/meals.js';
import type { ShopSection } from '#lib/model/sections.js';
import { mealLabel, mealLabelOn } from '#lib/plan/meal-label.js';
import { shoppingListGroups, tripSectionsText } from '#lib/plan/shopping-list.js';
import { localNow } from '#lib/stores/local-now.js';
import type { Replay } from './api.js';
import { guarded, jsonResult, ToolFailure } from './results.js';
import type { InputSchema, Tool } from './tools.js';

type Schemas = components['schemas'];

/** The current time; the Lambda's clock outside tests. */
export type Clock = () => Date;

export const holidayIdProperty = {
  type: 'string',
  description: 'The holiday’s ID, from list_holidays.'
} as const;

const readOnly = { readOnlyHint: true } as const;

/** The argument as a non-empty string, or a failure naming it. */
function stringArg(args: Readonly<Record<string, unknown>>, name: string, what: string): string {
  const value = args[name];
  if (typeof value !== 'string' || value.trim() === '') {
    throw new ToolFailure(`${name} is required: ${what}.`);
  }
  return value;
}

const holidayIdArg = (args: Readonly<Record<string, unknown>>) =>
  stringArg(args, 'holidayId', 'a holiday’s ID from list_holidays');

/** A holiday the API won't show: missing, not a member, or a malformed ID. */
export const noSuchHoliday = (holidayId: string) =>
  `No such holiday: ${holidayId}. It may not exist, or you may not be a member of it; list_holidays shows yours.`;

/** A trip ID the holiday doesn't have. */
export const noSuchTrip = (tripId: string) =>
  `No such trip on this holiday: ${tripId}. get_trips lists the holiday’s trips.`;

interface Loaded {
  readonly facts: Schemas['HolidayFacts'];
  readonly catalogue: Schemas['Catalogue'];
  readonly recipes: ReadonlyMap<string, Schemas['Recipe']>;
  readonly ingredients: ReadonlyMap<string, Schemas['Ingredient']>;
  readonly now: LocalDateTime;
  readonly plan: Plan;
}

/**
 * The holiday and the catalogue, fetched together, and the plan at
 * holiday-local now. A holiday the API won't show (missing, not a member, or
 * a malformed ID) is "no such holiday".
 */
async function load(api: ApiClient, holidayId: string, clock: Clock): Promise<Loaded> {
  const [facts, catalogue] = await Promise.all([
    api.get('/holidays/{holidayId}', { holidayId }).catch((error: unknown) => {
      if (error instanceof ApiError && [400, 403, 404].includes(error.status)) {
        throw new ToolFailure(noSuchHoliday(holidayId));
      }
      throw error;
    }),
    api.get('/catalogue')
  ]);
  const now = localNow(clock(), facts.holiday.timeZone);
  return {
    facts,
    catalogue,
    recipes: new Map(catalogue.recipes.map((recipe) => [recipe.id, recipe])),
    ingredients: new Map(catalogue.ingredients.map((item) => [item.id, item])),
    now,
    plan: runEngine(engineFacts(facts), engineCatalogue(catalogue), now)
  };
}

/** A read tool on one holiday: `holidayId` first, then its own arguments. */
function holidayTool(
  replay: Replay,
  clock: Clock,
  tool: {
    name: string;
    description: string;
    properties?: InputSchema['properties'];
    required?: readonly string[];
    render(loaded: Loaded, args: Readonly<Record<string, unknown>>): unknown;
    /** Checks the tool's own arguments before anything is fetched. */
    check?(args: Readonly<Record<string, unknown>>): void;
  }
): Tool {
  return {
    name: tool.name,
    description: tool.description,
    inputSchema: {
      type: 'object',
      properties: { holidayId: holidayIdProperty, ...tool.properties },
      required: ['holidayId', ...(tool.required ?? [])],
      additionalProperties: false
    },
    annotations: readOnly,
    run: (args, caller) =>
      guarded(async () => {
        const holidayId = holidayIdArg(args);
        tool.check?.(args);
        const loaded = await load(replay(caller.token), holidayId, clock);
        return jsonResult(tool.render(loaded, args));
      })
  };
}

/** "625 g": a quantity in the display format, with its unit. */
export const amount = (quantity: number, unit: string) =>
  t('stock.quantity', { quantity: formatQuantity(quantity), unit });

const sectionName = (section: ShopSection) => t(`shopSections.${section}`);

/** The trips the engine flags as past and still planned. */
const unfinishedTrips = (plan: Plan) =>
  new Set(plan.warnings.flatMap((w) => (w.code === 'trip-not-finished' ? [w.tripId] : [])));

/** Mealtimes by time, then by the planner's tie-break (slot, meal, mealtime). */
function compareMeals(a: Meal, b: Meal): number {
  const x = a.mealtimes[0];
  const y = b.mealtimes[0];
  if (!x || !y) return (x ? 0 : 1) - (y ? 0 : 1) || compareIds(a.id, b.id);
  if (x.at !== y.at) return x.at < y.at ? -1 : 1;
  return compareMealtimes(
    { slot: a.slot, mealId: a.id, mealtimeId: x.id },
    { slot: b.slot, mealId: b.id, mealtimeId: y.id }
  );
}

/**
 * A mealtime's diet notes (DESIGN §2.3): each eater, in attendee order, with a
 * need the recipe marks unsuitable or adaptable, needs in the app's order. A
 * need the recipe suits or hasn't set gives no note; no recipe, no notes.
 * Notes for the cook, never warnings.
 */
function mealtimeDietNotes(
  eating: readonly Schemas['Attendee'][],
  recipe: Schemas['Recipe'] | undefined
) {
  if (!recipe) return [];
  return eating.flatMap((attendee) =>
    DIETARY_NEEDS.flatMap((need) => {
      const suitability = recipe.suitability[need];
      return attendee.dietaryNeeds.includes(need) &&
        (suitability === 'unsuitable' || suitability === 'adaptable')
        ? [{ attendeeId: attendee.id, name: attendee.name, need, suitability }]
        : [];
    })
  );
}

/** `get_meals`: every meal and its mealtimes, labelled and ordered as the planner shows them. */
export function getMeals(replay: Replay, clock: Clock): Tool {
  return holidayTool(replay, clock, {
    name: 'get_meals',
    description:
      'List a holiday’s meals in the planner’s order. Each meal has its label (its name, else its recipe’s name, else its slot), its slot, its recipe’s name (null without one) and its mealtimes: each one’s ID, holiday-local time, label with slot and day ("Pancakes · Breakfast, Sat 2 Jan"), how many attendees are eating, and who: each attendee’s ID and name, in the holiday’s attendee order, with their dietaryNeeds if they have any, and away: true for anyone eating on a day they’re away (worth checking with the user). A mealtime whose recipe is unsuitable or adaptable for an eater’s dietary need has dietNotes: each such eater’s attendeeId and name, the need and the recipe’s suitability for it. They’re notes for the cook, not warnings.',
    render: ({ facts, recipes }) => ({
      holiday: { id: facts.holiday.id, name: facts.holiday.name },
      meals: facts.meals
        .map((meal) => ({
          ...meal,
          mealtimes: [...meal.mealtimes].sort(
            (a, b) => (a.at < b.at ? -1 : a.at > b.at ? 1 : 0) || compareIds(a.id, b.id)
          )
        }))
        .sort(compareMeals)
        .map((meal) => ({
          id: meal.id,
          label: mealLabel(meal, recipes),
          slot: meal.slot,
          recipe: (meal.recipeId === null ? undefined : recipes.get(meal.recipeId))?.name ?? null,
          mealtimes: meal.mealtimes.map((mealtime) => {
            const eating = eaters(mealtime, facts.attendees);
            const notes = mealtimeDietNotes(
              eating,
              meal.recipeId === null ? undefined : recipes.get(meal.recipeId)
            );
            return {
              id: mealtime.id,
              at: mealtime.at,
              label: mealLabelOn(meal, mealtime, recipes),
              eating: servings(mealtime, facts.attendees),
              attendees: eating.map((attendee) => ({
                id: attendee.id,
                name: attendee.name,
                ...(attendee.dietaryNeeds.length > 0
                  ? {
                      dietaryNeeds: DIETARY_NEEDS.filter((need) =>
                        attendee.dietaryNeeds.includes(need)
                      )
                    }
                  : {}),
                ...(isAwayOn(attendee, mealtime.at.slice(0, 10)) ? { away: true } : {})
              })),
              ...(notes.length > 0 ? { dietNotes: notes } : {})
            };
          })
        }))
    })
  });
}

/** `get_trips`: every shopping trip, by time. */
export function getTrips(replay: Replay, clock: Clock): Tool {
  return holidayTool(replay, clock, {
    name: 'get_trips',
    description:
      'List a holiday’s shopping trips by time: each one’s ID, name, holiday-local time, the shop sections it covers, its status (planned until the shopper finishes it in the app, then done), whether its time has passed while it’s still planned (notFinished), and how many items are on its list.',
    render: ({ facts, plan }) => {
      const unfinished = unfinishedTrips(plan);
      return {
        trips: [...facts.trips].sort(compareTrips).map((trip) => ({
          id: trip.id,
          name: trip.name,
          at: trip.at,
          sections: tripSectionsText(trip.sections),
          status: trip.status,
          notFinished: unfinished.has(trip.id),
          items: plan.shoppingLists.get(trip.id)?.length ?? 0
        }))
      };
    }
  });
}

/** `get_shopping_list`: one trip's list, by shop section, with what's been recorded. */
export function getShoppingList(replay: Replay, clock: Clock): Tool {
  return holidayTool(replay, clock, {
    name: 'get_shopping_list',
    description:
      'A shopping trip’s list, grouped by shop section in the shop’s order. Each line has the ingredient, what the plan lists to buy (null for an extra purchase that isn’t on the list), what’s been recorded as bought on this trip (null for nothing), and its state: unrecorded, got, short (got less than listed), extra, or notBought (nothing bought on a done trip).',
    properties: {
      tripId: { type: 'string', description: 'The trip’s ID, from get_trips.' }
    },
    required: ['tripId'],
    check: (args) => stringArg(args, 'tripId', 'a trip’s ID from get_trips'),
    render: ({ facts, catalogue, plan }, args) => {
      const tripId = args.tripId as string;
      const trip = facts.trips.find((each) => each.id === tripId);
      if (!trip) {
        throw new ToolFailure(noSuchTrip(tripId));
      }
      const groups = shoppingListGroups(
        plan.shoppingLists.get(trip.id) ?? [],
        catalogue.ingredients,
        {
          tripId: trip.id,
          status: trip.status,
          stockChanges: facts.stockChanges
        }
      );
      return {
        trip: {
          id: trip.id,
          name: trip.name,
          at: trip.at,
          status: trip.status,
          notFinished: unfinishedTrips(plan).has(trip.id)
        },
        sections: groups.map((group) => ({
          section: sectionName(group.section),
          lines: group.lines.map((row) => ({
            ingredientId: row.ingredient.id,
            ingredient: row.ingredient.name,
            listed: row.line.listQuantity > EPSILON ? row.quantity : null,
            recorded:
              row.line.recordedQuantity > EPSILON
                ? amount(row.line.recordedQuantity, row.ingredient.unit)
                : null,
            state: row.state,
            text: row.text
          }))
        }))
      };
    }
  });
}

/** `get_shortfalls`: every mealtime that runs short, and of what. */
export function getShortfalls(replay: Replay, clock: Clock): Tool {
  return holidayTool(replay, clock, {
    name: 'get_shortfalls',
    description:
      'List a holiday’s shortfalls in time order: each mealtime that won’t have enough of an ingredient. Each names the meal by its label with slot and day, the mealtime’s time, the ingredient, how much is needed, available and missing, and whether the mealtime is already past.',
    render: ({ facts, recipes, ingredients, plan }) => {
      const meals = new Map(facts.meals.map((meal) => [meal.id, meal]));
      return {
        shortfalls: plan.shortfalls.map((shortfall) => {
          const meal = meals.get(shortfall.mealId);
          const mealtime = meal?.mealtimes.find((each) => each.id === shortfall.mealtimeId);
          const ingredient = ingredients.get(shortfall.ingredientId);
          const name = ingredient?.name ?? t('overview.shortfalls.unknownIngredient');
          const unit = ingredient?.unit ?? '';
          return {
            meal: meal
              ? mealLabelOn(meal, mealtime ?? null, recipes)
              : t('overview.shortfalls.unknownMeal'),
            mealId: shortfall.mealId,
            mealtimeId: shortfall.mealtimeId,
            at: shortfall.at,
            ingredientId: shortfall.ingredientId,
            ingredient: name,
            needed: amount(shortfall.needed, unit),
            available: amount(shortfall.available, unit),
            missing: amount(shortfall.missing, unit),
            past: shortfall.past,
            text: t('overview.shortfalls.line', {
              missing: formatQuantity(shortfall.missing),
              unit,
              ingredient: name,
              needed: formatQuantity(shortfall.needed),
              available: formatQuantity(shortfall.available)
            })
          };
        })
      };
    }
  });
}

const localDateTime = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/;

/** A holiday-local `YYYY-MM-DDTHH:mm`, or a failure saying so. */
export function atArg(value: unknown): LocalDateTime {
  const match = typeof value === 'string' ? localDateTime.exec(value) : null;
  const [month, day, hour, minute] = (match?.slice(2) ?? []).map(Number);
  if (
    !match ||
    month === undefined ||
    day === undefined ||
    hour === undefined ||
    minute === undefined ||
    month < 1 ||
    month > 12 ||
    day < 1 ||
    day > 31 ||
    hour > 23 ||
    minute > 59
  ) {
    throw new ToolFailure(
      'at must be a holiday-local time as YYYY-MM-DDTHH:mm, such as 2027-01-02T18:00.'
    );
  }
  return value as LocalDateTime;
}

/** `get_stock`: projected stock per ingredient at a time, by shop section. */
export function getStock(replay: Replay, clock: Clock): Tool {
  return holidayTool(replay, clock, {
    name: 'get_stock',
    description:
      'Projected stock for a holiday at a holiday-local time (default: now), grouped by shop section: each ingredient with some in stock then, or still to be used, with its quantity, and when it will next run short if it will.',
    properties: {
      at: {
        type: 'string',
        description: 'A holiday-local time, YYYY-MM-DDTHH:mm. Defaults to now.'
      }
    },
    check: (args) => {
      if (args.at !== undefined) atArg(args.at);
    },
    render: ({ catalogue, plan, now }, args) => {
      const at = args.at === undefined ? now : atArg(args.at);
      return {
        at,
        sections: stockRows(plan, catalogue.ingredients, at).map((group) => ({
          section: sectionName(group.section),
          ingredients: group.rows.map(({ ingredient, balance, shortfall }) => ({
            ingredientId: ingredient.id,
            ingredient: ingredient.name,
            quantity: amount(balance, ingredient.unit),
            ...(shortfall
              ? {
                  shortfall: t('stock.shortBy', {
                    missing: formatQuantity(shortfall.missing),
                    unit: ingredient.unit,
                    day: formatDay(shortfall.at.slice(0, 10))
                  })
                }
              : {})
          }))
        }))
      };
    }
  });
}

const defaultLimit = 10;
const maxLimit = 50;

/** `search_catalogue`: recipes and ingredients by fuzzy name, as the pickers find them. */
export function searchCatalogue(replay: Replay): Tool {
  return {
    name: 'search_catalogue',
    description:
      'Search the shared catalogue’s recipes and ingredients by name, forgiving typos, best match first, as the app’s pickers do. Hidden items are left out. Recipes come with their servings; ingredients with their unit and shop section. An empty query lists everything, by name.',
    inputSchema: {
      type: 'object',
      properties: {
        query: { type: 'string', description: 'Part of a name, such as "tomato".' },
        limit: {
          type: 'integer',
          minimum: 1,
          maximum: maxLimit,
          description: `At most this many recipes, and as many ingredients. Defaults to ${defaultLimit}.`
        }
      },
      required: ['query'],
      additionalProperties: false
    },
    annotations: readOnly,
    run: (args, caller) =>
      guarded(async () => {
        const { query, limit = defaultLimit } = args;
        if (typeof query !== 'string') throw new ToolFailure('query is required: some text.');
        if (
          typeof limit !== 'number' ||
          !Number.isInteger(limit) ||
          limit < 1 ||
          limit > maxLimit
        ) {
          throw new ToolFailure(`limit must be a whole number from 1 to ${maxLimit}.`);
        }
        const catalogue = await replay(caller.token).get('/catalogue');
        return jsonResult({
          recipes: searchRecipes(catalogue.recipes, query, { limit }).map(
            ({ id, name, servings }) => ({ id, name, servings })
          ),
          ingredients: searchIngredients(catalogue.ingredients, query, { limit }).map(
            ({ id, name, unit, shopSection }) => ({
              id,
              name,
              unit,
              section: sectionName(shopSection)
            })
          )
        });
      })
  };
}
