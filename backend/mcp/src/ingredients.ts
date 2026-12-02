// The ingredient tool (docs/design/MCP.md, "Tools"): `update_ingredient`,
// through `PUT /catalogue/ingredients/{id}`. A patch of the name, unit and
// shop section, read and written under the ingredient's version, as the
// ingredients page edits one. Where the app warns that the new name and unit
// duplicate another ingredient's, the tool refuses, naming that ingredient.
import { ApiError } from '#lib/api/core.js';
import { findDuplicate } from '#lib/catalogue/search.js';
import { t } from '#lib/i18n/en.js';
import { SHOP_SECTIONS, type ShopSection } from '#lib/model/sections.js';
import type { Replay } from './api.js';
import { jsonResult, ToolFailure } from './results.js';
import type { Tool } from './tools.js';
import { nameArg, noSuchIngredient, uuidArg, writing } from './writes.js';

type Args = Readonly<Record<string, unknown>>;

/** The changes asked for, checked before anything is read. */
function changesArg(args: Args) {
  const name = args.name === undefined ? undefined : nameArg(args, 'name');
  const unit = args.unit === undefined ? undefined : nameArg(args, 'unit', 20);
  const { shopSection } = args;
  if (shopSection !== undefined && !SHOP_SECTIONS.includes(shopSection as ShopSection)) {
    throw new ToolFailure(`shopSection must be one of ${SHOP_SECTIONS.join(', ')}.`);
  }
  if (name === undefined && unit === undefined && shopSection === undefined) {
    throw new ToolFailure('Nothing to change: give a name, unit or shopSection.');
  }
  return { name, unit, shopSection: shopSection as ShopSection | undefined };
}

/** Case and surrounding spaces don't tell names (or units) apart, as the app compares them. */
const normal = (text: string) => text.trim().toLowerCase();

/** `update_ingredient`: changes to an ingredient, read and written under its version. */
export function updateIngredient(replay: Replay): Tool {
  return {
    name: 'update_ingredient',
    description:
      'Change an ingredient in the shared catalogue: its name, unit or shop section. Leaves the rest as it is, hidden or not. Find its ID with search_catalogue. A new unit changes what every recipe line, stock change and purchase of it means: their quantities are not converted, so 500 g becomes 500 kg. A name and unit another ingredient already has is refused, naming that ingredient. Returns the ingredient as saved.',
    inputSchema: {
      type: 'object',
      properties: {
        ingredientId: {
          type: 'string',
          description: 'The ingredient’s ID, from search_catalogue.'
        },
        name: { type: 'string', description: 'A new name, 1 to 100 characters.' },
        unit: {
          type: 'string',
          description:
            'A new unit, 1 to 20 characters, such as g, ml or can. Existing quantities are not converted.'
        },
        shopSection: {
          type: 'string',
          enum: SHOP_SECTIONS,
          description: 'A new shop section: where it’s found in a shop.'
        }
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
        const duplicate = moved && findDuplicate(ingredients, name, unit, ingredientId);
        if (duplicate) {
          throw new ToolFailure(
            `There’s already an ingredient called ${duplicate.name}, measured in ${duplicate.unit}${duplicate.deleted ? ' (hidden)' : ''}: ${duplicate.id}. Nothing was saved. Use that ingredient instead, or choose a different name or unit.`
          );
        }
        let saved;
        try {
          saved = await api.put(
            '/catalogue/ingredients/{id}',
            { id: ingredientId },
            { name, unit, shopSection, deleted: current.deleted, version: current.version }
          );
        } catch (error) {
          if (error instanceof ApiError && error.code === 'version-conflict') {
            throw new ToolFailure(
              'Someone else changed this ingredient while it was being updated, so nothing was saved: re-read it and retry. Calling update_ingredient again applies your changes to the latest version.'
            );
          }
          throw error;
        }
        return jsonResult({
          ingredient: {
            id: saved.id,
            name: saved.name,
            unit: saved.unit,
            section: t(`shopSections.${saved.shopSection}`)
          }
        });
      })
  };
}
