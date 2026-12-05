// `where_used` (docs/design/MCP.md, "Tools"): what uses a catalogue item. For
// an ingredient, the catalogue's recipes with their quantities; for a recipe,
// the meals using it in each of the caller's holidays, as the recipe editor's
// "Used in" list (`recipeUsage`) finds them in the holidays it has loaded.
// Read-only: `GET /catalogue`, and for a recipe `GET /holidays` and each
// holiday.
import { ApiError, type ApiClient } from '#lib/api/core.js';
import type { components } from '#lib/api/types.js';
import { recipeUsage } from '#lib/catalogue/usage.js';
import { mealLabel } from '#lib/plan/meal-label.js';
import type { Replay } from './api.js';
import { findRecipe } from './recipes.js';
import { guarded, jsonResult, ToolFailure } from './results.js';
import type { Tool } from './tools.js';
import { noSuchIngredient, uuidArg } from './writes.js';

type Schemas = components['schemas'];

const byName = (a: { name: string }, b: { name: string }) => a.name.localeCompare(b.name);

/** The recipes using the ingredient, by name, each with its quantity of it. */
function ingredientUsage(catalogue: Schemas['Catalogue'], ingredientId: string) {
  const ingredient = catalogue.ingredients.find((each) => each.id === ingredientId);
  if (!ingredient) throw new ToolFailure(noSuchIngredient(ingredientId));
  const recipes = catalogue.recipes.flatMap((recipe) => {
    const line = recipe.lines.find((each) => each.ingredientId === ingredientId);
    return line ? [{ recipe, quantity: line.quantity }] : [];
  });
  return {
    ingredient: {
      id: ingredient.id,
      name: ingredient.name,
      unit: ingredient.unit,
      hidden: ingredient.deleted
    },
    recipes: recipes
      .sort((a, b) => byName(a.recipe, b.recipe))
      .map(({ recipe, quantity }) => ({
        id: recipe.id,
        name: recipe.name,
        servings: recipe.servings,
        quantity,
        unit: ingredient.unit,
        hidden: recipe.deleted
      }))
  };
}

/** The holiday's facts, or undefined when the API refuses it (no longer a member, or gone). */
async function holidayFacts(api: ApiClient, holidayId: string) {
  try {
    return await api.get('/holidays/{holidayId}', { holidayId });
  } catch (error) {
    if (error instanceof ApiError && [403, 404].includes(error.status)) return undefined;
    throw error;
  }
}

/** The meals using the recipe in each of the caller's holidays that has any, by start date. */
async function recipeHolidays(api: ApiClient, catalogue: Schemas['Catalogue'], recipeId: string) {
  const recipe = findRecipe(catalogue.recipes, recipeId);
  const recipes = new Map(catalogue.recipes.map((each) => [each.id, each]));
  const { holidays } = await api.get('/holidays');
  const ordered = [...holidays].sort(
    (a, b) => a.startDate.localeCompare(b.startDate) || byName(a, b)
  );
  const loaded = await Promise.all(ordered.map((holiday) => holidayFacts(api, holiday.id)));
  return {
    recipe: { id: recipe.id, name: recipe.name, hidden: recipe.deleted },
    holidays: loaded.flatMap((facts) => {
      if (!facts) return [];
      const meals = recipeUsage(facts.meals, recipeId);
      if (meals.length === 0) return [];
      return [
        {
          id: facts.holiday.id,
          name: facts.holiday.name,
          meals: meals.map((meal) => ({
            id: meal.id,
            label: mealLabel(meal, recipes),
            slot: meal.slot,
            dates: [...new Set(meal.mealtimes.map((each) => each.at.slice(0, 10)))].sort()
          }))
        }
      ];
    })
  };
}

/** `where_used`: what uses an ingredient or a recipe. */
export function whereUsed(replay: Replay): Tool {
  return {
    name: 'where_used',
    description:
      'Find what uses a catalogue item. Give an ingredientId for the recipes that use it, each with how much for its servings; or a recipeId for the meals that use it in each of your holidays, by label, slot and dates. Hidden recipes and ingredients are flagged hidden. Use it before hiding something, or changing an ingredient’s unit.',
    inputSchema: {
      type: 'object',
      properties: {
        ingredientId: {
          type: 'string',
          description: 'An ingredient’s ID, from search_catalogue.'
        },
        recipeId: { type: 'string', description: 'Or a recipe’s ID, from search_catalogue.' }
      },
      additionalProperties: false
    },
    annotations: { readOnlyHint: true },
    run: (args, caller) =>
      guarded(async () => {
        if (args.ingredientId === undefined && args.recipeId === undefined) {
          throw new ToolFailure('Give an ingredientId or a recipeId.');
        }
        if (args.ingredientId !== undefined && args.recipeId !== undefined) {
          throw new ToolFailure('Give ingredientId or recipeId, not both.');
        }
        const ingredientId =
          args.ingredientId === undefined
            ? undefined
            : uuidArg(args, 'ingredientId', 'an ingredient’s ID from search_catalogue');
        const recipeId =
          args.recipeId === undefined
            ? undefined
            : uuidArg(args, 'recipeId', 'a recipe’s ID from search_catalogue');
        const api = replay(caller.token);
        const catalogue = await api.get('/catalogue');
        return jsonResult(
          ingredientId === undefined
            ? await recipeHolidays(api, catalogue, recipeId as string)
            : ingredientUsage(catalogue, ingredientId)
        );
      })
  };
}
