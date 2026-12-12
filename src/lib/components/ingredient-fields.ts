// The fields of an ingredient the user edits, and their checks (DESIGN §5.2).
import type { ShopSection } from '#lib/model/sections.js';
import { maxNameLength } from './names.js';

export interface IngredientFields {
  name: string;
  unit: string;
  shopSection: ShopSection;
  /** Whole days it keeps after buying; absent when it keeps. */
  keepsDays?: number;
}

export const maxUnitLength = 20;
export const maxKeepsDays = 365;

export interface IngredientErrors {
  name?: 'nameRequired' | 'nameTooLong';
  unit?: 'unitRequired' | 'unitTooLong';
  keepsDays?: 'keepsDaysWhole' | 'keepsDaysRange';
}

/** What the form holds: a number field is `null` (or `undefined`) when blank. */
export interface IngredientInput {
  name: string;
  unit: string;
  keepsDays?: number | null;
  /** The keep time field holds text it can't read as a number (`validity.badInput`). */
  keepsDaysUnreadable?: boolean;
}

/** The `ingredientForm.errors.*` message for each bad field. */
export function ingredientErrors({
  name,
  unit,
  keepsDays,
  keepsDaysUnreadable
}: IngredientInput): IngredientErrors {
  const errors: IngredientErrors = {};
  const trimmedName = name.trim();
  const trimmedUnit = unit.trim();
  if (!trimmedName) errors.name = 'nameRequired';
  else if (trimmedName.length > maxNameLength) errors.name = 'nameTooLong';
  if (!trimmedUnit) errors.unit = 'unitRequired';
  else if (trimmedUnit.length > maxUnitLength) errors.unit = 'unitTooLong';
  if (keepsDaysUnreadable) errors.keepsDays = 'keepsDaysWhole';
  else if (keepsDays != null) {
    if (!Number.isInteger(keepsDays)) errors.keepsDays = 'keepsDaysWhole';
    else if (keepsDays < 0 || keepsDays > maxKeepsDays) errors.keepsDays = 'keepsDaysRange';
  }
  return errors;
}

/** The fields as they save: trimmed, with no `keepsDays` when it's blank. */
export function ingredientFields({
  name,
  unit,
  shopSection,
  keepsDays
}: IngredientInput & { shopSection: ShopSection }): IngredientFields {
  const fields: IngredientFields = { name: name.trim(), unit: unit.trim(), shopSection };
  if (keepsDays != null) fields.keepsDays = keepsDays;
  return fields;
}
