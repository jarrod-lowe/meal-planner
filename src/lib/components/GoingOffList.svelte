<script lang="ts">
  import { resolve } from '$app/paths';
  import type { Schemas } from '#lib/api/client.js';
  import type { Batch, BatchSource, GoesOff, LocalDateTime, StaleUse } from '#lib/engine/index.js';
  import { formatDay } from '#lib/format/dates.js';
  import { formatQuantity } from '#lib/format/quantity.js';
  import { t } from '#lib/i18n/en.js';
  import {
    goingOffCards,
    goingOffMeals,
    suggestedTripAt,
    tripWindow,
    upcomingGoesOff,
    type GoingOffCard
  } from './going-off.js';

  let {
    holidayId,
    staleUses,
    goesOff,
    batches,
    meals,
    recipes,
    ingredients,
    now
  }: {
    holidayId: string;
    /** In the plan's order. */
    staleUses: readonly StaleUse[];
    /** In the plan's order. */
    goesOff: readonly GoesOff[];
    /** `plan.batches`, for where each card's batch came from. */
    batches: ReadonlyMap<string, readonly Batch[]>;
    meals: readonly Schemas['Meal'][];
    recipes: readonly Schemas['Recipe'][];
    ingredients: readonly Schemas['Ingredient'][];
    /** Holiday-local now, or null before it's known. */
    now: LocalDateTime | null;
  } = $props();

  const uid = $props.id();
  const ingredientsById = $derived(new Map(ingredients.map((item) => [item.id, item])));
  const mealsById = $derived(new Map(meals.map((meal) => [meal.id, meal])));
  const recipesById = $derived(new Map(recipes.map((recipe) => [recipe.id, recipe])));
  const cards = $derived(goingOffCards(staleUses));
  const unused = $derived(upcomingGoesOff(goesOff, now));

  const dayTime = (at: LocalDateTime) =>
    t('overview.goingOff.at', { day: formatDay(at.slice(0, 10)), time: at.slice(11, 16) });

  /** "(bought Sat 12 Dec)" for a trip's batch, "(added …)" for a manual add. */
  const fromText = (source: BatchSource | undefined, at: LocalDateTime) =>
    t(source?.type === 'manual' ? 'overview.goingOff.added' : 'overview.goingOff.bought', {
      day: formatDay(at.slice(0, 10))
    });

  function view(card: GoingOffCard) {
    const found = ingredientsById.get(card.ingredientId);
    const name = found?.name ?? t('overview.goingOff.unknownIngredient');
    const source = batches.get(card.ingredientId)?.find((item) => item.at === card.batchAt)?.source;
    const window = tripWindow(card.uses, found?.keepsDays ?? 0, now);
    const section = found ? t(`shopSections.${found.shopSection}`) : undefined;
    const end = dayTime(window.kind === 'window' ? window.end : (card.uses[0]?.at ?? ''));
    let suggestion: string;
    if (window.kind === 'window' && window.start.slice(0, 10) === window.end.slice(0, 10)) {
      const day = formatDay(window.end.slice(0, 10));
      const time = window.end.slice(11, 16);
      suggestion = section
        ? t('overview.goingOff.windowSameDay', { section, day, time })
        : t('overview.goingOff.windowSameDayAnySection', { day, time });
    } else if (window.kind === 'window') {
      const start = formatDay(window.start.slice(0, 10));
      suggestion = section
        ? t('overview.goingOff.window', { section, start, end })
        : t('overview.goingOff.windowAnySection', { start, end });
    } else {
      suggestion = section
        ? t('overview.goingOff.before', { section, end })
        : t('overview.goingOff.beforeAnySection', { end });
    }
    const trips = resolve('/holidays/[holidayId]/trips', { holidayId });
    const at = suggestedTripAt(window, now);
    return {
      heading: `${t('overview.goingOff.card', {
        quantity: formatQuantity(card.quantity),
        unit: found?.unit ?? '',
        ingredient: name
      })} ${fromText(source, card.batchAt)}`,
      meals: goingOffMeals(card.uses, mealsById, recipesById),
      split: window.kind === 'before',
      suggestion,
      addTripLabel: t('overview.goingOff.addTripLabel', { ingredient: name }),
      href: found ? `${trips}?new=${at}&sections=${found.shopSection}` : `${trips}?new=${at}`
    };
  }

  function unusedLine(item: GoesOff): string {
    const found = ingredientsById.get(item.ingredientId);
    return `${t('overview.goingOff.unusedLine', {
      quantity: formatQuantity(item.quantity),
      unit: found?.unit ?? '',
      ingredient: found?.name ?? t('overview.goingOff.unknownIngredient'),
      day: formatDay(item.goodThrough)
    })} ${fromText(item.source, item.batchAt)}`;
  }
</script>

{#if cards.length > 0 || unused.length > 0}
  <section aria-labelledby="{uid}-heading">
    <h2 id="{uid}-heading">{t('overview.goingOff.heading')}</h2>
    {#if cards.length > 0}
      <ul class="cards">
        {#each cards as card, index (`${card.ingredientId} ${card.batchAt}`)}
          {@const item = view(card)}
          <li>
            <article aria-labelledby="{uid}-card-{index}">
              <h3 id="{uid}-card-{index}">{item.heading}</h3>
              <p id="{uid}-meals-{index}">{t('overview.goingOff.usedFor')}</p>
              <ul class="meals" aria-labelledby="{uid}-meals-{index}">
                {#each item.meals as meal (meal.mealId)}
                  <li>
                    <a
                      href={resolve('/holidays/[holidayId]/meals/[mealId]', {
                        holidayId,
                        mealId: meal.mealId
                      })}
                    >
                      {meal.label}
                    </a>
                  </li>
                {/each}
              </ul>
              {#if item.split}
                <p>{t('overview.goingOff.noWindow')}</p>
              {/if}
              <p>{item.suggestion}</p>
              <!-- eslint-disable-next-line svelte/no-navigation-without-resolve -- resolved in view() -->
              <a class="add-trip" href={item.href} aria-label={item.addTripLabel}>
                {t('overview.goingOff.addTrip')}
              </a>
            </article>
          </li>
        {/each}
      </ul>
    {/if}
    {#if unused.length > 0}
      <details>
        <summary>{t('overview.goingOff.unused', { count: unused.length })}</summary>
        <ul class="unused">
          {#each unused as item, index (index)}
            <li>{unusedLine(item)}</li>
          {/each}
        </ul>
      </details>
    {/if}
  </section>
{/if}

<style>
  section {
    display: flex;
    flex-direction: column;
    gap: var(--space-3);
  }

  h2 {
    font-size: var(--font-size-lg);
    line-height: var(--line-height-tight);
    margin: 0;
  }

  h3 {
    font-size: var(--font-size-base);
    line-height: var(--line-height-tight);
    margin: 0;
    overflow-wrap: anywhere;
  }

  p {
    margin: 0;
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

  .unused {
    gap: var(--space-1);
  }

  article {
    display: flex;
    flex-direction: column;
    gap: var(--space-2);
    padding: var(--space-3);
    border: 1px solid var(--color-warning);
    border-radius: var(--radius-md);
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
