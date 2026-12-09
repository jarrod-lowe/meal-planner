<script lang="ts">
  // The cooking view (DESIGN §7.4, Cooking): one mealtime's recipe, scaled by
  // the plan, with its shortfalls, diet notes and the recipe's notes. Read-only.
  // The eaters' icons are badged with their diet notes, and the notes are
  // listed too, as a phone has no hover to show an icon's name.
  import { resolve } from '$app/paths';
  import type { Schemas } from '#lib/api/client.js';
  import type { Plan } from '#lib/engine/index.js';
  import { formatDay } from '#lib/format/dates.js';
  import { formatQuantity } from '#lib/format/quantity.js';
  import { t } from '#lib/i18n/en.js';
  import { DIETARY_NEEDS, dietNotes } from '#lib/model/diet.js';
  import { cookingView } from '#lib/plan/cooking.js';
  import { mealLabel } from '#lib/plan/meal-label.js';
  import DietSymbols from './DietSymbols.svelte';
  import EaterIcons from './EaterIcons.svelte';
  import { dietNoteText } from './diet-notes.js';

  let {
    holidayId,
    holidayName,
    mealId,
    mealtimeId,
    meal,
    recipes,
    ingredients,
    attendees,
    plan
  }: {
    holidayId: string;
    /** For the page's title. */
    holidayName: string;
    /** The meal from the route, for the back link even when it doesn't exist. */
    mealId: string;
    mealtimeId: string;
    /** The stored meal, or `undefined` when there's no such meal. */
    meal: Schemas['Meal'] | undefined;
    recipes: readonly Schemas['Recipe'][];
    ingredients: readonly Schemas['Ingredient'][];
    attendees: readonly Schemas['Attendee'][];
    /** The holiday's plan, or `null` while it can't be worked out. */
    plan: Pick<Plan, 'consumption' | 'shortfalls'> | null;
  } = $props();

  const recipesById = $derived(new Map(recipes.map((recipe) => [recipe.id, recipe])));
  const recipe = $derived(
    !meal || meal.recipeId === null ? undefined : recipesById.get(meal.recipeId)
  );
  const mealtime = $derived(meal?.mealtimes.find((each) => each.id === mealtimeId));
  const view = $derived(
    meal && plan ? cookingView(plan, meal, mealtimeId, recipe, ingredients, attendees) : undefined
  );
  const label = $derived(meal ? mealLabel(meal, recipesById) : '');
  const at = $derived(
    mealtime
      ? t('cook.at', { day: formatDay(mealtime.at.slice(0, 10)), time: mealtime.at.slice(11, 16) })
      : ''
  );
  /** The mealtime's diet notes, for the eaters' badges and the list below them. */
  const diet = $derived(mealtime && recipe ? dietNotes(mealtime, attendees, recipe) : []);
  const notes = $derived(
    recipe
      ? diet.map((note) => ({
          key: `${note.attendee.id} ${note.need}`,
          text: dietNoteText(note, recipe.name)
        }))
      : []
  );
  const hasSuitability = $derived(DIETARY_NEEDS.some((need) => recipe?.suitability[need]));
  const recipeNotes = $derived(recipe?.notes.trim() ? recipe.notes : '');
  const mealHref = $derived(resolve('/holidays/[holidayId]/meals/[mealId]', { holidayId, mealId }));
</script>

<svelte:head>
  <title>
    {view
      ? t('cook.title', { name: label, holiday: holidayName })
      : t('cook.nothing.title', { holiday: holidayName })}
  </title>
</svelte:head>

<div class="cooking">
  <a class="back" href={mealHref}>{t('cook.back')}</a>

  {#if view}
    <header>
      <h1>{label}</h1>
      <p class="when">{at}</p>
      <p class="servings">
        {t('cook.servings', { servings: view.servings, recipeServes: view.recipeServes })}
      </p>
      <!--
        Everyone eating, all shown: the cook needs to see exactly who. An eater
        with diet notes is badged and named by them (DIET_NOTE_BADGES.md).
      -->
      <EaterIcons eaters={view.eaters} cap={null} notes={diet} recipeName={recipe?.name} />
      {#if recipe && hasSuitability}
        <p class="suitability"><DietSymbols suitability={recipe.suitability} /></p>
      {/if}
    </header>

    {#if notes.length > 0}
      <ul class="diet" aria-label={t('dietNotes.label')}>
        {#each notes as note (note.key)}
          <li>{note.text}</li>
        {/each}
      </ul>
    {/if}

    <section aria-labelledby="cook-ingredients">
      <h2 id="cook-ingredients">{t('cook.ingredients')}</h2>
      {#if view.lines.length === 0}
        <p class="muted">{t('cook.noIngredients')}</p>
      {:else}
        <ul class="lines" aria-labelledby="cook-ingredients">
          {#each view.lines as line (line.ingredient.id)}
            <li class={{ short: line.short !== undefined }}>
              <span class="amount">
                {t('cook.amount', {
                  quantity: formatQuantity(line.quantity),
                  unit: line.ingredient.unit
                })}
              </span>
              <span class="name">{line.ingredient.name}</span>
              {#if line.short !== undefined}
                <span class="short-by">
                  {t('cook.short', {
                    missing: formatQuantity(line.short),
                    unit: line.ingredient.unit
                  })}
                </span>
              {/if}
            </li>
          {/each}
        </ul>
      {/if}
    </section>

    {#if recipeNotes}
      <section aria-labelledby="cook-notes">
        <h2 id="cook-notes">{t('cook.notes')}</h2>
        <p class="notes">{recipeNotes}</p>
        {#if view.servings !== view.recipeServes}
          <p class="muted">{t('cook.notScaled')}</p>
        {/if}
      </section>
    {/if}
  {:else}
    <h1>{t('cook.nothing.heading')}</h1>
    <p>{t('cook.nothing.message')}</p>
  {/if}
</div>

<style>
  .cooking {
    display: flex;
    flex-direction: column;
    gap: var(--space-6);
  }

  .back {
    color: var(--color-primary);
    align-self: start;
  }

  header {
    display: flex;
    flex-direction: column;
    gap: var(--space-1);
  }

  h1 {
    font-size: var(--font-size-2xl);
    line-height: var(--line-height-tight);
    margin: 0;
    overflow-wrap: anywhere;
  }

  h2 {
    font-size: var(--font-size-lg);
    margin: 0 0 var(--space-3);
  }

  p {
    margin: 0;
  }

  .when,
  .servings,
  .muted {
    color: var(--color-text-muted);
  }

  .servings {
    font-weight: var(--font-weight-bold);
  }

  /* The recipe's suitability symbols (DESIGN §7.4), a size up to read at arm's length. */
  .suitability {
    font-size: var(--font-size-lg);
    --diet-icon-halo: var(--color-surface);
  }

  /* Diet notes (DESIGN §7.4): plain text, not warnings. */
  .diet {
    display: flex;
    flex-direction: column;
    gap: var(--space-1);
    margin: 0;
    padding: 0;
    list-style: none;
    color: var(--color-text-muted);
    overflow-wrap: anywhere;
  }

  .lines {
    display: flex;
    flex-direction: column;
    margin: 0;
    padding: 0;
    list-style: none;
  }

  .lines li {
    display: flex;
    flex-wrap: wrap;
    align-items: baseline;
    column-gap: var(--space-3);
    row-gap: var(--space-1);
    padding-block: var(--space-3);
    border-block-end: 1px solid var(--color-border);
    font-size: var(--font-size-lg);
    overflow-wrap: anywhere;
  }

  .amount {
    font-weight: var(--font-weight-bold);
    font-variant-numeric: tabular-nums;
  }

  .name {
    flex: 1 1 auto;
  }

  /* A shortfall says how short in text; the colour only adds to it. */
  .short-by {
    flex-basis: 100%;
    color: var(--color-warning);
    font-weight: var(--font-weight-bold);
    font-size: var(--font-size-base);
  }

  .lines li.short {
    border-inline-start: 4px solid var(--color-warning);
    padding-inline-start: var(--space-3);
  }

  /* The recipe's notes as written: line breaks kept, long lines wrapped. */
  .notes {
    white-space: pre-wrap;
    overflow-wrap: anywhere;
    margin-block-end: var(--space-3);
  }
</style>
