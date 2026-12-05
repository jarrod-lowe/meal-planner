// The tool registry (docs/design/MCP.md, "Tools"). Each tool validates its
// arguments, replays the REST API with the caller's token, and renders
// compact JSON.
import type { Replay } from './api.js';
import type { Caller } from './auth.js';
import { listAttendees, updateAttendee } from './attendees.js';
import {
  getHolidayShopping,
  getMeals,
  getShoppingList,
  getShortfalls,
  getStock,
  getTrips,
  searchCatalogue,
  type Clock
} from './reads.js';
import { jsonResult, replaying, type ToolResult } from './results.js';
import { createIngredient, updateIngredient } from './ingredients.js';
import {
  createMeal,
  createMealtime,
  deleteMeal,
  deleteMealtime,
  updateMeal,
  updateMealtime
} from './meals.js';
import { createRecipe, getRecipe, updateRecipe } from './recipes.js';
import {
  addStock,
  consumeStock,
  deleteStockChange,
  getStockChanges,
  recordPurchase,
  updateStockChange
} from './stock.js';
import { createTrip, deleteTrip, updateTrip } from './trips.js';
import { whereUsed } from './usage.js';

export { errorResult, replayErrorResult, textResult, type ToolResult } from './results.js';

/** The JSON Schema of a tool's arguments: always an object. */
export interface InputSchema {
  readonly type: 'object';
  readonly properties: Readonly<Record<string, unknown>>;
  readonly required?: readonly string[];
  readonly additionalProperties?: boolean;
}

export interface Tool {
  readonly name: string;
  readonly description: string;
  readonly inputSchema: InputSchema;
  /** MCP tool annotations, such as `readOnlyHint`. */
  readonly annotations?: Readonly<Record<string, unknown>>;
  run(args: Readonly<Record<string, unknown>>, caller: Caller): Promise<ToolResult>;
}

/** `list_holidays`: the holidays the caller is a member of. */
export function listHolidays(replay: Replay): Tool {
  return {
    name: 'list_holidays',
    description:
      'List the holidays you are a member of: each one’s ID, name, start and end dates, and time zone. Use a holiday’s ID with the other tools.',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
    annotations: { readOnlyHint: true },
    run: (_, caller) =>
      replaying(async () => {
        const { holidays } = await replay(caller.token).get('/holidays');
        const rows = holidays
          .map(({ id, name, startDate, endDate, timeZone }) => ({
            id,
            name,
            startDate,
            endDate,
            timeZone
          }))
          .sort((a, b) => a.startDate.localeCompare(b.startDate) || a.name.localeCompare(b.name));
        return jsonResult({ holidays: rows });
      })
  };
}

/** Every tool the server offers, replaying the API through `replay`; `now` is the time. */
export function createTools(replay: Replay, now: Clock = () => new Date()): readonly Tool[] {
  return [
    listHolidays(replay),
    listAttendees(replay),
    getMeals(replay, now),
    getTrips(replay, now),
    getShoppingList(replay, now),
    getHolidayShopping(replay, now),
    getShortfalls(replay, now),
    getStock(replay, now),
    searchCatalogue(replay),
    getRecipe(replay),
    recordPurchase(replay),
    addStock(replay, now),
    consumeStock(replay, now),
    createRecipe(replay),
    updateRecipe(replay),
    updateIngredient(replay),
    updateMeal(replay),
    updateMealtime(replay),
    updateTrip(replay, now),
    createMeal(replay),
    deleteMeal(replay),
    createMealtime(replay),
    deleteMealtime(replay),
    createTrip(replay, now),
    deleteTrip(replay),
    getStockChanges(replay),
    updateStockChange(replay),
    deleteStockChange(replay),
    updateAttendee(replay),
    createIngredient(replay),
    whereUsed(replay)
  ];
}
