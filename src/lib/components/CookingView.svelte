<script lang="ts">
  // The cooking view (DESIGN §7.4, Cooking): one mealtime's recipe, scaled by
  // the plan, with its shortfalls, how fresh its stock is, diet notes and the
  // recipe's notes. It changes nothing in the plan; ticked lines and note
  // tick-boxes are kept on the device (cook-ticks.ts). The eaters' icons are
  // badged with their diet notes, and the notes are listed too, as a phone has
  // no hover to show an icon's name. The eaters' person notes follow, in their
  // own list. Recipe and person notes are rendered as markdown by NoteText,
  // with live tick-boxes.
  import { tick } from 'svelte';
  import { resolve } from '$app/paths';
  import type { Schemas } from '#lib/api/client.js';
  import { cookTicks, pruneTicks, type TickStorage } from '#lib/cook-ticks.js';
  import type { Plan } from '#lib/engine/index.js';
  import { formatDay } from '#lib/format/dates.js';
  import { formatQuantity } from '#lib/format/quantity.js';
  import { t } from '#lib/i18n/en.js';
  import { DIETARY_NEEDS, dietNotes } from '#lib/model/diet.js';
  import { allNoteTickKeys } from '#lib/notes/ticks.js';
  import { cookingView } from '#lib/plan/cooking.js';
  import { mealLabel } from '#lib/plan/meal-label.js';
  import CookList from './CookList.svelte';
  import DietSymbols from './DietSymbols.svelte';
  import EaterIcons from './EaterIcons.svelte';
  import NoteText from './NoteText.svelte';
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
    plan: Pick<Plan, 'consumption' | 'shortfalls' | 'batches'> | null;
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
  /** The eaters with a person note, in attendee order; not tied to the recipe. */
  const noted = $derived(view?.eaters.filter((eater) => eater.attendee.note.trim() !== '') ?? []);
  const hasSuitability = $derived(DIETARY_NEEDS.some((need) => recipe?.suitability[need]));
  const recipeNotes = $derived(recipe?.notes.trim() ? recipe.notes : '');
  // Ticked lines (TICK_INGREDIENTS.md), kept on this device per mealtime.
  // Reading `localStorage` can throw (a SecurityError), so that reads as none:
  // ticks then last for the page's lifetime.
  function tickStorage(): TickStorage | undefined {
    try {
      return globalThis.localStorage;
    } catch {
      return undefined;
    }
  }
  const storage = tickStorage();
  // Before the first load, so a stale entry for this mealtime isn't shown.
  pruneTicks(storage, Date.now());
  const tickStore = $derived(cookTicks(storage, mealtimeId));
  // Follows the mealtime's stored ticks, and each toggle's result.
  let ticks = $derived(tickStore.ticks);
  // The note tick-box keys that belong to a note shown. A stored key flips its
  // item's written state, so any relevant stored key means something to clear,
  // even an item written `[x]` that the cook unticked.
  const noteKeys = $derived(
    allNoteTickKeys([
      { scope: 'recipe', text: recipeNotes },
      ...noted.map((eater) => ({ scope: eater.attendee.id, text: eater.attendee.note }))
    ])
  );
  const anyTicked = $derived(
    (view?.lines.some((line) => ticks.has(line.ingredient.id)) ?? false) ||
      [...ticks].some((key) => noteKeys.has(key))
  );

  function toggle(key: string) {
    ticks = tickStore.toggle(key, Date.now());
  }

  let page: HTMLDivElement | undefined = $state();
  let linesList: HTMLUListElement | undefined = $state();

  // The button goes once nothing is ticked, so focus moves to the first line
  // (or, with no lines, the page's first tick-box) rather than dropping to the
  // page.
  async function clearTicks() {
    tickStore.clear();
    ticks = tickStore.ticks;
    await tick();
    const selector = 'input[type="checkbox"]';
    (
      linesList?.querySelector<HTMLInputElement>(selector) ??
      page?.querySelector<HTMLInputElement>(selector)
    )?.focus();
  }

  const mealHref = $derived(resolve('/holidays/[holidayId]/meals/[mealId]', { holidayId, mealId }));
</script>

<svelte:head>
  <title>
    {view
      ? t('cook.title', { name: label, holiday: holidayName })
      : t('cook.nothing.title', { holiday: holidayName })}
  </title>
</svelte:head>

<div class="cooking" bind:this={page}>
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
      <!-- Who's cooking (COOKS.md), with icons; only a label, not among the eaters. -->
      {#if view.cooks.length > 0 || view.helpYourself}
        <p><CookList cooks={view.cooks} helpYourself={view.helpYourself} icons /></p>
      {/if}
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

    {#if noted.length > 0}
      <ul class="diet person-notes" aria-label={t('cook.personNotes')}>
        {#each noted as eater (eater.attendee.id)}
          <li>
            <strong class="eater">{eater.attendee.name}</strong>
            <NoteText
              text={eater.attendee.note}
              ticks={{ scope: eater.attendee.id, stored: ticks, toggle }}
            />
          </li>
        {/each}
      </ul>
    {/if}

    <section aria-labelledby="cook-ingredients">
      <h2 id="cook-ingredients">{t('cook.ingredients')}</h2>
      {#if view.lines.length === 0}
        <p class="muted">{t('cook.noIngredients')}</p>
      {:else}
        <ul class="lines" aria-labelledby="cook-ingredients" bind:this={linesList}>
          {#each view.lines as line (line.ingredient.id)}
            {@const ticked = ticks.has(line.ingredient.id)}
            <li
              class={{
                short: line.short !== undefined,
                stale: line.freshness?.stale === true,
                ticked
              }}
            >
              <!-- The whole line is the tap target, and names the checkbox. -->
              <label>
                <input
                  type="checkbox"
                  checked={ticked}
                  onchange={() => toggle(line.ingredient.id)}
                />
                <span class="text">
                  <span class="amount">
                    {t('cook.amount', {
                      quantity: formatQuantity(line.quantity),
                      unit: line.ingredient.unit
                    })}
                  </span>
                  <span class="name">{line.ingredient.name}</span>
                  {#if line.freshness && !line.freshness.stale}
                    <span class="pill">{t('cook.useSoon')}</span>
                  {/if}
                  {#if line.short !== undefined}
                    <span class="short-by">
                      {t('cook.short', {
                        missing: formatQuantity(line.short),
                        unit: line.ingredient.unit
                      })}
                    </span>
                  {/if}
                  {#if line.freshness}
                    <span class="freshness">{line.freshness.text}</span>
                  {/if}
                </span>
              </label>
            </li>
          {/each}
        </ul>
      {/if}
      <!-- Shown for a note's tick too, even when the recipe has no lines. -->
      {#if anyTicked}
        <button type="button" class="clear" onclick={clearTicks}>{t('cook.clearTicks')}</button>
      {/if}
    </section>

    <!-- Other stock to use up (INGREDIENT_LIFETIMES.md), soonest off first. -->
    {#if view.useSoon.length > 0}
      <section aria-labelledby="cook-use-soon">
        <h2 id="cook-use-soon">{t('cook.useSoon')}</h2>
        <ul class="use-soon" aria-labelledby="cook-use-soon">
          {#each view.useSoon as item (item.ingredient.id)}
            <li>
              {t('cook.useSoonItem', {
                name: item.ingredient.name,
                quantity: formatQuantity(item.quantity),
                unit: item.ingredient.unit,
                text: item.text
              })}
            </li>
          {/each}
        </ul>
      </section>
    {/if}

    {#if recipeNotes}
      <section aria-labelledby="cook-notes">
        <h2 id="cook-notes">{t('cook.notes')}</h2>
        <div class="notes">
          <NoteText text={recipeNotes} ticks={{ scope: 'recipe', stored: ticks, toggle }} />
        </div>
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

  /* Person notes, styled as the diet notes: each eater's name, then their note. */
  .person-notes {
    gap: var(--space-3);
  }

  .eater {
    display: block;
    color: var(--color-text);
    font-weight: var(--font-weight-bold);
  }

  .lines {
    display: flex;
    flex-direction: column;
    margin: 0;
    padding: 0;
    list-style: none;
  }

  .lines li {
    border-block-end: 1px solid var(--color-border);
    font-size: var(--font-size-lg);
    overflow-wrap: anywhere;
  }

  /* The whole line is the tap target, comfortably tall. */
  .lines label {
    display: flex;
    align-items: baseline;
    gap: var(--space-3);
    min-block-size: 2.75rem;
    padding-block: var(--space-3);
    cursor: pointer;
  }

  .lines input {
    flex: none;
    inline-size: 1.25rem;
    block-size: 1.25rem;
    margin: 0;
    accent-color: var(--color-primary);
    cursor: pointer;
    /* Sits on the text's first line, however the line wraps. */
    align-self: start;
    margin-block-start: 0.2em;
  }

  .text {
    flex: 1 1 auto;
    min-inline-size: 0;
    display: flex;
    flex-wrap: wrap;
    align-items: baseline;
    column-gap: var(--space-3);
    row-gap: var(--space-1);
  }

  /* Ticked: struck through and muted; shortfall and freshness text keep their warning colour. */
  .ticked .text {
    color: var(--color-text-muted);
    text-decoration: line-through;
  }

  .amount {
    font-weight: var(--font-weight-bold);
    font-variant-numeric: tabular-nums;
  }

  .name {
    flex: 1 1 auto;
  }

  /* A shortfall, or stock that may be off, says so in text; the colour only adds to it. */
  .short-by,
  .freshness {
    flex-basis: 100%;
    color: var(--color-warning);
    font-weight: var(--font-weight-bold);
    font-size: var(--font-size-base);
  }

  .lines li.short,
  .lines li.stale {
    border-inline-start: 4px solid var(--color-warning);
    padding-inline-start: var(--space-3);
  }

  /* Use soon, in text: the warning colour only adds to it. As the stock page's pill. */
  .pill {
    padding: 0 var(--space-2);
    border: 1px solid var(--color-warning);
    border-radius: var(--radius-full);
    color: var(--color-warning);
    font-size: var(--font-size-sm);
    font-weight: var(--font-weight-bold);
    white-space: nowrap;
  }

  .use-soon {
    display: flex;
    flex-direction: column;
    gap: var(--space-2);
    margin: 0;
    padding: 0;
    list-style: none;
    overflow-wrap: anywhere;
  }

  .clear {
    display: block;
    margin-block-start: var(--space-3);
    font: inherit;
    cursor: pointer;
    min-block-size: 2.75rem;
    padding: var(--space-2) var(--space-4);
    color: var(--color-text);
    background: var(--color-surface);
    border: 1px solid var(--color-border);
    border-radius: var(--radius-md);
  }

  /* The recipe's notes, formatted by NoteText, spaced from the line below. */
  .notes {
    margin-block-end: var(--space-3);
  }
</style>
