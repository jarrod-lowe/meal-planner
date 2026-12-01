<script lang="ts">
  import { resolve } from '$app/paths';
  import type { Schemas } from '#lib/api/client.js';
  import type { LocalDateTime, Warning } from '#lib/engine/index.js';
  import { formatDay } from '#lib/format/dates.js';
  import { formatQuantity } from '#lib/format/quantity.js';
  import { t } from '#lib/i18n/en.js';
  import { mealLabelOn } from '#lib/plan/meal-label.js';

  let {
    holidayId,
    warnings,
    meals,
    recipes,
    ingredients,
    stockChanges,
    trips,
    now
  }: {
    holidayId: string;
    /** In the plan's order. */
    warnings: readonly Warning[];
    meals: readonly Schemas['Meal'][];
    recipes: readonly Schemas['Recipe'][];
    ingredients: readonly Schemas['Ingredient'][];
    stockChanges: readonly Schemas['StockChange'][];
    trips: readonly Schemas['ShoppingTrip'][];
    /** Holiday-local now, for which mealtime names a nameless meal; with none, its first. */
    now: LocalDateTime | null;
  } = $props();

  interface Item {
    text: string;
    href: string;
    link: string;
    label: string;
  }

  const mealsById = $derived(new Map(meals.map((meal) => [meal.id, meal])));
  const recipesById = $derived(new Map(recipes.map((recipe) => [recipe.id, recipe])));
  const ingredientsById = $derived(new Map(ingredients.map((item) => [item.id, item])));
  const changesById = $derived(new Map(stockChanges.map((change) => [change.id, change])));
  const tripsById = $derived(new Map(trips.map((trip) => [trip.id, trip])));

  /**
   * A named meal's name; a nameless meal's label with its slot and its first
   * mealtime at or after now (or its last, once all have passed).
   */
  function mealText(mealId: string): string {
    const meal = mealsById.get(mealId);
    if (!meal) return t('overview.warnings.unknownMeal');
    if (meal.name) return meal.name;
    const sorted = meal.mealtimes.toSorted((a, b) => (a.at < b.at ? -1 : a.at > b.at ? 1 : 0));
    const next = now === null ? sorted[0] : sorted.find((mealtime) => mealtime.at >= now);
    return mealLabelOn(meal, next ?? sorted.at(-1) ?? null, recipesById);
  }

  const mealEditor = (mealId: string) =>
    resolve('/holidays/[holidayId]/meals/[mealId]', { holidayId, mealId });

  /** The change's sheet, on the Stock page (`?change=`). */
  const stockSheet = (stockChangeId: string) =>
    `${resolve('/holidays/[holidayId]/stock', { holidayId })}?change=${encodeURIComponent(stockChangeId)}`;

  /** The trip's sheet, on the trips list (`?edit=`). */
  const tripSheet = (tripId: string) =>
    `${resolve('/holidays/[holidayId]/trips', { holidayId })}?edit=${encodeURIComponent(tripId)}`;

  /** The stock change's ingredient and day, for its text and link. */
  function changeParts(stockChangeId: string) {
    const change = changesById.get(stockChangeId);
    const found = change ? ingredientsById.get(change.ingredientId) : undefined;
    return {
      ingredient: found?.name ?? t('overview.warnings.unknownIngredient'),
      unit: found?.unit ?? '',
      day: change && change.kind !== 'purchase' ? formatDay(change.at.slice(0, 10)) : ''
    };
  }

  /** A warning's text and the link to fix it; `null` for those with nothing to show yet. */
  function describe(warning: Warning): Item | null {
    switch (warning.code) {
      case 'meal-without-recipe':
      case 'missing-recipe': {
        const meal = mealText(warning.mealId);
        return {
          text:
            warning.code === 'meal-without-recipe'
              ? t('overview.warnings.mealWithoutRecipe', { meal })
              : t('overview.warnings.missingRecipe', { meal }),
          href: mealEditor(warning.mealId),
          link: t('overview.warnings.chooseRecipe'),
          label: t('overview.warnings.chooseRecipeLabel', { meal })
        };
      }
      case 'mealtime-without-attendees': {
        const found = mealsById.get(warning.mealId);
        const mealtime = found?.mealtimes.find((each) => each.id === warning.mealtimeId);
        // A nameless meal's label already gives the mealtime's day.
        const nameless = found !== undefined && !found.name && mealtime !== undefined;
        const meal = nameless
          ? mealLabelOn(found, mealtime, recipesById)
          : (found?.name ?? t('overview.warnings.unknownMeal'));
        return {
          text: nameless
            ? t('overview.warnings.mealtimeWithoutAttendeesOn', { meal })
            : t('overview.warnings.mealtimeWithoutAttendees', {
                meal,
                day: mealtime ? formatDay(mealtime.at.slice(0, 10)) : ''
              }),
          href: mealEditor(warning.mealId),
          link: t('overview.warnings.chooseEaters'),
          label: t('overview.warnings.chooseEatersLabel', { meal })
        };
      }
      case 'missing-ingredient': {
        if (warning.stockChangeId !== undefined) {
          const { day } = changeParts(warning.stockChangeId);
          return {
            text: t('overview.warnings.stockChangeMissingIngredient', { day }),
            href: stockSheet(warning.stockChangeId),
            link: t('overview.warnings.fixStockChange'),
            label: t('overview.warnings.fixStockChangeLabel', { day })
          };
        }
        if (warning.recipeId === undefined) return null;
        const recipe =
          recipesById.get(warning.recipeId)?.name ?? t('overview.warnings.unknownRecipe');
        return {
          text: t('overview.warnings.missingIngredient', { recipe }),
          href: resolve('/recipes/[recipeId]', { recipeId: warning.recipeId }),
          link: t('overview.warnings.fixRecipe'),
          label: t('overview.warnings.fixRecipeLabel', { recipe })
        };
      }
      case 'removed-more-than-stock': {
        const parts = changeParts(warning.stockChangeId);
        const found = ingredientsById.get(warning.ingredientId);
        const ingredient = found?.name ?? parts.ingredient;
        return {
          text: t('overview.warnings.removedMoreThanStock', {
            excess: formatQuantity(warning.excess),
            unit: found?.unit ?? parts.unit,
            ingredient
          }),
          href: stockSheet(warning.stockChangeId),
          link: t('overview.warnings.editStockChange'),
          label: t('overview.warnings.editStockChangeLabel', { ingredient, day: parts.day })
        };
      }
      case 'outside-holiday-dates': {
        if (warning.mealId !== undefined) {
          const meal = mealText(warning.mealId);
          return {
            text: t('overview.warnings.mealOutsideDates', { meal }),
            href: mealEditor(warning.mealId),
            link: t('overview.warnings.editMeal'),
            label: t('overview.warnings.editMealLabel', { meal })
          };
        }
        if (warning.stockChangeId !== undefined) {
          const parts = changeParts(warning.stockChangeId);
          return {
            text: t('overview.warnings.stockChangeOutsideDates', parts),
            href: stockSheet(warning.stockChangeId),
            link: t('overview.warnings.editStockChange'),
            label: t('overview.warnings.editStockChangeLabel', parts)
          };
        }
        if (warning.tripId !== undefined) {
          const trip = tripsById.get(warning.tripId)?.name ?? t('overview.warnings.unknownTrip');
          return {
            text: t('overview.warnings.tripOutsideDates', { trip }),
            href: tripSheet(warning.tripId),
            link: t('overview.warnings.editTrip'),
            label: t('overview.warnings.editTripLabel', { trip })
          };
        }
        return null;
      }
      case 'trip-not-finished': {
        const trip = tripsById.get(warning.tripId)?.name ?? t('overview.warnings.unknownTrip');
        return {
          text: t('overview.warnings.tripNotFinished', { trip }),
          href: resolve('/holidays/[holidayId]/trips/[tripId]', {
            holidayId,
            tripId: warning.tripId
          }),
          link: t('overview.warnings.openTrip'),
          label: t('overview.warnings.openTripLabel', { trip })
        };
      }
      default:
        // The engine doesn't raise the others until the phases that need them.
        return null;
    }
  }

  const items = $derived(warnings.map(describe).filter((item): item is Item => item !== null));
</script>

{#if items.length === 0}
  <p class="none">{t('overview.warnings.none')}</p>
{:else}
  <ul>
    {#each items as item, index (index)}
      <li>
        <span class="icon" aria-hidden="true">⚠</span>
        <span class="text">{item.text}</span>
        <!-- eslint-disable-next-line svelte/no-navigation-without-resolve -- resolved above -->
        <a href={item.href} aria-label={item.label}>{item.link}</a>
      </li>
    {/each}
  </ul>
{/if}

<style>
  p {
    margin: 0;
  }

  .none {
    color: var(--color-text-muted);
  }

  ul {
    display: flex;
    flex-direction: column;
    gap: var(--space-2);
    margin: 0;
    padding: 0;
    list-style: none;
  }

  li {
    display: flex;
    flex-wrap: wrap;
    align-items: baseline;
    gap: var(--space-1) var(--space-3);
    padding: var(--space-3);
    border: 1px solid var(--color-warning);
    border-radius: var(--radius-md);
  }

  .icon {
    color: var(--color-warning);
    font-weight: var(--font-weight-bold);
  }

  .text {
    flex: 1 1 14rem;
    overflow-wrap: anywhere;
  }

  a {
    color: var(--color-primary);
    min-block-size: 2.75rem;
    display: inline-flex;
    align-items: center;
  }
</style>
