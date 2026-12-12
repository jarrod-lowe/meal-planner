// The ingredient tools (docs/design/MCP.md, "Tools"): `create_ingredient` and
// `update_ingredient`, through `PUT /catalogue/ingredients/{id}`. An update
// is a patch of the name, unit and shop section, read and written under the
// ingredient's version, as the ingredients page edits one. Where the app
// warns that a name and unit duplicate another ingredient's, the tools
// refuse, naming that ingredient.
import type { components } from '#lib/api/types.js';
import { findDuplicate } from '#lib/catalogue/search.js';
import { t } from '#lib/i18n/en.js';
import { SHOP_SECTIONS, type ShopSection } from '#lib/model/sections.js';
import type { Replay } from './api.js';
import { jsonResult, ToolFailure } from './results.js';
import type { Tool } from './tools.js';
import {
  createdResult,
  createOnce,
  creating,
  hiddenArg,
  hiddenProperty,
  idArg,
  idProperty,
  nameArg,
  noSuchIngredient,
  updating,
  uuidArg,
  writing
} from './writes.js';

type Args = Readonly<Record<string, unknown>>;
type Ingredient = components['schemas']['Ingredient'];

/** The `shopSection` argument, checked when given. */
function sectionArg(args: Args): ShopSection | undefined {
  const { shopSection } = args;
  if (shopSection !== undefined && !SHOP_SECTIONS.includes(shopSection as ShopSection)) {
    throw new ToolFailure(`shopSection must be one of ${SHOP_SECTIONS.join(', ')}.`);
  }
  return shopSection as ShopSection | undefined;
}

/** Refuses a name and unit another ingredient than `exceptId` has, hidden or not, naming it. */
function refuseDuplicate(
  ingredients: readonly Ingredient[],
  name: string,
  unit: string,
  exceptId: string
) {
  const duplicate = findDuplicate(ingredients, name, unit, exceptId);
  if (duplicate) {
    throw new ToolFailure(
      `There’s already an ingredient called ${duplicate.name}, measured in ${duplicate.unit}${duplicate.deleted ? ' (hidden)' : ''}: ${duplicate.id}. Nothing was saved. Use that ingredient instead, or choose a different name or unit.`
    );
  }
}

/** An ingredient as the ingredient tools answer with it. */
const ingredientView = ({
  id,
  name,
  unit,
  shopSection,
  deleted
}: Pick<Ingredient, 'id' | 'name' | 'unit' | 'shopSection' | 'deleted'>) => ({
  id,
  name,
  unit,
  section: t(`shopSections.${shopSection}`),
  hidden: deleted
});

const nameProperty = (what: string) => ({
  type: 'string',
  description: `${what}, 1 to 100 characters.`
});
const sectionProperty = (what: string) => ({
  type: 'string',
  enum: SHOP_SECTIONS,
  description: `${what}: where it’s found in a shop.`
});

/** `create_ingredient`: a new ingredient in the shared catalogue. */
export function createIngredient(replay: Replay): Tool {
  return {
    name: 'create_ingredient',
    description:
      'Create an ingredient in the shared catalogue: its name, unit and shop section. A name and unit another ingredient already has, hidden or not, is refused, naming that ingredient. Returns the ingredient’s ID.',
    inputSchema: {
      type: 'object',
      properties: {
        name: nameProperty('The ingredient’s name, such as "Plain flour"'),
        unit: {
          type: 'string',
          description: 'Its unit, 1 to 20 characters, such as g, ml or can.'
        },
        shopSection: sectionProperty('Its shop section'),
        id: idProperty
      },
      required: ['name', 'unit', 'shopSection'],
      additionalProperties: false
    },
    annotations: creating,
    run: (args, caller) =>
      writing(async () => {
        const name = nameArg(args, 'name');
        const unit = nameArg(args, 'unit', 20);
        const shopSection = sectionArg(args);
        if (shopSection === undefined) {
          throw new ToolFailure(`shopSection must be one of ${SHOP_SECTIONS.join(', ')}.`);
        }
        const id = idArg(args);
        const api = replay(caller.token);
        const { ingredients } = await api.get('/catalogue');
        // The ID itself isn't a duplicate: a retry finds what it saved there.
        refuseDuplicate(ingredients, name, unit, id);
        // Hidden since, a retry answers with it as stored: retrying doesn't show it again.
        let deleted = false;
        const done = await createOnce(
          id,
          () =>
            api.put(
              '/catalogue/ingredients/{id}',
              { id },
              { name, unit, shopSection, deleted: false, version: 0 }
            ),
          // The fields sent, not `deleted`: hiding it since doesn't make it another ingredient.
          async () => {
            const { ingredients: now } = await api.get('/catalogue');
            const stored = now.find((each) => each.id === id);
            deleted = stored?.deleted ?? false;
            return (
              stored !== undefined &&
              stored.name === name &&
              stored.unit === unit &&
              stored.shopSection === shopSection
            );
          }
        );
        return createdResult(done, {
          ingredient: ingredientView({ id, name, unit, shopSection, deleted })
        });
      })
  };
}

/** The changes asked for, checked before anything is read. */
function changesArg(args: Args) {
  const name = args.name === undefined ? undefined : nameArg(args, 'name');
  const unit = args.unit === undefined ? undefined : nameArg(args, 'unit', 20);
  const shopSection = sectionArg(args);
  const hidden = hiddenArg(args);
  if (
    name === undefined &&
    unit === undefined &&
    shopSection === undefined &&
    hidden === undefined
  ) {
    throw new ToolFailure('Nothing to change: give a name, unit, shopSection or hidden.');
  }
  return { name, unit, shopSection, hidden };
}

/** Case and surrounding spaces don't tell names (or units) apart, as the app compares them. */
const normal = (text: string) => text.trim().toLowerCase();

/** `update_ingredient`: changes to an ingredient, read and written under its version. */
export function updateIngredient(replay: Replay): Tool {
  return {
    name: 'update_ingredient',
    description:
      'Change an ingredient in the shared catalogue: its name, unit or shop section, or hide it or show it again. Leaves the rest as it is. Find its ID with search_catalogue. A new unit changes what every recipe line, stock change and purchase of it means: their quantities are not converted, so 500 g becomes 500 kg. A name and unit another ingredient already has is refused, naming that ingredient. Returns the ingredient as saved.',
    inputSchema: {
      type: 'object',
      properties: {
        ingredientId: {
          type: 'string',
          description: 'The ingredient’s ID, from search_catalogue.'
        },
        name: nameProperty('A new name'),
        unit: {
          type: 'string',
          description:
            'A new unit, 1 to 20 characters, such as g, ml or can. Existing quantities are not converted.'
        },
        shopSection: sectionProperty('A new shop section'),
        hidden: hiddenProperty('ingredient')
      },
      required: ['ingredientId'],
      additionalProperties: false
    },
    annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: false },
    run: (args, caller) =>
      writing(async () => {
        const ingredientId = uuidArg(
          args,
          'ingredientId',
          'an ingredient’s ID from search_catalogue'
        );
        const changes = changesArg(args);
        const api = replay(caller.token);
        const { ingredients } = await api.get('/catalogue');
        const current = ingredients.find((each) => each.id === ingredientId);
        if (!current) throw new ToolFailure(noSuchIngredient(ingredientId));
        const name = changes.name ?? current.name;
        const unit = changes.unit ?? current.unit;
        const shopSection = changes.shopSection ?? current.shopSection;
        // Only a new name or unit can make a duplicate: a section change to
        // one of an existing pair goes ahead.
        const moved =
          normal(name) !== normal(current.name) || normal(unit) !== normal(current.unit);
        if (moved) refuseDuplicate(ingredients, name, unit, ingredientId);
        const saved = await updating('ingredient', 'update_ingredient', () =>
          api.put(
            '/catalogue/ingredients/{id}',
            { id: ingredientId },
            {
              name,
              unit,
              shopSection,
              // A PUT without it clears it, and this tool can't set it yet.
              ...(current.keepsDays === undefined ? {} : { keepsDays: current.keepsDays }),
              deleted: changes.hidden ?? current.deleted,
              version: current.version
            }
          )
        );
        return jsonResult({ ingredient: ingredientView(saved) });
      })
  };
}
