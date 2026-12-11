<script lang="ts">
  import { resolve } from '$app/paths';
  import type { Schemas } from '#lib/api/client.js';
  import type { Shortfall } from '#lib/engine/index.js';
  import { formatDay } from '#lib/format/dates.js';
  import { formatQuantity } from '#lib/format/quantity.js';
  import { t } from '#lib/i18n/en.js';
  import { mealLabelOn } from '#lib/plan/meal-label.js';
  import { shortfallCards, type ShortfallCard } from './shortfall-cards.js';
  import { tripTimeBefore } from './trip-before.js';

  let {
    holidayId,
    shortfalls,
    meals,
    recipes,
    ingredients
  }: {
    holidayId: string;
    /** In the plan's order. */
    shortfalls: readonly Shortfall[];
    meals: readonly Schemas['Meal'][];
    recipes: readonly Schemas['Recipe'][];
    ingredients: readonly Schemas['Ingredient'][];
  } = $props();

  const cards = $derived(shortfallCards(shortfalls));
  const mealsById = $derived(new Map(meals.map((meal) => [meal.id, meal])));
  const ingredientsById = $derived(new Map(ingredients.map((item) => [item.id, item])));
  const recipesById = $derived(new Map(recipes.map((recipe) => [recipe.id, recipe])));

  /**
   * A named meal's name, with the day too when it has several mealtimes; a
   * nameless meal's label with its slot and day, since a recipe alone doesn't
   * say which day.
   */
  function heading(card: ShortfallCard): string {
    const meal = mealsById.get(card.mealId);
    if (!meal) return t('overview.shortfalls.unknownMeal');
    if (!meal.name) {
      const at = {
        id: card.mealtimeId,
        at: card.at,
        attendeeIds: [],
        cookIds: [],
        helpYourself: false
      };
      return mealLabelOn(meal, at, recipesById);
    }
    if (meal.mealtimes.length < 2) return meal.name;
    return t('overview.shortfalls.mealDay', {
      meal: meal.name,
      day: formatDay(card.at.slice(0, 10))
    });
  }

  /** The trips list, opening a new trip 2 hours before the card's mealtime (`?new=`). */
  const addTripHref = (card: ShortfallCard) =>
    `${resolve('/holidays/[holidayId]/trips', { holidayId })}?new=${tripTimeBefore(card.at)}`;

  function line(shortfall: Shortfall) {
    const found = ingredientsById.get(shortfall.ingredientId);
    const name = found?.name ?? t('overview.shortfalls.unknownIngredient');
    return {
      text: t('overview.shortfalls.line', {
        missing: formatQuantity(shortfall.missing),
        unit: found?.unit ?? '',
        ingredient: name,
        needed: formatQuantity(shortfall.needed),
        available: formatQuantity(shortfall.available)
      }),
      stock: t('overview.shortfalls.stock', { ingredient: name }),
      href: resolve('/holidays/[holidayId]/stock/[ingredientId]', {
        holidayId,
        ingredientId: shortfall.ingredientId
      })
    };
  }
</script>

{#snippet cardList(list: readonly ShortfallCard[], upcoming: boolean)}
  <ul class="cards">
    {#each list as card (card.mealtimeId)}
      <li>
        <article aria-labelledby="shortfall-{card.mealtimeId}">
          <h3 id="shortfall-{card.mealtimeId}">
            <a
              href={resolve('/holidays/[holidayId]/meals/[mealId]', {
                holidayId,
                mealId: card.mealId
              })}
            >
              {heading(card)}
            </a>
          </h3>
          <ul class="lines">
            {#each card.shortfalls as shortfall (shortfall.ingredientId)}
              {@const item = line(shortfall)}
              <li>
                <span class="icon" aria-hidden="true">!</span>
                <span class="text">{item.text}</span>
                <!-- eslint-disable-next-line svelte/no-navigation-without-resolve -- resolved above -->
                <a href={item.href}>{item.stock}</a>
              </li>
            {/each}
          </ul>
          {#if upcoming}
            <!-- eslint-disable-next-line svelte/no-navigation-without-resolve -- resolved above -->
            <a class="add-trip" href={addTripHref(card)}>{t('overview.shortfalls.addTrip')}</a>
          {/if}
        </article>
      </li>
    {/each}
  </ul>
{/snippet}

{#if cards.upcoming.length === 0}
  <p class="none">{t('overview.shortfalls.none')}</p>
{:else}
  {@render cardList(cards.upcoming, true)}
{/if}

{#if cards.past.length > 0}
  <details>
    <summary>{t('overview.shortfalls.past', { count: cards.past.length })}</summary>
    {@render cardList(cards.past, false)}
  </details>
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
    margin: 0;
    padding: 0;
    list-style: none;
  }

  .cards {
    gap: var(--space-3);
  }

  .lines {
    gap: var(--space-1);
  }

  article {
    display: flex;
    flex-direction: column;
    gap: var(--space-2);
    padding: var(--space-3);
    border: 1px solid var(--color-danger);
    border-radius: var(--radius-md);
  }

  h3 {
    font-size: var(--font-size-base);
    line-height: var(--line-height-tight);
    margin: 0;
  }

  .lines li {
    display: flex;
    flex-wrap: wrap;
    align-items: baseline;
    gap: var(--space-1) var(--space-3);
  }

  .icon {
    color: var(--color-danger);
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

  .add-trip {
    align-self: flex-start;
    font-weight: var(--font-weight-bold);
  }

  summary {
    cursor: pointer;
    min-block-size: 2.75rem;
    display: flex;
    align-items: center;
    font-weight: var(--font-weight-bold);
  }

  details[open] summary {
    margin-block-end: var(--space-3);
  }
</style>
