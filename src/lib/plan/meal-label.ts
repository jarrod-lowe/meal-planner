// What a meal is called in every view (PHASE_9 Decisions). A meal's name is
// optional: a nameless meal goes by its recipe, or by its slot when it has no
// recipe (or a missing one). Named meals show their name, as before.
import type { Meal, Mealtime } from '#lib/engine/index.js';
import { formatDay, formatShortDateRange } from '#lib/format/dates.js';
import { t } from '#lib/i18n/en.js';

/** The recipes a label can name, by ID; only the name is read. */
export type RecipeNames = ReadonlyMap<string, { readonly name: string }>;

type LabelledMeal = Pick<Meal, 'name' | 'slot' | 'recipeId'>;

/** "Brekkie", else the recipe's name ("Pancakes"), else the slot ("Dinner"). */
export function mealLabel(meal: LabelledMeal, recipes: RecipeNames): string {
  if (meal.name) return meal.name;
  const recipe = meal.recipeId === null ? undefined : recipes.get(meal.recipeId);
  return recipe?.name ?? t(`slots.${meal.slot}`);
}

/** The day of `mealtime`, or the whole meal's day or range; `""` for a meal with no mealtimes. */
function when(meal: Pick<Meal, 'mealtimes'>, mealtime: Mealtime | null): string {
  if (mealtime) return formatDay(mealtime.at.slice(0, 10));
  const days = meal.mealtimes.map((each) => each.at.slice(0, 10)).sort();
  const first = days[0];
  const last = days.at(-1);
  if (first === undefined || last === undefined) return '';
  return first === last ? formatDay(first) : formatShortDateRange(first, last);
}

/**
 * The label with the slot and day: "Pancakes · Breakfast, Sat 2 Jan", or
 * "Dinner, Sat 2 Jan" when the label already is the slot, named or not
 * (ignoring case and spaces: a meal named "dinner"). With no `mealtime`, the
 * whole meal: its one day, or its range ("Pancakes · Breakfast, 2–5 Jan").
 */
export function mealLabelOn(
  meal: LabelledMeal & Pick<Meal, 'mealtimes'>,
  mealtime: Mealtime | null,
  recipes: RecipeNames
): string {
  const label = mealLabel(meal, recipes);
  const day = when(meal, mealtime);
  if (!day) return label;
  const slot = t(`slots.${meal.slot}`);
  return label.trim().toLowerCase() === slot.toLowerCase()
    ? t('mealLabel.slotOnly', { slot, when: day })
    : t('mealLabel.withSlot', { label, slot, when: day });
}
