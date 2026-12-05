// The meal tools (docs/design/MCP.md, "Tools"): `update_meal`, through
// `PUT /holidays/{holidayId}/meals/{id}`. A patch read and written under the
// meal's version, saved as the meal editor saves (`mealFields`): the name
// trimmed, attendees in the holiday's order. Mealtimes keep the editor's
// shape (docs/plans/MCP_TOOLS.md, question 1): `time` moves every one.
import type { ApiClient } from '#lib/api/core.js';
import type { components } from '#lib/api/types.js';
import { mealFields } from '#lib/components/meal-draft.js';
import { maxNameLength } from '#lib/components/names.js';
import { MEAL_SLOTS, type MealSlot } from '#lib/model/slots.js';
import type { Replay } from './api.js';
import { atArg, holidayIdProperty } from './reads.js';
import { jsonResult, ToolFailure } from './results.js';
import type { Tool } from './tools.js';
import { mealView } from './views.js';
import { onHoliday, updating, uuidArg, uuidPattern, writing } from './writes.js';

type Schemas = components['schemas'];
type Args = Readonly<Record<string, unknown>>;

/** A meal ID the holiday doesn't have. */
export const noSuchMeal = (mealId: string) =>
  `No such meal on this holiday: ${mealId}. get_meals lists the holiday’s meals.`;

const timePattern = /^([01]\d|2[0-3]):[0-5]\d$/u;

const mealIdProperty = {
  type: 'string',
  description: 'The meal’s ID, from get_meals.'
} as const;

/** A meal's new name: trimmed, and `null` or `""` clears it. */
function mealNameArg(value: unknown): string {
  if (value === null || value === '') return '';
  const trimmed = typeof value === 'string' ? value.trim() : '';
  if (trimmed === '' || trimmed.length > maxNameLength) {
    throw new ToolFailure(
      `name must be a name of 1 to ${maxNameLength} characters, or null or "" to clear it.`
    );
  }
  return trimmed;
}

/** The changes `update_meal` is asked for, checked before anything is read. */
function mealChanges(args: Args) {
  const name = args.name === undefined ? undefined : mealNameArg(args.name);
  const { slot, time } = args;
  if (slot !== undefined && !MEAL_SLOTS.includes(slot as MealSlot)) {
    throw new ToolFailure(`slot must be one of ${MEAL_SLOTS.join(', ')}.`);
  }
  const recipeId =
    args.recipeId === undefined || args.recipeId === null
      ? args.recipeId
      : uuidArg(args, 'recipeId', 'a recipe’s ID from search_catalogue, or null to remove it');
  if (time !== undefined && (typeof time !== 'string' || !timePattern.test(time))) {
    throw new ToolFailure('time must be HH:mm, such as 18:30.');
  }
  if (name === undefined && slot === undefined && recipeId === undefined && time === undefined) {
    throw new ToolFailure('Nothing to change: give a name, slot, recipeId or time.');
  }
  return {
    name,
    slot: slot as MealSlot | undefined,
    recipeId,
    time
  };
}

interface MealRead {
  readonly facts: Schemas['HolidayFacts'];
  readonly recipes: ReadonlyMap<string, Schemas['Recipe']>;
  readonly meal: Schemas['Meal'];
}

/** The holiday, the catalogue's recipes and the meal `mealId`, or a failure naming the read to use. */
async function readMeal(api: ApiClient, holidayId: string, mealId: string): Promise<MealRead> {
  const [facts, catalogue] = await Promise.all([
    onHoliday(holidayId, () => api.get('/holidays/{holidayId}', { holidayId })),
    api.get('/catalogue')
  ]);
  const meal = facts.meals.find((each) => each.id === mealId);
  if (!meal) throw new ToolFailure(noSuchMeal(mealId));
  return {
    facts,
    recipes: new Map(catalogue.recipes.map((recipe) => [recipe.id, recipe])),
    meal
  };
}

/**
 * Fails unless `recipeId` is in the catalogue and not hidden, as the pickers
 * offer them. A meal may keep the hidden recipe it has.
 */
function requireRecipe(
  recipes: ReadonlyMap<string, Schemas['Recipe']>,
  recipeId: string,
  meal: Schemas['Meal']
): void {
  if (recipeId === meal.recipeId) return;
  const recipe = recipes.get(recipeId);
  if (!recipe) {
    throw new ToolFailure(`No recipe has the ID ${recipeId}; search_catalogue finds recipes.`);
  }
  if (recipe.deleted) {
    throw new ToolFailure(
      `The recipe ${recipe.name} is hidden, so it can’t be put on a meal; search_catalogue finds the recipes that aren’t.`
    );
  }
}

/**
 * Saves `meal` with `changes` as the meal editor saves it, under the version
 * read, and answers with the meal as `get_meals` shows it.
 */
async function saveMeal(
  api: ApiClient,
  holidayId: string,
  { facts, recipes, meal }: MealRead,
  changes: {
    readonly name?: string;
    readonly slot?: MealSlot;
    readonly recipeId?: string | null;
    readonly mealtimes?: readonly Schemas['Mealtime'][];
  },
  tool: string
) {
  const fields = mealFields(
    {
      name: changes.name ?? meal.name,
      slot: changes.slot ?? meal.slot,
      recipeId: changes.recipeId === undefined ? meal.recipeId : changes.recipeId,
      // Several days sends every mealtime as it is.
      several: true,
      date: '',
      to: '',
      time: '',
      mealtimes: (changes.mealtimes ?? meal.mealtimes).map(({ id, at, attendeeIds }) => ({
        id,
        at,
        attendeeIds: [...attendeeIds]
      })),
      removedDays: []
    },
    facts.attendees
  );
  const saved = await updating('meal', tool, () =>
    api.put(
      '/holidays/{holidayId}/meals/{id}',
      { holidayId, id: meal.id },
      { ...fields, version: meal.version }
    )
  );
  return jsonResult({ meal: mealView(saved, facts.attendees, recipes) });
}

/** `update_meal`: changes to a meal's name, slot, recipe or time, under its version. */
export function updateMeal(replay: Replay): Tool {
  return {
    name: 'update_meal',
    description:
      'Change a meal: its name (null or "" clears it, so it goes by its recipe’s name, else its slot), slot, recipe (null removes it) or time. A new time moves every mealtime of the meal to that time on its own day, as the app’s meal editor does; update_mealtime changes who’s eating at one mealtime. Leaves the rest as it is. The recipe must be in the catalogue and not hidden (search_catalogue finds recipes); a meal keeps the hidden recipe it has. Returns the meal as get_meals shows it.',
    inputSchema: {
      type: 'object',
      properties: {
        holidayId: holidayIdProperty,
        mealId: mealIdProperty,
        name: {
          type: ['string', 'null'],
          description: `A new name, up to ${maxNameLength} characters; null or "" clears it.`
        },
        slot: { type: 'string', enum: MEAL_SLOTS, description: 'A new slot.' },
        recipeId: {
          type: ['string', 'null'],
          description: 'A recipe’s ID, from search_catalogue; null removes the recipe.'
        },
        time: {
          type: 'string',
          description: 'A new holiday-local time, HH:mm, for every mealtime of the meal.'
        }
      },
      required: ['holidayId', 'mealId'],
      additionalProperties: false
    },
    annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: true },
    run: (args, caller) =>
      writing(async () => {
        const holidayId = uuidArg(args, 'holidayId', 'a holiday’s ID from list_holidays');
        const mealId = uuidArg(args, 'mealId', 'a meal’s ID from get_meals');
        const changes = mealChanges(args);
        const api = replay(caller.token);
        const read = await readMeal(api, holidayId, mealId);
        if (changes.recipeId) requireRecipe(read.recipes, changes.recipeId, read.meal);
        const { time } = changes;
        return saveMeal(
          api,
          holidayId,
          read,
          {
            ...changes,
            mealtimes:
              time === undefined
                ? undefined
                : read.meal.mealtimes.map((mealtime) => ({
                    ...mealtime,
                    at: `${mealtime.at.slice(0, 10)}T${time}`
                  }))
          },
          'update_meal'
        );
      })
  };
}

/** The argument as a list of attendee IDs (UUIDs), or a failure naming it. */
function attendeeIdsArg(args: Args, name: string): string[] | undefined {
  const value = args[name];
  if (value === undefined) return undefined;
  if (
    !Array.isArray(value) ||
    value.length > 100 ||
    !value.every((id) => typeof id === 'string' && uuidPattern.test(id))
  ) {
    throw new ToolFailure(
      `${name} must be a list of at most 100 attendee IDs, from list_attendees or get_meals.`
    );
  }
  return value as string[];
}

/** The changes `update_mealtime` is asked for, checked before anything is read. */
function mealtimeChanges(args: Args) {
  const set = attendeeIdsArg(args, 'attendeeIds');
  const add = attendeeIdsArg(args, 'addAttendeeIds');
  const remove = attendeeIdsArg(args, 'removeAttendeeIds');
  if (set !== undefined && (add !== undefined || remove !== undefined)) {
    throw new ToolFailure(
      'Give attendeeIds to set who’s eating, or addAttendeeIds and removeAttendeeIds to change it, not both.'
    );
  }
  const at = args.at === undefined ? undefined : atArg(args.at);
  if (set === undefined && add === undefined && remove === undefined && at === undefined) {
    throw new ToolFailure(
      'Nothing to change: give attendeeIds, addAttendeeIds, removeAttendeeIds or at.'
    );
  }
  return { set, add, remove, at };
}

/** `update_mealtime`: who's eating at one mealtime, or a one-mealtime meal's time. */
export function updateMealtime(replay: Replay): Tool {
  const idsProperty = (description: string) => ({
    type: 'array',
    maxItems: 100,
    items: { type: 'string' },
    description
  });
  return {
    name: 'update_mealtime',
    description:
      'Change one mealtime of a meal: who’s eating (set the list, or add and remove attendees; an empty list means no one), or its holiday-local time. Attendees are the holiday’s, from list_attendees. Only a meal with one mealtime can have its time changed here: a meal over several days keeps one mealtime a day at the same time, as the app’s meal editor does, so update_meal’s time moves them all. The meal’s other mealtimes stay as they are. Returns the meal as get_meals shows it.',
    inputSchema: {
      type: 'object',
      properties: {
        holidayId: holidayIdProperty,
        mealId: mealIdProperty,
        mealtimeId: { type: 'string', description: 'The mealtime’s ID, from get_meals.' },
        attendeeIds: idsProperty(
          'Everyone eating at this mealtime, replacing who is; [] for no one. Not with addAttendeeIds or removeAttendeeIds.'
        ),
        addAttendeeIds: idsProperty('Attendees to add to who’s eating.'),
        removeAttendeeIds: idsProperty('Attendees to take out of who’s eating.'),
        at: {
          type: 'string',
          description:
            'A new holiday-local time, YYYY-MM-DDTHH:mm. Only for a meal with one mealtime; update_meal’s time moves a longer meal’s.'
        }
      },
      required: ['holidayId', 'mealId', 'mealtimeId'],
      additionalProperties: false
    },
    annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: true },
    run: (args, caller) =>
      writing(async () => {
        const holidayId = uuidArg(args, 'holidayId', 'a holiday’s ID from list_holidays');
        const mealId = uuidArg(args, 'mealId', 'a meal’s ID from get_meals');
        const mealtimeId = uuidArg(args, 'mealtimeId', 'a mealtime’s ID from get_meals');
        const { set, add, remove, at } = mealtimeChanges(args);
        const api = replay(caller.token);
        const read = await readMeal(api, holidayId, mealId);
        const { facts, meal } = read;
        const mealtime = meal.mealtimes.find((each) => each.id === mealtimeId);
        if (!mealtime) {
          throw new ToolFailure(
            `No such mealtime on this meal: ${mealtimeId}. get_meals lists each meal’s mealtimes.`
          );
        }
        const known = new Set(facts.attendees.map((attendee) => attendee.id));
        const unknown = [...(set ?? []), ...(add ?? []), ...(remove ?? [])].find(
          (id) => !known.has(id)
        );
        if (unknown !== undefined) {
          throw new ToolFailure(
            `No such attendee on this holiday: ${unknown}. list_attendees lists the holiday’s attendees.`
          );
        }
        if (at !== undefined && meal.mealtimes.length > 1) {
          throw new ToolFailure(
            `This meal has ${meal.mealtimes.length} mealtimes, one a day at the same time, as the app’s meal editor keeps them, so one can’t be moved alone. Nothing was saved. update_meal’s time moves every mealtime of the meal.`
          );
        }
        const eating = new Set(set ?? mealtime.attendeeIds);
        for (const id of add ?? []) eating.add(id);
        for (const id of remove ?? []) eating.delete(id);
        return saveMeal(
          api,
          holidayId,
          read,
          {
            mealtimes: meal.mealtimes.map((each) =>
              each.id === mealtimeId
                ? { ...each, at: at ?? each.at, attendeeIds: [...eating] }
                : each
            )
          },
          'update_mealtime'
        );
      })
  };
}
