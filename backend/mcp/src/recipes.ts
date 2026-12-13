// The recipe tools (docs/design/MCP.md, "Tools"): `create_recipe` and
// `update_recipe`, through `PUT /catalogue/recipes/{id}`. Ingredients can be
// named rather than given by ID: a name finds a visible ingredient as the
// pickers do, and one that doesn't exist is created first through
// `PUT /catalogue/ingredients/{id}`, so a retried create finds it by name and
// doesn't create it twice. A new ingredient's ID is derived from the recipe's
// ID (and, for an update, its version) and the normalised name and unit, so
// overlapping calls that both missed it create the same one. Everything is
// checked before the first write.
import type { ApiClient } from '#lib/api/core.js';
import type { components } from '#lib/api/types.js';
import { cleanTags, MAX_RECIPE_TAGS, MAX_TAG_LENGTH, tagsInUse } from '#lib/catalogue/tags.js';
import { t } from '#lib/i18n/en.js';
import {
  DIETARY_NEEDS,
  SUITABILITIES,
  type DietaryNeed,
  type RecipeSuitability,
  type Suitability
} from '#lib/model/diet.js';
import { SHOP_SECTIONS, type ShopSection } from '#lib/model/sections.js';
import type { Replay } from './api.js';
import { jsonResult, ToolFailure } from './results.js';
import type { Tool } from './tools.js';
import {
  createdResult,
  createOnce,
  createOrMatch,
  creating,
  idArg,
  idProperty,
  nameArg,
  derivedId,
  hiddenArg,
  hiddenProperty,
  near,
  noSuchIngredient,
  quantityArg,
  textArg,
  updating,
  uuidArg,
  writing
} from './writes.js';

type Schemas = components['schemas'];
type Args = Readonly<Record<string, unknown>>;
type Line = Schemas['RecipeLine'];

const maxLines = 200;

/** An ingredient to create before the recipe that uses it. */
interface NewIngredient {
  readonly id: string;
  readonly name: string;
  readonly unit: string;
  readonly shopSection: ShopSection;
}

/** The recipe's lines, and the ingredients to create first. */
interface Resolved {
  readonly lines: readonly Line[];
  readonly created: readonly NewIngredient[];
}

const ingredientsProperty = {
  type: 'array',
  maxItems: maxLines,
  description:
    'Each ingredient and how much the recipe uses. Give an ingredient’s ID (from search_catalogue), or its name: a name finds an existing ingredient, and one that doesn’t exist yet is created, which needs its unit (and its shop section, Other by default).',
  items: {
    type: 'object',
    properties: {
      ingredientId: { type: 'string', description: 'An existing ingredient’s ID.' },
      name: { type: 'string', description: 'Or the ingredient’s name, such as "Plain flour".' },
      quantity: {
        type: 'number',
        exclusiveMinimum: 0,
        description: 'How much, in the ingredient’s unit, for the recipe’s servings.'
      },
      unit: {
        type: 'string',
        description:
          'With a name: the unit, such as g, ml or can. Picks between same-named ingredients, and is needed to create one.'
      },
      shopSection: {
        type: 'string',
        enum: SHOP_SECTIONS,
        description: 'With a name, for a new ingredient: where it’s found in a shop.'
      }
    },
    required: ['quantity'],
    additionalProperties: false
  }
} as const;

/** Case and spacing don't tell names (or units) apart. */
const normal = (text: string) => text.trim().replace(/\s+/g, ' ').toLocaleLowerCase('en');

/** Runs a check on `ingredients[i]`, prefixing its failure with where it is. */
function atLine<T>(index: number, check: () => T): T {
  try {
    return check();
  } catch (error) {
    if (error instanceof ToolFailure) {
      throw new ToolFailure(`ingredients[${index}]: ${error.message}`);
    }
    throw error;
  }
}

/** The argument as an array of objects of at most `maxLines`, or a failure. */
function linesArg(args: Args, name: string): readonly Args[] {
  const value = args[name];
  if (
    !Array.isArray(value) ||
    value.length > maxLines ||
    !value.every((item) => typeof item === 'object' && item !== null)
  ) {
    throw new ToolFailure(`${name} must be a list of at most ${maxLines} ingredients.`);
  }
  return value as readonly Args[];
}

/**
 * Each line's ingredient: by ID (hidden ones included, since they still
 * resolve), or by name among the visible ones, told apart by unit; a name
 * with a unit that matches nothing is a new ingredient, with the ID
 * `newIngredientId` gives its normalised name and unit. No ingredient may
 * appear twice.
 */
function resolveLines(
  items: readonly Args[],
  ingredients: readonly Schemas['Ingredient'][],
  newIngredientId: (name: string, unit: string) => string
): Resolved {
  const byId = new Map(ingredients.map((item) => [item.id, item]));
  const visible = ingredients.filter((item) => !item.deleted);
  const lines: Line[] = [];
  const created: NewIngredient[] = [];
  const seen = new Map<string, string>();

  items.forEach((item, index) => {
    const quantity = atLine(index, () => quantityArg(item, 'quantity'));
    const { id, name } = atLine(index, (): { id: string; name: string } => {
      if ((item.ingredientId === undefined) === (item.name === undefined)) {
        throw new ToolFailure('give either ingredientId or name.');
      }
      if (item.ingredientId !== undefined) {
        const ingredientId = uuidArg(item, 'ingredientId', 'an ingredient’s ID');
        const found = byId.get(ingredientId);
        if (!found) {
          throw new ToolFailure(noSuchIngredient(ingredientId));
        }
        return found;
      }
      const wanted = nameArg(item, 'name');
      const unit = item.unit === undefined ? undefined : nameArg(item, 'unit', 20);
      const matches = visible.filter(
        (each) =>
          normal(each.name) === normal(wanted) &&
          (unit === undefined || normal(each.unit) === normal(unit))
      );
      const [only, ...others] = matches;
      if (only && others.length === 0) return only;
      if (only) {
        const listed = matches.map((each) => `${each.id} (${each.unit})`).join(', ');
        throw new ToolFailure(
          `Several ingredients are called ${wanted}: ${listed}. Give its ingredientId, or its unit.`
        );
      }
      if (unit === undefined) {
        throw new ToolFailure(
          `No ingredient is called ${wanted}. Give its unit (and shopSection) to create it, or use search_catalogue to find the right one.`
        );
      }
      const shopSection = item.shopSection ?? 'other';
      if (!SHOP_SECTIONS.includes(shopSection as ShopSection)) {
        throw new ToolFailure(`shopSection must be one of ${SHOP_SECTIONS.join(', ')}.`);
      }
      const key = `new:${normal(wanted)}:${normal(unit)}`;
      const already = created.find(
        (each) => `new:${normal(each.name)}:${normal(each.unit)}` === key
      );
      if (already) return already;
      const fresh = {
        id: newIngredientId(normal(wanted), normal(unit)),
        name: wanted,
        unit,
        shopSection: shopSection as ShopSection
      };
      created.push(fresh);
      return fresh;
    });
    if (seen.has(id)) {
      throw new ToolFailure(
        `${name} appears more than once; give each ingredient once, with its whole quantity.`
      );
    }
    seen.set(id, name);
    lines.push({ ingredientId: id, quantity });
  });
  return { lines, created };
}

/** Whether two recipes' lines name the same ingredients in the same quantities, in any order. */
function sameLines(a: readonly Line[], b: readonly Line[]): boolean {
  return (
    a.length === b.length &&
    a.every((line) =>
      b.some(
        (other) => other.ingredientId === line.ingredientId && near(other.quantity, line.quantity)
      )
    )
  );
}

/**
 * Creates the new ingredients, one by one, before the recipe that uses them.
 * An ID already holding the same ingredient (name, unit and section) counts
 * as created; an unanswered write propagates for the recipe's create to name
 * its own ID.
 */
async function createIngredients(api: ApiClient, created: readonly NewIngredient[]) {
  for (const { id, name, unit, shopSection } of created) {
    await createOrMatch(
      id,
      () =>
        api.put(
          '/catalogue/ingredients/{id}',
          { id },
          { name, unit, shopSection, deleted: false, version: 0 }
        ),
      async () => {
        const { ingredients } = await api.get('/catalogue');
        const stored = ingredients.find((each) => each.id === id);
        return (
          stored !== undefined &&
          stored.name === name &&
          stored.unit === unit &&
          stored.shopSection === shopSection
        );
      }
    );
  }

  return created.map(({ id, name, unit, shopSection }) => ({
    id,
    name,
    unit,
    section: t(`shopSections.${shopSection}`)
  }));
}

/** A recipe's notes, if given. */
const notesArg = (args: Args) => textArg(args, 'notes', 10000);

const needList = DIETARY_NEEDS.join(', ');
const suitabilityList = 'suits, adaptable or unsuitable';

/** The `suitability` input: each dietary need's suitability, or with `clearing`, null to clear it. */
const suitabilityProperty = (clearing: boolean) =>
  ({
    type: 'object',
    description: clearing
      ? `Suitabilities to change, by dietary need (${needList}): ${suitabilityList}, or null to make it not set. Needs left out stay as they are.`
      : `Optional: how well the recipe suits each dietary need (${needList}): ${suitabilityList}. A need left out is not set.`,
    properties: Object.fromEntries(
      DIETARY_NEEDS.map((need) => [
        need,
        clearing
          ? { type: ['string', 'null'], enum: [...SUITABILITIES, null] }
          : { type: 'string', enum: SUITABILITIES }
      ])
    ),
    additionalProperties: false
  }) as const;

/**
 * The `suitability` argument, checked: each key a dietary need, each value a
 * suitability, or with `clearing`, null to clear that need.
 */
function suitabilityArg(
  args: Args,
  clearing: boolean
): Partial<Record<DietaryNeed, Suitability | null>> | undefined {
  const value = args.suitability;
  if (value === undefined) return undefined;
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    throw new ToolFailure(
      `suitability must be an object from dietary need (${needList}) to ${suitabilityList}.`
    );
  }
  const checked: Partial<Record<DietaryNeed, Suitability | null>> = {};
  for (const [need, each] of Object.entries(value as Args)) {
    if (!DIETARY_NEEDS.includes(need as DietaryNeed)) {
      throw new ToolFailure(`suitability: ${need} isn’t a dietary need; use ${needList}.`);
    }
    if (!(clearing && each === null) && !SUITABILITIES.includes(each as Suitability)) {
      throw new ToolFailure(
        `suitability.${need} must be ${suitabilityList}${clearing ? ', or null to clear it' : ''}.`
      );
    }
    checked[need as DietaryNeed] = each as Suitability | null;
  }
  return checked;
}

/** The stored suitability with the changes applied: null clears a need. */
function patchSuitability(
  stored: RecipeSuitability,
  changes: Partial<Record<DietaryNeed, Suitability | null>>
): RecipeSuitability {
  const patched: RecipeSuitability = { ...stored };
  for (const need of DIETARY_NEEDS) {
    const change = changes[need];
    if (change === null) delete patched[need];
    else if (change !== undefined) patched[need] = change;
  }
  return patched;
}

/** The `tags` input: a list replacing the recipe's tags. */
const tagsProperty = (replacing: boolean) =>
  ({
    type: 'array',
    items: { type: 'string' },
    maxItems: MAX_RECIPE_TAGS,
    description: `${replacing ? 'New tags, replacing the old ones (an empty list clears them)' : 'Optional: tags'}, such as ["Breakfast", "Quick"]: at most ${MAX_RECIPE_TAGS}, each at most ${MAX_TAG_LENGTH} characters. A tag already in use ignoring case takes its spelling; search_catalogue's recipeTags lists them.`
  }) as const;

/** The `tags` argument as given, if any: a list of strings, or a failure. */
function tagsArg(args: Args): readonly string[] | undefined {
  const value = args.tags;
  if (value === undefined) return undefined;
  if (!Array.isArray(value) || !value.every((tag) => typeof tag === 'string')) {
    throw new ToolFailure('tags must be a list of tags, such as ["Breakfast"].');
  }
  return value;
}

/**
 * `tags` as they'll be saved: cleaned against the tags in use across the
 * whole catalogue, hidden recipes included (as the editor suggests them), then
 * checked against the limits.
 */
function savedTags(tags: readonly string[], recipes: readonly Schemas['Recipe'][]): string[] {
  const cleaned = cleanTags(tags, tagsInUse(recipes, { includeHidden: true }));
  if (cleaned.length > MAX_RECIPE_TAGS) {
    throw new ToolFailure(`A recipe can have at most ${MAX_RECIPE_TAGS} tags.`);
  }
  const long = cleaned.find((tag) => tag.length > MAX_TAG_LENGTH);
  if (long !== undefined) {
    throw new ToolFailure(
      `Each tag can be at most ${MAX_TAG_LENGTH} characters: ${long} is too long.`
    );
  }
  return cleaned;
}

/** Whether two tag lists are the same, in the same order. */
const sameTags = (a: readonly string[], b: readonly string[]) =>
  a.length === b.length && a.every((tag, index) => tag === b[index]);

/** Whether two suitabilities set the same needs the same way. */
const sameSuitability = (a: RecipeSuitability, b: RecipeSuitability) =>
  DIETARY_NEEDS.every((need) => a[need] === b[need]);

/** `create_recipe`: a new recipe in the shared catalogue. */
export function createRecipe(replay: Replay): Tool {
  return {
    name: 'create_recipe',
    description:
      'Create a recipe in the shared catalogue: its name, how many people it serves, its ingredients with quantities for those servings, optional notes (method, source), and optionally its suitability for each dietary need and its tags (such as Breakfast or Quick). Ingredients that don’t exist yet are created first. Returns the recipe’s ID, and any new ingredients.',
    inputSchema: {
      type: 'object',
      properties: {
        name: { type: 'string', description: 'The recipe’s name, 1 to 100 characters.' },
        servings: {
          type: 'number',
          exclusiveMinimum: 0,
          description: 'How many people the quantities serve.'
        },
        ingredients: ingredientsProperty,
        notes: { type: 'string', description: 'Optional: method, source and so on.' },
        suitability: suitabilityProperty(false),
        tags: tagsProperty(false),
        id: idProperty
      },
      required: ['name', 'servings', 'ingredients'],
      additionalProperties: false
    },
    annotations: creating,
    run: (args, caller) =>
      writing(async () => {
        const name = nameArg(args, 'name');
        const servings = quantityArg(args, 'servings');
        const items = linesArg(args, 'ingredients');
        const notes = notesArg(args) ?? '';
        const suitability = (suitabilityArg(args, false) ?? {}) as RecipeSuitability;
        const givenTags = tagsArg(args) ?? [];
        const id = idArg(args);
        const api = replay(caller.token);
        const { recipes: inUse, ingredients } = await api.get('/catalogue');
        const tags = savedTags(givenTags, inUse);
        const { lines, created } = resolveLines(items, ingredients, (each, unit) =>
          derivedId(id, each, unit)
        );
        // One create step for the lot: if anything goes unanswered, the error
        // names the recipe's ID, and a retry finds the new ingredients by name.
        let newIngredients: Awaited<ReturnType<typeof createIngredients>> = [];
        const done = await createOnce(
          id,
          async () => {
            newIngredients = await createIngredients(api, created);
            return api.put(
              '/catalogue/recipes/{id}',
              { id },
              {
                name,
                servings,
                lines: [...lines],
                notes,
                suitability,
                tags,
                deleted: false,
                version: 0
              }
            );
          },
          // The fields sent, not `deleted`: hiding it since doesn't make it another recipe.
          async () => {
            const { recipes } = await api.get('/catalogue');
            const stored = recipes.find((each) => each.id === id);
            return (
              stored !== undefined &&
              stored.name === name &&
              near(stored.servings, servings) &&
              stored.notes === notes &&
              sameSuitability(stored.suitability, suitability) &&
              sameTags(stored.tags, tags) &&
              sameLines(stored.lines, lines)
            );
          }
        );
        return createdResult(done, { newIngredients });
      })
  };
}

/** What a recipe line shows of its ingredient. */
type Shown = Pick<Schemas['Ingredient'], 'name' | 'unit' | 'shopSection' | 'keepsDays' | 'deleted'>;

/** A recipe as get_recipe shows it: hidden ingredients flagged, as the editor badges them. */
function recipeView(recipe: Schemas['Recipe'], ingredients: ReadonlyMap<string, Shown>) {
  return {
    id: recipe.id,
    name: recipe.name,
    servings: recipe.servings,
    notes: recipe.notes,
    suitability: recipe.suitability,
    tags: recipe.tags,
    hidden: recipe.deleted,
    ingredients: recipe.lines.map((line) => {
      const ingredient = ingredients.get(line.ingredientId);
      return {
        ingredientId: line.ingredientId,
        ingredient: ingredient?.name ?? null,
        quantity: line.quantity,
        unit: ingredient?.unit ?? null,
        shopSection: ingredient?.shopSection ?? null,
        ...(ingredient?.keepsDays === undefined ? {} : { keepsDays: ingredient.keepsDays }),
        hidden: ingredient?.deleted ?? false
      };
    })
  };
}

/** `get_recipe`: one recipe, with its lines. */
export function getRecipe(replay: Replay): Tool {
  return {
    name: 'get_recipe',
    description:
      'Read a recipe from the shared catalogue: its name, how many it serves, its notes, and each ingredient line with the ingredient’s ID and name, the quantity for those servings, its unit and shop section (and keepsDays, its keep time in days after buying, when it has one), its suitability for each dietary need (suits, adaptable or unsuitable; a need left out is not set), and its tags. A hidden recipe or ingredient (removed from the pickers, still used where it was) is flagged hidden.',
    inputSchema: {
      type: 'object',
      properties: { recipeId: recipeIdProperty },
      required: ['recipeId'],
      additionalProperties: false
    },
    annotations: { readOnlyHint: true },
    run: (args, caller) =>
      writing(async () => {
        const recipeId = recipeIdArg(args);
        const { recipes, ingredients } = await replay(caller.token).get('/catalogue');
        return jsonResult({
          recipe: recipeView(
            findRecipe(recipes, recipeId),
            new Map(ingredients.map((item) => [item.id, item]))
          )
        });
      })
  };
}

const recipeIdProperty = {
  type: 'string',
  description: 'The recipe’s ID, from search_catalogue.'
} as const;

const recipeIdArg = (args: Args) =>
  uuidArg(args, 'recipeId', 'a recipe’s ID from search_catalogue');

/** The recipe with the ID, or a failure saying there is none. */
export function findRecipe(recipes: readonly Schemas['Recipe'][], recipeId: string) {
  const recipe = recipes.find((each) => each.id === recipeId);
  if (!recipe) {
    throw new ToolFailure(`No recipe has the ID ${recipeId}; search_catalogue finds recipes.`);
  }
  return recipe;
}

/** The argument as a list of UUIDs, or a failure naming it. */
function idsArg(args: Args, name: string): readonly string[] {
  const value = args[name];
  if (!Array.isArray(value)) throw new ToolFailure(`${name} must be a list of IDs.`);
  return (value as unknown[]).map((item, index) => {
    const label = `${name}[${index}]`;
    return uuidArg({ [label]: item }, label, 'an ingredient’s ID');
  });
}

/** The changes asked for, checked before anything is read. */
function changesArg(args: Args) {
  const name = args.name === undefined ? undefined : nameArg(args, 'name');
  const servings = args.servings === undefined ? undefined : quantityArg(args, 'servings');
  const notes = notesArg(args);
  const items = args.ingredients === undefined ? [] : linesArg(args, 'ingredients');
  const removals =
    args.removeIngredientIds === undefined ? [] : idsArg(args, 'removeIngredientIds');
  const suitability = suitabilityArg(args, true);
  const tags = tagsArg(args);
  const hidden = hiddenArg(args);
  return { name, servings, notes, items, removals, suitability, tags, hidden };
}

/** `update_recipe`: changes to a recipe, read and written under its version. */
export function updateRecipe(replay: Replay): Tool {
  return {
    name: 'update_recipe',
    description:
      'Change a recipe in the shared catalogue: its name, servings or notes, set how much of an ingredient it uses (adding the ingredient if it isn’t in the recipe yet, and creating it if it doesn’t exist), remove ingredients, set or clear its suitability for dietary needs, replace its tags, or hide it or show it again. Leaves everything else as it is: read the recipe first with get_recipe. Returns the recipe as saved, as get_recipe shows it.',
    inputSchema: {
      type: 'object',
      properties: {
        recipeId: recipeIdProperty,
        name: { type: 'string', description: 'A new name, 1 to 100 characters.' },
        servings: { type: 'number', exclusiveMinimum: 0, description: 'New servings.' },
        notes: { type: 'string', description: 'New notes, replacing the old ones.' },
        ingredients: {
          ...ingredientsProperty,
          description: `Ingredients to set the quantity of, or add. ${ingredientsProperty.description}`
        },
        removeIngredientIds: {
          type: 'array',
          items: { type: 'string' },
          description: 'IDs of ingredients to take out of the recipe.'
        },
        suitability: suitabilityProperty(true),
        tags: tagsProperty(true),
        hidden: hiddenProperty('recipe')
      },
      required: ['recipeId'],
      additionalProperties: false
    },
    annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: false },
    run: (args, caller) =>
      writing(async () => {
        const recipeId = recipeIdArg(args);
        const changes = changesArg(args);
        const { removals } = changes;
        if (
          changes.name === undefined &&
          changes.servings === undefined &&
          changes.notes === undefined &&
          changes.items.length === 0 &&
          removals.length === 0 &&
          Object.keys(changes.suitability ?? {}).length === 0 &&
          changes.tags === undefined &&
          changes.hidden === undefined
        ) {
          throw new ToolFailure(
            'Nothing to change: give a name, servings, notes, ingredients, removeIngredientIds, suitability, tags or hidden.'
          );
        }
        const api = replay(caller.token);
        const { recipes, ingredients } = await api.get('/catalogue');
        const recipe = recipes.find((each) => each.id === recipeId);
        if (!recipe) {
          throw new ToolFailure(
            `No recipe has the ID ${recipeId}; search_catalogue finds recipes.`
          );
        }
        const tags = changes.tags === undefined ? recipe.tags : savedTags(changes.tags, recipes);
        const { lines: set, created } = resolveLines(changes.items, ingredients, (each, unit) =>
          derivedId(recipeId, String(recipe.version), each, unit)
        );
        const names = new Map<string, Shown>(ingredients.map((item) => [item.id, item]));
        for (const removed of removals) {
          if (!recipe.lines.some((line) => line.ingredientId === removed)) {
            throw new ToolFailure(`${removed} isn’t in this recipe, so it can’t be removed.`);
          }
          if (set.some((line) => line.ingredientId === removed)) {
            throw new ToolFailure(
              `${names.get(removed)?.name ?? removed} is both set and removed; do one or the other.`
            );
          }
        }
        const kept = recipe.lines
          .filter((line) => !removals.includes(line.ingredientId))
          .map((line) => set.find((each) => each.ingredientId === line.ingredientId) ?? line);
        const added = set.filter(
          (line) => !recipe.lines.some((each) => each.ingredientId === line.ingredientId)
        );
        const newIngredients = await createIngredients(api, created);
        const saved = await updating('recipe', 'update_recipe', () =>
          api.put(
            '/catalogue/recipes/{id}',
            { id: recipeId },
            {
              name: changes.name ?? recipe.name,
              servings: changes.servings ?? recipe.servings,
              lines: [...kept, ...added],
              notes: changes.notes ?? recipe.notes,
              suitability: patchSuitability(recipe.suitability, changes.suitability ?? {}),
              tags,
              deleted: changes.hidden ?? recipe.deleted,
              version: recipe.version
            }
          )
        );
        for (const item of created) {
          names.set(item.id, { ...item, deleted: false });
        }
        return jsonResult({ recipe: recipeView(saved, names), newIngredients });
      })
  };
}
