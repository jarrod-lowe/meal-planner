<script lang="ts">
  import { resolve } from '$app/paths';
  import type { Schemas } from '#lib/api/client.js';
  import type { Batch, BatchSource, GoesOff, LocalDateTime, StaleUse } from '#lib/engine/index.js';
  import { formatDay } from '#lib/format/dates.js';
  import { formatQuantity } from '#lib/format/quantity.js';
  import { t } from '#lib/i18n/en.js';
  import {
    coveringTripFor,
    goingOffCards,
    goingOffMeals,
    onHand,
    suggestedTripAt,
    throwOutAt,
    tripWindow,
    upcomingGoesOff,
    type GoingOffCard,
    type TripWindow
  } from './going-off.js';
  import { removeQuery } from './stock-change-draft.js';

  let {
    holidayId,
    staleUses,
    goesOff,
    batches,
    trips,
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
    /** The holiday's trips, for a planned covering trip that buys stock on hand fresh once it's thrown out. */
    trips: readonly Schemas['ShoppingTrip'][];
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

  /** The suggestion's message for each window shape: plain or after a throw-out, with a section or any. */
  const suggestionKeys = {
    window: {
      plain: ['overview.goingOff.window', 'overview.goingOff.windowAnySection'],
      then: ['overview.goingOff.thenWindow', 'overview.goingOff.thenWindowAnySection']
    },
    sameDay: {
      plain: ['overview.goingOff.windowSameDay', 'overview.goingOff.windowSameDayAnySection'],
      then: ['overview.goingOff.thenWindowSameDay', 'overview.goingOff.thenWindowSameDayAnySection']
    },
    before: {
      plain: ['overview.goingOff.before', 'overview.goingOff.beforeAnySection'],
      then: ['overview.goingOff.thenBefore', 'overview.goingOff.thenBeforeAnySection']
    }
  } as const;

  /** "A Produce trip between … keeps it fresh.", or "Then a Produce trip …" after a throw-out. */
  function windowText(
    window: TripWindow,
    firstUse: LocalDateTime,
    section: string | undefined,
    then: boolean
  ): string {
    const shape =
      window.kind === 'before'
        ? 'before'
        : window.start.slice(0, 10) === window.end.slice(0, 10)
          ? 'sameDay'
          : 'window';
    const key = suggestionKeys[shape][then ? 'then' : 'plain'][section ? 0 : 1];
    const end = window.kind === 'window' ? window.end : firstUse;
    return t(key, {
      section: section ?? '',
      start: window.kind === 'window' ? formatDay(window.start.slice(0, 10)) : '',
      end: dayTime(end),
      day: formatDay(end.slice(0, 10)),
      time: end.slice(11, 16)
    });
  }

  function view(card: GoingOffCard) {
    const found = ingredientsById.get(card.ingredientId);
    const name = found?.name ?? t('overview.goingOff.unknownIngredient');
    const batch = batches.get(card.ingredientId)?.find((item) => item.at === card.batchAt);
    const stocked = onHand(batch);
    const window = tripWindow(card.uses, found?.keepsDays ?? 0, now);
    const section = found ? t(`shopSections.${found.shopSection}`) : undefined;
    const firstUse = card.uses[0]?.at ?? '';
    // Stock on hand is thrown out first; a planned trip after that, inside the window, buys it fresh.
    const covering =
      stocked && found
        ? coveringTripFor(trips, found.shopSection, card.offFrom, card.uses, found.keepsDays ?? 0)
        : undefined;
    const suggestion = covering
      ? t('overview.goingOff.thenTrip', {
          trip: covering.name,
          day: formatDay(covering.at.slice(0, 10))
        })
      : windowText(window, firstUse, section, stocked);
    const tripsPath = resolve('/holidays/[holidayId]/trips', { holidayId });
    const at = suggestedTripAt(window, now);
    const throwOut = throwOutAt(card.offFrom, now);
    const stockPath = resolve('/holidays/[holidayId]/stock', { holidayId });
    return {
      heading: `${t(stocked ? 'overview.goingOff.cardOnHand' : 'overview.goingOff.card', {
        quantity: formatQuantity(card.quantity),
        unit: found?.unit ?? '',
        ingredient: name
      })} ${fromText(batch?.source, card.batchAt)}`,
      meals: goingOffMeals(card.uses, mealsById, recipesById),
      split: window.kind === 'before' && !covering,
      suggestion,
      throwOut: stocked
        ? {
            label: t('overview.goingOff.throwOutLabel', { ingredient: name }),
            href: `${stockPath}?${removeQuery({
              ingredientId: card.ingredientId,
              quantity: card.quantity,
              ...(throwOut === null ? {} : { at: throwOut }),
              note: t('stock.throwOutNote')
            })}`
          }
        : undefined,
      addTrip: covering
        ? undefined
        : {
            label: t('overview.goingOff.addTripLabel', { ingredient: name }),
            href: found
              ? `${tripsPath}?new=${at}&sections=${found.shopSection}`
              : `${tripsPath}?new=${at}`
          }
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
              {#if item.throwOut}
                <p>{t('overview.goingOff.onHand')}</p>
                <!-- eslint-disable-next-line svelte/no-navigation-without-resolve -- resolved in view() -->
                <a class="action" href={item.throwOut.href} aria-label={item.throwOut.label}>
                  {t('overview.goingOff.throwOut')}
                </a>
              {/if}
              {#if item.split}
                <p>{t('overview.goingOff.noWindow')}</p>
              {/if}
              <p>{item.suggestion}</p>
              {#if item.addTrip}
                <!-- eslint-disable-next-line svelte/no-navigation-without-resolve -- resolved in view() -->
                <a class="action" href={item.addTrip.href} aria-label={item.addTrip.label}>
                  {t('overview.goingOff.addTrip')}
                </a>
              {/if}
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

  .action {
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
