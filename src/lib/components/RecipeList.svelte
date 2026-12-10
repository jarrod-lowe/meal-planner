<script lang="ts">
  import { resolve } from '$app/paths';
  import {
    searchRecipes,
    type RecipeFilter,
    type SuitabilityChoice
  } from '#lib/catalogue/search.js';
  import { tagsInUse } from '#lib/catalogue/tags.js';
  import { t } from '#lib/i18n/en.js';
  import { DIETARY_NEEDS, type DietaryNeed } from '#lib/model/diet.js';
  import {
    catalogue as appCatalogue,
    type CatalogueStore,
    type Recipe
  } from '#lib/stores/catalogue.svelte.js';
  import DietSymbols from './DietSymbols.svelte';

  let { store = appCatalogue }: { store?: CatalogueStore } = $props();

  const uid = $props.id();

  let query = $state('');
  let showHidden = $state(false);

  type Choice = 'any' | 'suits' | 'suitsOrAdaptable';
  const CHOICES: readonly Choice[] = ['any', 'suits', 'suitsOrAdaptable'];
  const ACCEPTS: Record<Exclude<Choice, 'any'>, readonly SuitabilityChoice[]> = {
    suits: ['suits'],
    suitsOrAdaptable: ['suits', 'adaptable']
  };

  // Component state only: not in the URL, not kept between visits (RECIPE_SEARCH).
  let choices = $state<Record<DietaryNeed, Choice>>(
    Object.fromEntries(DIETARY_NEEDS.map((need) => [need, 'any'])) as Record<DietaryNeed, Choice>
  );

  // The tags of the recipes shown, for the toggle chips.
  const shownTags = $derived(tagsInUse(store.recipes, { includeHidden: showHidden }));
  /** The chips pressed, in the order pressed. Component state only, like the selects. */
  let chosenTags = $state<string[]>([]);
  const isChosen = (tag: string) =>
    chosenTags.some((chosen) => chosen.toLowerCase() === tag.toLowerCase());
  // Only chips still shown filter: turning off Show hidden drops a hidden recipe's tag.
  const activeTags = $derived(shownTags.filter(isChosen));

  function toggleTag(tag: string) {
    chosenTags = isChosen(tag)
      ? chosenTags.filter((chosen) => chosen.toLowerCase() !== tag.toLowerCase())
      : [...chosenTags, tag];
  }

  const filter = $derived.by((): RecipeFilter => {
    const suitability: NonNullable<RecipeFilter['suitability']> = {};
    for (const need of DIETARY_NEEDS) {
      const choice = choices[need];
      if (choice !== 'any') suitability[need] = ACCEPTS[choice];
    }
    return { suitability, tags: activeTags };
  });

  const results = $derived(
    searchRecipes(store.recipes, query, { includeHidden: showHidden, filter })
  );
  const trimmed = $derived(query.trim());

  const ingredientCount = (recipe: Recipe) =>
    recipe.lines.length === 1
      ? t('recipes.oneIngredient')
      : t('recipes.ingredientCount', { count: recipe.lines.length });
</script>

<div class="recipes">
  <div class="controls">
    <div class="toolbar">
      <div class="search">
        <label for="{uid}-search">{t('recipes.search')}</label>
        <input id="{uid}-search" type="search" autocomplete="off" bind:value={query} />
      </div>
      <label class="toggle">
        <input type="checkbox" bind:checked={showHidden} />
        {t('recipes.showHidden')}
      </label>
      <a class="new" href={resolve('/recipes/[recipeId]', { recipeId: 'new' })}>
        {t('recipes.new')}
      </a>
    </div>
    <div class="filters" role="group" aria-label={t('recipes.filter.label')}>
      {#each DIETARY_NEEDS as need (need)}
        <div class="filter">
          <label for="{uid}-{need}">{t(`dietaryNeeds.${need}`)}</label>
          <select id="{uid}-{need}" bind:value={choices[need]}>
            {#each CHOICES as choice (choice)}
              <option value={choice}>{t(`recipes.filter.${choice}`)}</option>
            {/each}
          </select>
        </div>
      {/each}
    </div>
    {#if shownTags.length > 0}
      <div class="tag-chips" role="group" aria-label={t('recipes.tags.label')}>
        {#each shownTags as tag (tag)}
          <button
            type="button"
            class="tag-chip"
            aria-pressed={activeTags.includes(tag)}
            onclick={() => toggleTag(tag)}
          >
            {tag}
          </button>
        {/each}
      </div>
    {/if}
  </div>

  {#if store.recipes.length === 0}
    <p class="muted">{t('recipes.empty')}</p>
  {:else if results.length === 0}
    <p class="muted">
      {trimmed ? t('recipes.noMatches', { query: trimmed }) : t('recipes.noFilterMatches')}
    </p>
  {:else}
    <ul aria-label={t('recipes.heading')}>
      {#each results as recipe (recipe.id)}
        <li>
          <div class="summary">
            <a href={resolve('/recipes/[recipeId]', { recipeId: recipe.id })}>{recipe.name}</a>
            <span class="muted">
              {t('recipes.serves', { count: recipe.servings })} · {ingredientCount(recipe)}
            </span>
            <DietSymbols suitability={recipe.suitability} />
            {#if recipe.tags.length > 0}
              <span class="tags">
                <span class="visually-hidden">{t('recipes.tags.onRecipe')}</span>
                {#each recipe.tags as tag (tag)}
                  <span class="tag">{tag}</span>
                {/each}
              </span>
            {/if}
            {#if recipe.deleted}
              <span class="badge">{t('recipes.hidden')}</span>
            {/if}
          </div>
          {#if recipe.deleted}
            <button
              type="button"
              aria-label={t('recipes.showAgainLabel', { name: recipe.name })}
              onclick={() => store.show('recipes', recipe.id)}
            >
              {t('recipes.showAgain')}
            </button>
          {/if}
        </li>
      {/each}
    </ul>
  {/if}
</div>

<style>
  .recipes {
    display: flex;
    flex-direction: column;
    gap: var(--space-6);
  }

  .controls {
    display: flex;
    flex-direction: column;
    gap: var(--space-3);
  }

  .toolbar {
    display: flex;
    flex-wrap: wrap;
    align-items: end;
    gap: var(--space-3) var(--space-4);
  }

  .search {
    display: flex;
    flex: 1 1 14rem;
    flex-direction: column;
    gap: var(--space-1);
  }

  .search label {
    font-weight: var(--font-weight-bold);
  }

  input[type='search'] {
    min-block-size: 2.75rem;
    font: inherit;
    color: var(--color-text);
    background: var(--color-surface-raised);
    border: 1px solid var(--color-border);
    border-radius: var(--radius-md);
    padding: var(--space-2) var(--space-3);
  }

  .filters {
    display: flex;
    flex-wrap: wrap;
    gap: var(--space-3) var(--space-4);
  }

  .filter {
    display: flex;
    flex: 0 1 12rem;
    flex-direction: column;
    gap: var(--space-1);
    min-inline-size: 9rem;
  }

  .filter label {
    font-size: var(--font-size-sm);
    color: var(--color-text-muted);
  }

  select {
    min-block-size: 2.75rem;
    font: inherit;
    color: var(--color-text);
    background: var(--color-surface-raised);
    border: 1px solid var(--color-border);
    border-radius: var(--radius-md);
    padding: var(--space-2) var(--space-3);
  }

  .toggle {
    display: inline-flex;
    align-items: center;
    gap: var(--space-2);
    min-block-size: 2.75rem;
  }

  .toggle input {
    inline-size: 1.25rem;
    block-size: 1.25rem;
  }

  .new {
    display: inline-flex;
    align-items: center;
    min-block-size: 2.75rem;
    padding: var(--space-2) var(--space-4);
    color: var(--color-primary-text);
    background: var(--color-primary);
    border-radius: var(--radius-md);
    font-weight: var(--font-weight-bold);
    text-decoration: none;
  }

  p {
    margin: 0;
  }

  .muted {
    color: var(--color-text-muted);
  }

  ul {
    display: flex;
    flex-direction: column;
    margin: 0;
    padding: 0;
    list-style: none;
    border: 1px solid var(--color-border);
    border-radius: var(--radius-md);
    background: var(--color-surface-raised);
  }

  li {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-2);
    padding: var(--space-3);
  }

  li + li {
    border-block-start: 1px solid var(--color-border);
  }

  .summary {
    display: flex;
    flex: 1 1 14rem;
    flex-wrap: wrap;
    align-items: baseline;
    gap: var(--space-1) var(--space-3);
  }

  .summary a {
    color: var(--color-primary);
    font-weight: var(--font-weight-bold);
    overflow-wrap: anywhere;
  }

  .badge {
    font-size: var(--font-size-sm);
    color: var(--color-text-muted);
    border: 1px solid var(--color-border);
    border-radius: var(--radius-full);
    padding: 0 var(--space-2);
  }

  .tag-chips {
    display: flex;
    flex-wrap: wrap;
    gap: var(--space-2);
  }

  .tag-chip {
    border-radius: var(--radius-full);
    padding-inline: var(--space-4);
    overflow-wrap: anywhere;
  }

  .tag-chip[aria-pressed='true'] {
    color: var(--color-primary-text);
    background: var(--color-primary);
    border-color: var(--color-primary);
    font-weight: var(--font-weight-bold);
  }

  .tags {
    display: inline-flex;
    flex-wrap: wrap;
    gap: var(--space-1);
  }

  .tag {
    font-size: var(--font-size-sm);
    color: var(--color-text-muted);
    background: var(--color-surface);
    border-radius: var(--radius-full);
    padding: 0 var(--space-2);
    overflow-wrap: anywhere;
  }

  .visually-hidden {
    position: absolute;
    inline-size: 1px;
    block-size: 1px;
    overflow: hidden;
    clip-path: inset(50%);
    white-space: nowrap;
  }

  button {
    font: inherit;
    cursor: pointer;
    min-block-size: 2.75rem;
    padding: var(--space-2) var(--space-3);
    color: var(--color-text);
    background: var(--color-surface);
    border: 1px solid var(--color-border);
    border-radius: var(--radius-md);
  }
</style>
