// The read tools (docs/design/MCP.md, "Tools"). Each fetches the holiday and
// the catalogue once, in parallel, runs the engine at holiday-local now, and
// renders what the app shows: meals by their labels, lists grouped as the
// trip page groups them, quantities in the display format with their units.
import { ApiError, type ApiClient } from '#lib/api/core.js';
import type { components } from '#lib/api/types.js';
import {
  SUITABILITY_CHOICES,
  searchIngredients,
  searchRecipes,
  type RecipeFilter,
  type SuitabilityChoice
} from '#lib/catalogue/search.js';
import { tagsInUse } from '#lib/catalogue/tags.js';
import { stockRows } from '#lib/plan/stock-rows.js';
import { compareTrips } from '#lib/plan/upcoming-trips.js';
import { compareIds, compareMealtimes } from '#lib/engine/events.js';
import {
  EPSILON,
  dateOf,
  plan as runEngine,
  type LocalDateTime,
  type Meal,
  type Plan
} from '#lib/engine/index.js';
import { engineCatalogue, engineFacts } from '#lib/engine/inputs.js';
import { formatDay } from '#lib/format/dates.js';
import { formatQuantity } from '#lib/format/quantity.js';
import { t } from '#lib/i18n/en.js';
import { isLocalDate } from '#lib/model/dates.js';
import { DIETARY_NEEDS, type DietaryNeed } from '#lib/model/diet.js';
import type { ShopSection } from '#lib/model/sections.js';
import { MEAL_SLOTS, type MealSlot } from '#lib/model/slots.js';
import { mealLabelOn } from '#lib/plan/meal-label.js';
import { daysLeftText, remainingAt } from '#lib/plan/freshness.js';
import { shoppingListGroups } from '#lib/plan/shopping-list.js';
import { localNow } from '#lib/stores/local-now.js';
import type { Replay } from './api.js';
import { guarded, jsonResult, ToolFailure } from './results.js';
import type { InputSchema, Tool } from './tools.js';
import { compactMealView, compareByTime, mealView, tripView, unfinishedTrips } from './views.js';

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

/** The argument as a `LocalDate`, `YYYY-MM-DD`, or a failure naming it. */
export function dateArg(args: Readonly<Record<string, unknown>>, name: string): string {
  const value = args[name];
  if (typeof value !== 'string' || !isLocalDate(value)) {
    throw new ToolFailure(`${name} must be a date, YYYY-MM-DD, such as 2027-01-03.`);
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

/** `get_meals`'s filters, checked before anything is fetched. */
function mealFilters(args: Readonly<Record<string, unknown>>) {
  const from = args.from === undefined ? undefined : dateArg(args, 'from');
  const to = args.to === undefined ? undefined : dateArg(args, 'to');
  if (from !== undefined && to !== undefined && to < from) {
    throw new ToolFailure('to can’t be before from.');
  }
  const { slot, compact = false } = args;
  if (slot !== undefined && !MEAL_SLOTS.includes(slot as MealSlot)) {
    throw new ToolFailure(`slot must be one of ${MEAL_SLOTS.join(', ')}.`);
  }
  if (typeof compact !== 'boolean') throw new ToolFailure('compact must be true or false.');
  return { from, to, slot: slot as MealSlot | undefined, compact };
}

/** `get_meals`: every meal and its mealtimes, labelled and ordered as the planner shows them. */
export function getMeals(replay: Replay, clock: Clock): Tool {
  return holidayTool(replay, clock, {
    name: 'get_meals',
    description:
      'List a holiday’s meals in the planner’s order. Each meal has its label (its name, else its recipe’s name, else its slot), its slot, its recipe’s name (null without one; recipeHidden: true when that recipe is hidden) and its mealtimes: each one’s ID, holiday-local time, label with slot and day ("Pancakes · Breakfast, Sat 2 Jan"), how many attendees are eating, and who: each attendee’s ID and name, in the holiday’s attendee order, with their dietaryNeeds if they have any, and away: true for anyone eating on a day they’re away (worth checking with the user). A mealtime whose recipe is unsuitable or adaptable for an eater’s dietary need has dietNotes: each such eater’s attendeeId and name, the need and the recipe’s suitability for it. They’re notes for whoever is cooking, not warnings. A mealtime with cooks has cooks: each cook’s ID and name, in the holiday’s attendee order, with away: true for one away that day; a cook needn’t be eating. A mealtime marked help yourself, where the eaters make their own, has helpYourself: true. Cooks and help yourself are only labels: they don’t change servings or shopping. from and to keep only the mealtimes on those days, and slot only that slot’s meals; compact leaves out who’s eating, keeping how many, the names of anyone away, the cooks’ names and helpYourself.',
    properties: {
      from: {
        type: 'string',
        description: 'Optional: the first day, YYYY-MM-DD; earlier mealtimes are left out.'
      },
      to: {
        type: 'string',
        description: 'Optional: the last day, YYYY-MM-DD; later mealtimes are left out.'
      },
      slot: { type: 'string', enum: MEAL_SLOTS, description: 'Optional: only this slot’s meals.' },
      compact: {
        type: 'boolean',
        description:
          'Optional: true leaves out each mealtime’s attendees, keeping eating, dietNotes, helpYourself, cooks as names only, and away: the names of anyone eating on a day they’re away.'
      }
    },
    check: mealFilters,
    render: ({ facts, recipes }, args) => {
      const { from, to, slot, compact } = mealFilters(args);
      const inRange = (at: string) => {
        const day = at.slice(0, 10);
        return (from === undefined || day >= from) && (to === undefined || day <= to);
      };
      const view = compact ? compactMealView : mealView;
      return {
        holiday: { id: facts.holiday.id, name: facts.holiday.name },
        meals: facts.meals
          .filter((meal) => slot === undefined || meal.slot === slot)
          .map((meal) => ({
            ...meal,
            mealtimes: meal.mealtimes.filter((each) => inRange(each.at)).sort(compareByTime)
          }))
          .filter((meal) => meal.mealtimes.length > 0 || (from === undefined && to === undefined))
          .sort(compareMeals)
          .map((meal) => view(meal, facts.attendees, recipes))
      };
    }
  });
}

/** `get_trips`: every shopping trip, by time. */
export function getTrips(replay: Replay, clock: Clock): Tool {
  return holidayTool(replay, clock, {
    name: 'get_trips',
    description:
      'List a holiday’s shopping trips by time: each one’s ID, name, holiday-local time, the shop sections it covers, its status (planned until the shopper finishes it in the app, then done), whether its time has passed while it’s still planned (notFinished), and how many items are on its list.',
    render: ({ facts, plan }) => ({
      trips: [...facts.trips].sort(compareTrips).map((trip) => tripView(trip, plan))
    })
  });
}

/** `get_shopping_list`: one trip's list, by shop section, with what's been recorded. */
export function getShoppingList(replay: Replay, clock: Clock): Tool {
  return holidayTool(replay, clock, {
    name: 'get_shopping_list',
    description:
      'A shopping trip’s list, grouped by shop section in the shop’s order. Each line has the ingredient, what the plan lists to buy (null for an extra purchase that isn’t on the list), what’s been recorded as bought on this trip (null for nothing), and its state: unrecorded, got, short (got less than listed), extra, notBought (nothing bought on a done trip), or notGetting (the shopper chose not to get it on this trip, or not to get any more of it, and less than listed was got). A line the shopper marked has notGetting: true, whatever its state, and still shows what was listed and recorded; the shopper marks it in the app.',
    properties: {
      tripId: { type: 'string', description: 'The trip’s ID, from get_trips.' }
    },
    required: ['tripId'],
    check: (args) => stringArg(args, 'tripId', 'a trip’s ID from get_trips'),
    render: (loaded, args) => {
      const tripId = args.tripId as string;
      const trip = loaded.facts.trips.find((each) => each.id === tripId);
      if (!trip) {
        throw new ToolFailure(noSuchTrip(tripId));
      }
      return {
        trip: {
          id: trip.id,
          name: trip.name,
          at: trip.at,
          status: trip.status,
          notFinished: unfinishedTrips(loaded.plan).has(trip.id)
        },
        sections: listSections(trip, loaded)
      };
    }
  });
}

/**
 * A trip's list as get_shopping_list shows it: by shop section, with what's
 * been recorded, and `notGetting: true` on a line the shopper marked not
 * getting on this trip (straight from the facts: two marks mean one).
 */
function listSections(trip: Schemas['ShoppingTrip'], { facts, catalogue, plan }: Loaded) {
  const groups = shoppingListGroups(plan.shoppingLists.get(trip.id) ?? [], catalogue.ingredients, {
    tripId: trip.id,
    status: trip.status,
    stockChanges: facts.stockChanges
  });
  const marked = new Set(
    facts.stockChanges.flatMap((change) =>
      change.kind === 'notGetting' && change.tripId === trip.id ? [change.ingredientId] : []
    )
  );
  return groups.map((group) => ({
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
      text: row.text,
      ...(marked.has(row.ingredient.id) ? { notGetting: true } : {})
    }))
  }));
}

/** `get_holiday_shopping`: every trip's list at once, by time. */
export function getHolidayShopping(replay: Replay, clock: Clock): Tool {
  return holidayTool(replay, clock, {
    name: 'get_holiday_shopping',
    description:
      'Every shopping trip’s list on a holiday, in one call: the trips by time, each as get_trips shows it, with its list as get_shopping_list shows it, grouped by shop section in the shop’s order. A trip with nothing on its list has no sections.',
    render: (loaded) => ({
      trips: [...loaded.facts.trips].sort(compareTrips).map((trip) => ({
        trip: tripView(trip, loaded.plan),
        sections: listSections(trip, loaded)
      }))
    })
  });
}

/** A mealtime's meal label and an ingredient's name and unit, as the shortfall tools name them. */
function named(
  { recipes, ingredients }: Pick<Loaded, 'recipes' | 'ingredients'>,
  meals: ReadonlyMap<string, Schemas['Meal']>,
  ids: { readonly mealId: string; readonly mealtimeId: string; readonly ingredientId: string }
) {
  const meal = meals.get(ids.mealId);
  const mealtime = meal?.mealtimes.find((each) => each.id === ids.mealtimeId);
  const ingredient = ingredients.get(ids.ingredientId);
  return {
    meal: meal
      ? mealLabelOn(meal, mealtime ?? null, recipes)
      : t('overview.shortfalls.unknownMeal'),
    name: ingredient?.name ?? t('overview.shortfalls.unknownIngredient'),
    unit: ingredient?.unit ?? ''
  };
}

/**
 * `get_shortfalls`: every mealtime that runs short, and of what; and, as
 * freshness advice, upcoming mealtimes using stock that may be off, and
 * stock that goes off unused from today on.
 */
export function getShortfalls(replay: Replay, clock: Clock): Tool {
  return holidayTool(replay, clock, {
    name: 'get_shortfalls',
    description:
      'List a holiday’s shortfalls in time order: each mealtime that won’t have enough of an ingredient. Each names the meal by its label with slot and day, the mealtime’s time, the ingredient, how much is needed, available and missing, and whether the mealtime is already past. Also, for ingredients with a keep time (the days they keep after buying; stock is used oldest first): staleUses, each upcoming mealtime using stock that may be off by then, in time order, with the meal’s label, the mealtime’s time, the ingredient, how much of it may be off, and offFrom, the date it may be off from; and goesOffUnused, stock that will still be left at the end of its good through date (from today on, within the holiday’s dates), with how much, when it was added and that date. Freshness is advice only: stale stock still counts as stock, and it never changes shopping lists or shortfalls.',
    render: (loaded) => {
      const { facts, ingredients, plan, now } = loaded;
      const meals = new Map(facts.meals.map((meal) => [meal.id, meal]));
      const today = dateOf(now);
      return {
        shortfalls: plan.shortfalls.map((shortfall) => {
          const { meal, name, unit } = named(loaded, meals, shortfall);
          return {
            meal,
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
        }),
        staleUses: plan.staleUses
          .filter((use) => !use.past)
          .map((use) => {
            const { meal, name, unit } = named(loaded, meals, use);
            return {
              meal,
              mealId: use.mealId,
              mealtimeId: use.mealtimeId,
              at: use.at,
              ingredientId: use.ingredientId,
              ingredient: name,
              quantity: amount(use.quantity, unit),
              offFrom: use.offFrom,
              text: daysLeftText(use.offFrom, dateOf(use.at))
            };
          }),
        goesOffUnused: plan.goesOff
          .filter((off) => off.goodThrough >= today)
          .map((off) => {
            const ingredient = ingredients.get(off.ingredientId);
            return {
              ingredientId: off.ingredientId,
              ingredient: ingredient?.name ?? t('overview.shortfalls.unknownIngredient'),
              quantity: amount(off.quantity, ingredient?.unit ?? ''),
              added: off.batchAt,
              goodThrough: off.goodThrough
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
      'Projected stock for a holiday at a holiday-local time (default: now), grouped by shop section: each ingredient with some in stock then, or still to be used, with its quantity, and when it will next run short if it will. An ingredient with a keep time (how many days it keeps after it’s bought) also has its batches with stock left then, oldest first, since stock is used oldest first: each batch’s quantity, when it was added, its good through date, and mayBeOff: true when it may be off by then (from the day after its good through date). Freshness is advice only: stock that may be off still counts.',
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
      const day = dateOf(at);
      const batchesOf = (ingredient: Schemas['Ingredient']) => {
        const left = remainingAt(plan.batches.get(ingredient.id), at);
        return left.length === 0
          ? {}
          : {
              batches: left.map(({ batch, quantity }) => ({
                added: batch.at,
                quantity: amount(quantity, ingredient.unit),
                goodThrough: batch.goodThrough,
                mayBeOff: batch.offFrom <= day
              }))
            };
      };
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
              : {}),
            ...batchesOf(ingredient)
          }))
        }))
      };
    }
  });
}

const defaultLimit = 10;
const maxLimit = 50;

const needList = DIETARY_NEEDS.join(', ');
const choiceList = `${SUITABILITY_CHOICES.slice(0, -1).join(', ')} or ${SUITABILITY_CHOICES.at(-1)}`;

/**
 * The `suitability` filter, checked as create_recipe checks its suitability:
 * each key a dietary need, each value a non-empty list of choices.
 */
function suitabilityFilterArg(value: unknown): RecipeFilter['suitability'] {
  if (value === undefined) return undefined;
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    throw new ToolFailure(
      `suitability must be an object from dietary need (${needList}) to a list of ${choiceList}.`
    );
  }
  const checked: Partial<Record<DietaryNeed, SuitabilityChoice[]>> = {};
  for (const [need, each] of Object.entries(value as Readonly<Record<string, unknown>>)) {
    if (!DIETARY_NEEDS.includes(need as DietaryNeed)) {
      throw new ToolFailure(`suitability: ${need} isn’t a dietary need; use ${needList}.`);
    }
    if (
      !Array.isArray(each) ||
      each.length === 0 ||
      !each.every((choice) => SUITABILITY_CHOICES.includes(choice as SuitabilityChoice))
    ) {
      throw new ToolFailure(`suitability.${need} must be a non-empty list of ${choiceList}.`);
    }
    checked[need as DietaryNeed] = each as SuitabilityChoice[];
  }
  return checked;
}

/** The `tags` filter: a list of tags, every one needed. */
function tagsFilterArg(value: unknown): string[] | undefined {
  if (value === undefined) return undefined;
  if (!Array.isArray(value) || !value.every((tag) => typeof tag === 'string')) {
    throw new ToolFailure('tags must be a list of tags, such as ["BBQ"].');
  }
  return value;
}

/** `search_catalogue`: recipes and ingredients by fuzzy name, as the pickers find them. */
export function searchCatalogue(replay: Replay): Tool {
  return {
    name: 'search_catalogue',
    description:
      'Search the shared catalogue’s recipes and ingredients by name (recipes by tag too), forgiving typos, best match first, as the app’s pickers do. With no query (or an empty one), lists everything, by name. suitability keeps only the recipes matching every dietary need it names, such as { "vegetarian": ["suits", "adaptable"] }, and tags keeps only the recipes with every tag listed, ignoring case; with either, the answer has recipes only. Hidden items are left out unless includeHidden is true, which adds them flagged hidden: true, to find one to show again with update_recipe or update_ingredient. Recipes come with their servings, suitability (a need left out is not set) and tags; recipeTags lists the tags in use, by name (hidden recipes’ only with includeHidden); ingredients with their unit, shop section and keepsDays (their keep time: how many days they keep after buying) when they have one. moreRecipes: true means more recipes matched than the limit: narrow the search or raise the limit.',
    inputSchema: {
      type: 'object',
      properties: {
        query: {
          type: 'string',
          description: 'Optional: part of a name, such as "tomato". Leave out to list everything.'
        },
        suitability: {
          type: 'object',
          description: `Optional: recipes only, keeping those whose suitability for each dietary need named (${needList}) is one of those listed: ${choiceList} (notSet: the need is left out). Needs left out don’t filter.`,
          properties: Object.fromEntries(
            DIETARY_NEEDS.map((need) => [
              need,
              {
                type: 'array',
                items: { type: 'string', enum: SUITABILITY_CHOICES },
                minItems: 1
              }
            ])
          ),
          additionalProperties: false
        },
        tags: {
          type: 'array',
          items: { type: 'string' },
          description:
            'Optional: recipes only, keeping those with every tag listed, ignoring case, such as ["Breakfast", "Quick"]. recipeTags lists the tags in use.'
        },
        limit: {
          type: 'integer',
          minimum: 1,
          maximum: maxLimit,
          description: `At most this many recipes, and as many ingredients. Defaults to ${defaultLimit}.`
        },
        includeHidden: {
          type: 'boolean',
          description:
            'Optional: true to include hidden recipes and ingredients, flagged hidden: true.'
        }
      },
      additionalProperties: false
    },
    annotations: readOnly,
    run: (args, caller) =>
      guarded(async () => {
        const { query = '', limit = defaultLimit, includeHidden = false } = args;
        if (typeof query !== 'string') throw new ToolFailure('query must be some text.');
        if (
          typeof limit !== 'number' ||
          !Number.isInteger(limit) ||
          limit < 1 ||
          limit > maxLimit
        ) {
          throw new ToolFailure(`limit must be a whole number from 1 to ${maxLimit}.`);
        }
        if (typeof includeHidden !== 'boolean') {
          throw new ToolFailure('includeHidden must be true or false.');
        }
        const wanted = suitabilityFilterArg(args.suitability);
        const wantedTags = tagsFilterArg(args.tags);
        const recipesOnly = wanted !== undefined || wantedTags !== undefined;
        const flag = (deleted: boolean) => (deleted ? { hidden: true } : {});
        const catalogue = await replay(caller.token).get('/catalogue');
        // One more than the limit, to tell whether the limit cut the list short.
        const found = searchRecipes(catalogue.recipes, query, {
          limit: limit + 1,
          includeHidden,
          filter: { suitability: wanted, tags: wantedTags }
        });
        return jsonResult({
          recipes: found
            .slice(0, limit)
            .map(({ id, name, servings, suitability, tags, deleted }) => ({
              id,
              name,
              servings,
              suitability,
              tags,
              ...flag(deleted)
            })),
          recipeTags: tagsInUse(catalogue.recipes, { includeHidden }),
          ...(found.length > limit ? { moreRecipes: true } : {}),
          ...(recipesOnly
            ? {}
            : {
                ingredients: searchIngredients(catalogue.ingredients, query, {
                  limit,
                  includeHidden
                }).map(({ id, name, unit, shopSection, keepsDays, deleted }) => ({
                  id,
                  name,
                  unit,
                  section: sectionName(shopSection),
                  ...(keepsDays === undefined ? {} : { keepsDays }),
                  ...flag(deleted)
                }))
              })
        });
      })
  };
}
