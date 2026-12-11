// The meal tools (docs/design/MCP.md, "Tools"), through
// `PUT`/`DELETE /holidays/{holidayId}/meals/{id}`. A meal is saved as the
// meal editor saves it (`mealFields`): the name trimmed, attendees in the
// holiday's order. Mealtimes keep the editor's shape
// (docs/plans/MCP_TOOLS.md, question 1), one a day with no gaps, at one time:
// `create_meal` takes a date range and a time, `update_meal`'s `time` moves
// every mealtime, and `create_mealtime` and `delete_mealtime` add or remove a
// day at either end. Changes to a meal are written under its version; a new
// meal is a create, safe to retry, with mealtime IDs derived from its own.
import type { ApiClient } from '#lib/api/core.js';
import type { components } from '#lib/api/types.js';
import { mealFields } from '#lib/components/meal-draft.js';
import { maxNameLength } from '#lib/components/names.js';
import { leaveOutAway } from '#lib/model/away.js';
import { addDays, datesFrom } from '#lib/model/dates.js';
import { maxRangeDays, rangeErrors, rangeOf, regenerate } from '#lib/model/mealtimes.js';
import { MEAL_SLOTS, SLOT_DEFAULT_TIMES, type MealSlot } from '#lib/model/slots.js';
import { mealLabel } from '#lib/plan/meal-label.js';
import type { Replay } from './api.js';
import { atArg, dateArg, holidayIdProperty } from './reads.js';
import { jsonResult, ToolFailure } from './results.js';
import type { Tool } from './tools.js';
import { compareByTime, mealView } from './views.js';
import {
  createdResult,
  createOnce,
  creating,
  derivedId,
  idArg,
  idProperty,
  onHoliday,
  retryingAs,
  updating,
  uuidArg,
  uuidPattern,
  writing
} from './writes.js';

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

const mealtimeIdProperty = {
  type: 'string',
  description: 'The mealtime’s ID, from get_meals.'
} as const;

/** The meal's mealtime `mealtimeId`, or a failure naming get_meals. */
function mealtimeOf(meal: Schemas['Meal'], mealtimeId: string): Schemas['Mealtime'] {
  const mealtime = meal.mealtimes.find((each) => each.id === mealtimeId);
  if (!mealtime) {
    throw new ToolFailure(
      `No such mealtime on this meal: ${mealtimeId}. get_meals lists each meal’s mealtimes.`
    );
  }
  return mealtime;
}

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
 * offer them. The recipe a meal has, `kept`, may stay though it's hidden.
 */
function requireRecipe(
  recipes: ReadonlyMap<string, Schemas['Recipe']>,
  recipeId: string,
  kept: string | null = null
): void {
  if (recipeId === kept) return;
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

/** Fails unless every one of `ids` is one of the holiday's attendees. */
function requireAttendees(attendees: readonly Schemas['Attendee'][], ids: readonly string[]): void {
  const known = new Set(attendees.map((attendee) => attendee.id));
  const unknown = ids.find((id) => !known.has(id));
  if (unknown !== undefined) {
    throw new ToolFailure(
      `No such attendee on this holiday: ${unknown}. list_attendees lists the holiday’s attendees.`
    );
  }
}

type MealContent = Pick<Schemas['Meal'], 'name' | 'slot' | 'recipeId'> & {
  readonly mealtimes: readonly Schemas['Mealtime'][];
};

/**
 * What the meal editor saves for `meal` (`mealFields`, in Several days, which
 * sends every mealtime as it is): the name trimmed, attendees in the
 * holiday's order.
 */
const editorFields = (meal: MealContent, attendees: readonly Schemas['Attendee'][]) =>
  mealFields(
    {
      name: meal.name,
      slot: meal.slot,
      recipeId: meal.recipeId,
      several: true,
      date: '',
      to: '',
      time: '',
      mealtimes: meal.mealtimes.map(({ id, at, attendeeIds, cookIds, helpYourself }) => ({
        id,
        at,
        attendeeIds: [...attendeeIds],
        cookIds: [...cookIds],
        helpYourself
      })),
      removedDays: []
    },
    attendees
  );

/**
 * Saves `meal` with `changes` as the meal editor saves it, under the version
 * read, and gives the meal as `get_meals` shows it.
 */
async function saveMeal(
  api: ApiClient,
  holidayId: string,
  { facts, recipes, meal }: MealRead,
  changes: {
    readonly name?: string | undefined;
    readonly slot?: MealSlot | undefined;
    readonly recipeId?: string | null | undefined;
    readonly mealtimes?: readonly Schemas['Mealtime'][] | undefined;
  },
  tool: string
) {
  const fields = editorFields(
    {
      name: changes.name ?? meal.name,
      slot: changes.slot ?? meal.slot,
      recipeId: changes.recipeId === undefined ? meal.recipeId : changes.recipeId,
      mealtimes: changes.mealtimes ?? meal.mealtimes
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
  return mealView(saved, facts.attendees, recipes);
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
        if (changes.recipeId) requireRecipe(read.recipes, changes.recipeId, read.meal.recipeId);
        const { time } = changes;
        const meal = await saveMeal(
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
        return jsonResult({ meal });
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

/** The `cookIds` argument: attendee IDs (UUIDs), each once, or a failure naming it. */
function cookIdsArg(args: Args): string[] | undefined {
  const value = args.cookIds;
  if (value === undefined) return undefined;
  if (
    !Array.isArray(value) ||
    value.length > 100 ||
    !value.every((id) => typeof id === 'string' && uuidPattern.test(id))
  ) {
    throw new ToolFailure(
      'cookIds must be a list of at most 100 attendee IDs, from list_attendees or get_meals.'
    );
  }
  const ids = value as string[];
  const repeated = ids.find((id, index) => ids.indexOf(id) !== index);
  if (repeated !== undefined) {
    throw new ToolFailure(`cookIds names ${repeated} more than once; give each cook once.`);
  }
  return ids;
}

/** The `helpYourself` argument: true, false or left out. */
function helpYourselfArg(args: Args): boolean | undefined {
  const value = args.helpYourself;
  if (value !== undefined && typeof value !== 'boolean') {
    throw new ToolFailure('helpYourself must be true or false.');
  }
  return value;
}

/** `cookIds` and `helpYourself` as the tools describe them (COOKS.md: only labels). */
const cookIdsProperty = (description: string) => ({
  type: 'array',
  maxItems: 100,
  items: { type: 'string' },
  description: `${description} Cooks are attendees, from list_attendees, each once; a cook needn’t be eating and isn’t added to who’s eating. Only a label: it doesn’t change servings or shopping.`
});

const helpYourselfProperty = (description: string) => ({
  type: 'boolean',
  description: `${description} Help yourself means the eaters make their own; it’s only a label, independent of cookIds.`
});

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
  const cooks = cookIdsArg(args);
  const helpYourself = helpYourselfArg(args);
  if (
    set === undefined &&
    add === undefined &&
    remove === undefined &&
    at === undefined &&
    cooks === undefined &&
    helpYourself === undefined
  ) {
    throw new ToolFailure(
      'Nothing to change: give attendeeIds, addAttendeeIds, removeAttendeeIds, cookIds, helpYourself or at.'
    );
  }
  return { set, add, remove, at, cooks, helpYourself };
}

/** `update_mealtime`: who's eating or cooking at one mealtime, or a one-mealtime meal's time. */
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
      'Change one mealtime of a meal: who’s eating (set the list, or add and remove attendees; an empty list means no one), who’s cooking (cookIds sets the cooks; [] for none), whether it’s help yourself (helpYourself: the eaters make their own), or its holiday-local time. Attendees and cooks are the holiday’s, from list_attendees; a cook needn’t be eating. Cooks and help yourself are only labels, independent of each other and of who’s eating: they don’t change servings or shopping. Only a meal with one mealtime can have its time changed here: a meal over several days keeps one mealtime a day at the same time, as the app’s meal editor does, so update_meal’s time moves them all. What you don’t pass stays as it is, and the meal’s other mealtimes stay as they are. Returns the meal as get_meals shows it.',
    inputSchema: {
      type: 'object',
      properties: {
        holidayId: holidayIdProperty,
        mealId: mealIdProperty,
        mealtimeId: mealtimeIdProperty,
        attendeeIds: idsProperty(
          'Everyone eating at this mealtime, replacing who is; [] for no one. Not with addAttendeeIds or removeAttendeeIds.'
        ),
        addAttendeeIds: idsProperty('Attendees to add to who’s eating.'),
        removeAttendeeIds: idsProperty('Attendees to take out of who’s eating.'),
        cookIds: cookIdsProperty(
          'Everyone cooking this mealtime, replacing who is; [] for no one.'
        ),
        helpYourself: helpYourselfProperty(
          'true marks the mealtime help yourself; false clears it.'
        ),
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
        const { set, add, remove, at, cooks, helpYourself } = mealtimeChanges(args);
        const api = replay(caller.token);
        const read = await readMeal(api, holidayId, mealId);
        const { facts, meal } = read;
        const mealtime = mealtimeOf(meal, mealtimeId);
        requireAttendees(facts.attendees, [
          ...(set ?? []),
          ...(add ?? []),
          ...(remove ?? []),
          ...(cooks ?? [])
        ]);
        if (at !== undefined && meal.mealtimes.length > 1) {
          throw new ToolFailure(
            `This meal has ${meal.mealtimes.length} mealtimes, one a day at the same time, as the app’s meal editor keeps them, so one can’t be moved alone. Nothing was saved. update_meal’s time moves every mealtime of the meal.`
          );
        }
        const eating = new Set(set ?? mealtime.attendeeIds);
        for (const id of add ?? []) eating.add(id);
        for (const id of remove ?? []) eating.delete(id);
        const saved = await saveMeal(
          api,
          holidayId,
          read,
          {
            mealtimes: meal.mealtimes.map((each) =>
              each.id === mealtimeId
                ? {
                    ...each,
                    at: at ?? each.at,
                    attendeeIds: [...eating],
                    cookIds: cooks ?? each.cookIds,
                    helpYourself: helpYourself ?? each.helpYourself
                  }
                : each
            )
          },
          'update_mealtime'
        );
        return jsonResult({ meal: saved });
      })
  };
}

/** What `create_meal` is asked for, checked before anything is read. */
function newMealArgs(args: Args) {
  const { slot } = args;
  if (!MEAL_SLOTS.includes(slot as MealSlot)) {
    throw new ToolFailure(`slot must be one of ${MEAL_SLOTS.join(', ')}.`);
  }
  const name = args.name === undefined ? '' : mealNameArg(args.name);
  const recipeId =
    args.recipeId === undefined || args.recipeId === null
      ? null
      : uuidArg(args, 'recipeId', 'a recipe’s ID from search_catalogue');
  const date = dateArg(args, 'date');
  const to = args.to === undefined ? date : dateArg(args, 'to');
  if (to < date) throw new ToolFailure('to can’t be before date.');
  if (rangeErrors({ from: date, to, time: '00:00' }).to === 'tooManyDays') {
    throw new ToolFailure(`A meal has at most ${maxRangeDays} days: to is too far after date.`);
  }
  const { time = SLOT_DEFAULT_TIMES[slot as MealSlot] } = args;
  if (typeof time !== 'string' || !timePattern.test(time)) {
    throw new ToolFailure('time must be HH:mm, such as 18:30.');
  }
  return {
    slot: slot as MealSlot,
    name,
    recipeId,
    date,
    to,
    time,
    attendeeIds: attendeeIdsArg(args, 'attendeeIds'),
    id: idArg(args)
  };
}

/** Whether two lists hold the same IDs, in any order and ignoring repeats, as saving drops them. */
function sameIds(a: readonly string[], b: readonly string[]): boolean {
  const first = new Set(a);
  const second = new Set(b);
  return first.size === second.size && [...first].every((id) => second.has(id));
}

/** Whether a stored meal is the one sent: the same fields, and the same mealtimes by ID. */
function sameMeal(stored: Schemas['Meal'], sent: MealContent): boolean {
  const mealtimes = new Map(stored.mealtimes.map((mealtime) => [mealtime.id, mealtime]));
  return (
    stored.name === sent.name &&
    stored.slot === sent.slot &&
    stored.recipeId === sent.recipeId &&
    stored.mealtimes.length === sent.mealtimes.length &&
    sent.mealtimes.every((mealtime) => {
      const match = mealtimes.get(mealtime.id);
      return (
        match !== undefined &&
        match.at === mealtime.at &&
        sameIds(match.attendeeIds, mealtime.attendeeIds)
      );
    })
  );
}

/** `create_meal`: a new meal, on one day or one a day over several, as the meal editor makes it. */
export function createMeal(replay: Replay): Tool {
  return {
    name: 'create_meal',
    description:
      'Add a meal to a holiday: a slot, an optional name and recipe, and a date, or a from date and a to date for one mealtime a day over several days (at most 100), all at one holiday-local time (default: the slot’s usual time), as the app’s meal editor makes them. Who’s eating defaults to every attendee; either way, attendees away on a day are left out of that day’s mealtime. The recipe must be in the catalogue and not hidden (search_catalogue finds recipes); attendees come from list_attendees. Returns the meal’s ID and the meal as get_meals shows it.',
    inputSchema: {
      type: 'object',
      properties: {
        holidayId: holidayIdProperty,
        slot: { type: 'string', enum: MEAL_SLOTS, description: 'The meal’s slot.' },
        name: {
          type: 'string',
          description: `Optional, up to ${maxNameLength} characters. Without one, the meal goes by its recipe’s name, else its slot.`
        },
        recipeId: {
          type: 'string',
          description: 'Optional: a recipe’s ID, from search_catalogue.'
        },
        date: {
          type: 'string',
          description: 'The holiday-local date, YYYY-MM-DD; for several days, the first.'
        },
        to: {
          type: 'string',
          description:
            'Optional: the last date, YYYY-MM-DD, for one mealtime a day from date to this, at most 100 days.'
        },
        time: {
          type: 'string',
          description:
            'Optional: the holiday-local time, HH:mm, of every mealtime. Defaults to the slot’s: breakfast 08:00, lunch 12:30, dinner 18:30, snacks 15:00, other 12:00.'
        },
        attendeeIds: {
          type: 'array',
          maxItems: 100,
          items: { type: 'string' },
          description:
            'Optional: who’s eating, from list_attendees. Defaults to everyone; who’s away each day is left out.'
        },
        id: idProperty
      },
      required: ['holidayId', 'slot', 'date'],
      additionalProperties: false
    },
    annotations: creating,
    run: (args, caller) =>
      writing(async () => {
        const holidayId = uuidArg(args, 'holidayId', 'a holiday’s ID from list_holidays');
        const { id, date, to, time, attendeeIds, ...fields } = newMealArgs(args);
        const api = replay(caller.token);
        const [facts, catalogue] = await Promise.all([
          onHoliday(holidayId, () => api.get('/holidays/{holidayId}', { holidayId })),
          api.get('/catalogue')
        ]);
        const recipes = new Map(catalogue.recipes.map((recipe) => [recipe.id, recipe]));
        if (fields.recipeId !== null) requireRecipe(recipes, fields.recipeId);
        if (attendeeIds) requireAttendees(facts.attendees, attendeeIds);
        const eating = attendeeIds ?? facts.attendees.map((attendee) => attendee.id);
        // Mealtime IDs from the meal's, so a retry sends the same meal.
        const meal = editorFields(
          {
            ...fields,
            mealtimes: datesFrom(date, to).map((day) => ({
              id: derivedId(id, day),
              at: `${day}T${time}`,
              attendeeIds: leaveOutAway(eating, facts.attendees, day),
              cookIds: [],
              helpYourself: false
            }))
          },
          facts.attendees
        );
        let stored: Schemas['Meal'] | undefined;
        const done = await onHoliday(holidayId, () =>
          createOnce(
            id,
            async () => {
              stored = await api.put(
                '/holidays/{holidayId}/meals/{id}',
                { holidayId, id },
                { ...meal, version: 0 }
              );
            },
            async () => {
              const { meals } = await api.get('/holidays/{holidayId}', { holidayId });
              stored = meals.find((each) => each.id === id);
              return stored !== undefined && sameMeal(stored, meal);
            }
          )
        );
        // Set by the write, or by the match that found the meal already saved.
        const saved = stored as Schemas['Meal'];
        return createdResult(done, { meal: mealView(saved, facts.attendees, recipes) });
      })
  };
}

/**
 * A deleted meal's fields: enough to make it again with create_meal (its
 * slot, name, recipe, and each mealtime's time and attendees, in the holiday's order).
 */
const deletedMeal = (
  meal: Schemas['Meal'],
  attendees: readonly Schemas['Attendee'][],
  recipes: ReadonlyMap<string, Schemas['Recipe']>
) => ({
  id: meal.id,
  label: mealLabel(meal, recipes),
  name: meal.name,
  slot: meal.slot,
  recipeId: meal.recipeId,
  recipe: meal.recipeId === null ? null : (recipes.get(meal.recipeId)?.name ?? null),
  mealtimes: editorFields(meal, attendees).mealtimes.sort(compareByTime)
});

/** `delete_meal`: a meal and all its mealtimes, for good. */
export function deleteMeal(replay: Replay): Tool {
  return {
    name: 'delete_meal',
    description:
      'Delete a meal and all its mealtimes. This can’t be undone, in the app or here: the answer gives the deleted meal’s slot, name, recipe and each mealtime’s time and attendees, enough to make it again with create_meal. To take one day off the start or end of a meal over several days, use delete_mealtime.',
    inputSchema: {
      type: 'object',
      properties: { holidayId: holidayIdProperty, mealId: mealIdProperty },
      required: ['holidayId', 'mealId'],
      additionalProperties: false
    },
    annotations: { readOnlyHint: false, destructiveHint: true },
    run: (args, caller) =>
      writing(async () => {
        const holidayId = uuidArg(args, 'holidayId', 'a holiday’s ID from list_holidays');
        const mealId = uuidArg(args, 'mealId', 'a meal’s ID from get_meals');
        const api = replay(caller.token);
        const { facts, meal, recipes } = await readMeal(api, holidayId, mealId);
        await api.del('/holidays/{holidayId}/meals/{id}', { holidayId, id: mealId });
        return jsonResult({ deleted: deletedMeal(meal, facts.attendees, recipes) });
      })
  };
}

/**
 * The mealtime `id` on `date` that `create_mealtime` adds to `mealtimes`
 * (the meal's others): at their time, and with the `given` attendees, or as
 * the meal editor fills a new day (`regenerate`: the nearest day's eaters,
 * less who's away). Fails unless `date` is the day before the first or after
 * the last, keeping the editor's one-a-day shape. It has no cooks and isn't
 * help yourself: `create_mealtime` sets those from its own arguments.
 */
function addedMealtime(
  mealtimes: readonly Schemas['Mealtime'][],
  attendees: readonly Schemas['Attendee'][],
  { id, date, given }: { id: string; date: string; given: readonly string[] | undefined }
): Schemas['Mealtime'] {
  const range = rangeOf(mealtimes);
  if (!range) {
    throw new ToolFailure(
      `The ID ${id} already holds a different mealtime on this meal, so nothing was saved. Leave id out to add a new one.`
    );
  }
  if (mealtimes.some((mealtime) => mealtime.at.startsWith(date))) {
    throw new ToolFailure(
      `This meal already has a mealtime on ${date}, so nothing was saved. update_mealtime changes who’s eating then.`
    );
  }
  const before = addDays(range.from, -1);
  const after = addDays(range.to, 1);
  if (date !== before && date !== after) {
    throw new ToolFailure(
      `This meal runs from ${range.from} to ${range.to}, one mealtime a day, as the app’s meal editor keeps it, so a mealtime can only be added on ${before} or ${after}. Nothing was saved. For a meal on another day, use create_meal.`
    );
  }
  const grown = {
    from: date < range.from ? date : range.from,
    to: date > range.to ? date : range.to
  };
  if (rangeErrors({ ...grown, time: range.time }).to === 'tooManyDays') {
    throw new ToolFailure(
      `This meal already has ${maxRangeDays} days, the most a meal can have, so nothing was saved. Use create_meal for more.`
    );
  }
  const everyone = attendees.map((attendee) => attendee.id);
  const filled = regenerate(
    mealtimes,
    { ...grown, time: range.time },
    everyone,
    () => id,
    attendees
  );
  const day = filled.find((mealtime) => mealtime.id === id);
  return {
    id,
    at: `${date}T${range.time}`,
    attendeeIds: [...(given ?? day?.attendeeIds ?? [])],
    cookIds: [],
    helpYourself: false
  };
}

/** `create_mealtime`: a day added before the start or after the end of a meal. */
export function createMealtime(replay: Replay): Tool {
  return {
    name: 'create_mealtime',
    description:
      'Add a day to a meal: a mealtime on the day before its first or after its last, at the meal’s time, as the app’s meal editor does, since a meal keeps one mealtime a day with no gaps. Who’s eating defaults to the nearest day’s eaters, less who’s away that day; attendeeIds sets it instead (from list_attendees). cookIds sets who’s cooking (default no one) and helpYourself: true marks it help yourself, the eaters making their own (default false); both are only labels. For a meal on another day, use create_meal. Returns the mealtime’s ID and the meal as get_meals shows it.',
    inputSchema: {
      type: 'object',
      properties: {
        holidayId: holidayIdProperty,
        mealId: mealIdProperty,
        date: {
          type: 'string',
          description:
            'The holiday-local date, YYYY-MM-DD: the day before the meal’s first or after its last.'
        },
        attendeeIds: {
          type: 'array',
          maxItems: 100,
          items: { type: 'string' },
          description:
            'Optional: who’s eating, from list_attendees; [] for no one. Defaults to the nearest day’s eaters, less who’s away.'
        },
        cookIds: cookIdsProperty('Optional: who’s cooking. Defaults to no one.'),
        helpYourself: helpYourselfProperty(
          'Optional: true marks the mealtime help yourself. Defaults to false.'
        ),
        id: idProperty
      },
      required: ['holidayId', 'mealId', 'date'],
      additionalProperties: false
    },
    annotations: creating,
    run: (args, caller) =>
      writing(async () => {
        const holidayId = uuidArg(args, 'holidayId', 'a holiday’s ID from list_holidays');
        const mealId = uuidArg(args, 'mealId', 'a meal’s ID from get_meals');
        const date = dateArg(args, 'date');
        const given = attendeeIdsArg(args, 'attendeeIds');
        const cookIds = cookIdsArg(args) ?? [];
        const helpYourself = helpYourselfArg(args) ?? false;
        const id = idArg(args);
        const api = replay(caller.token);
        const read = await readMeal(api, holidayId, mealId);
        const { facts, meal, recipes } = read;
        requireAttendees(facts.attendees, [...(given ?? []), ...cookIds]);
        // A retry finds the mealtime it added under its ID, so it's matched
        // against the meal without it, as the first call saw it.
        const earlier = meal.mealtimes.find((mealtime) => mealtime.id === id);
        const others = meal.mealtimes.filter((mealtime) => mealtime.id !== id);
        const added = {
          ...addedMealtime(others, facts.attendees, { id, date, given }),
          cookIds,
          helpYourself
        };
        if (earlier) {
          if (
            earlier.at !== added.at ||
            !sameIds(earlier.attendeeIds, added.attendeeIds) ||
            !sameIds(earlier.cookIds, added.cookIds) ||
            earlier.helpYourself !== added.helpYourself
          ) {
            throw new ToolFailure(
              `The ID ${id} already holds a different mealtime on this meal, so nothing was saved. Leave id out to add a new one.`
            );
          }
          return createdResult(
            { id, created: false },
            { meal: mealView(meal, facts.attendees, recipes) }
          );
        }
        const saved = await retryingAs(id, () =>
          saveMeal(
            api,
            holidayId,
            read,
            { mealtimes: [...meal.mealtimes, added].sort(compareByTime) },
            'create_mealtime'
          )
        );
        return createdResult({ id, created: true }, { meal: saved });
      })
  };
}

/** `delete_mealtime`: the first or last day of a meal over several days. */
export function deleteMealtime(replay: Replay): Tool {
  return {
    name: 'delete_mealtime',
    description:
      'Remove a mealtime from a meal: only its first or last day, since a meal keeps one mealtime a day with no gaps, as the app’s meal editor does. To skip a day in the middle, make it two meals. A meal’s only mealtime can’t be removed; delete_meal deletes the meal. This can’t be undone: the answer gives the removed mealtime’s time and attendees, and create_mealtime adds the day back. Returns them and the meal as get_meals shows it.',
    inputSchema: {
      type: 'object',
      properties: {
        holidayId: holidayIdProperty,
        mealId: mealIdProperty,
        mealtimeId: mealtimeIdProperty
      },
      required: ['holidayId', 'mealId', 'mealtimeId'],
      additionalProperties: false
    },
    annotations: { readOnlyHint: false, destructiveHint: true },
    run: (args, caller) =>
      writing(async () => {
        const holidayId = uuidArg(args, 'holidayId', 'a holiday’s ID from list_holidays');
        const mealId = uuidArg(args, 'mealId', 'a meal’s ID from get_meals');
        const mealtimeId = uuidArg(args, 'mealtimeId', 'a mealtime’s ID from get_meals');
        const api = replay(caller.token);
        const read = await readMeal(api, holidayId, mealId);
        const { facts, meal } = read;
        const removed = mealtimeOf(meal, mealtimeId);
        if (meal.mealtimes.length === 1) {
          throw new ToolFailure(
            'This is the meal’s only mealtime, and a meal needs at least one, so nothing was saved. delete_meal deletes the whole meal.'
          );
        }
        const sorted = [...meal.mealtimes].sort(compareByTime);
        const first = sorted[0];
        const last = sorted.at(-1);
        if (removed !== first && removed !== last) {
          throw new ToolFailure(
            `A meal keeps one mealtime a day from its first day to its last, as the app’s meal editor does, so only its first (${first?.at.slice(0, 10)}) or last (${last?.at.slice(0, 10)}) can be removed. Nothing was saved. To skip ${removed.at.slice(0, 10)}, make it two meals: create_meal for the days after it, then remove those days and ${removed.at.slice(0, 10)} from this meal’s end, one at a time.`
          );
        }
        const saved = await saveMeal(
          api,
          holidayId,
          read,
          { mealtimes: sorted.filter((mealtime) => mealtime !== removed) },
          'delete_mealtime'
        );
        const [deleted] = editorFields(
          { ...meal, mealtimes: [removed] },
          facts.attendees
        ).mealtimes;
        return jsonResult({ deleted, meal: saved });
      })
  };
}
