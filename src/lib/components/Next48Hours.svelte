<script lang="ts">
  import { resolve } from '$app/paths';
  import type { Schemas } from '#lib/api/client.js';
  import type { LocalDateTime, ShoppingListLine, Shortfall } from '#lib/engine/index.js';
  import { formatDay } from '#lib/format/dates.js';
  import { t } from '#lib/i18n/en.js';
  import { next48Hours } from './next-48-hours.js';
  import { dietNoteText } from './diet-notes.js';
  import { listSizeText } from '#lib/plan/shopping-list.js';
  import EaterIcons from './EaterIcons.svelte';

  let {
    holidayId,
    meals,
    trips,
    attendees,
    recipes,
    shortfalls,
    shoppingLists,
    now
  }: {
    holidayId: string;
    meals: readonly Schemas['Meal'][];
    trips: readonly Schemas['ShoppingTrip'][];
    attendees: readonly Schemas['Attendee'][];
    recipes: readonly Schemas['Recipe'][];
    /** The plan's shortfalls. */
    shortfalls: readonly Shortfall[];
    /** The plan's lists, by trip ID. */
    shoppingLists: ReadonlyMap<string, readonly ShoppingListLine[]>;
    /** Holiday-local now; with none, nothing is upcoming. */
    now: LocalDateTime | null;
  } = $props();

  const recipesById = $derived(new Map(recipes.map((item) => [item.id, item])));
  const items = $derived(
    now === null
      ? []
      : next48Hours({ meals, trips, attendees, shortfalls, recipes: recipesById }, now)
  );

  const atText = (at: LocalDateTime) =>
    t('overview.next48.at', { day: formatDay(at.slice(0, 10)), time: at.slice(11, 16) });

  function recipeText(recipeId: string | null): string {
    if (recipeId === null) return t('overview.next48.noRecipe');
    return recipesById.get(recipeId)?.name ?? t('overview.next48.missingRecipe');
  }

  const shortText = (count: number) =>
    count === 1 ? t('overview.next48.shortOne') : t('overview.next48.short', { count });
</script>

{#if items.length === 0}
  <p class="none">{t('overview.next48.none')}</p>
{:else}
  <ul>
    {#each items as item (item.kind === 'trip' ? item.trip.id : item.mealtime.id)}
      <li>
        <span class="at">{atText(item.at)}</span>
        {#if item.kind === 'trip'}
          <a
            class="name"
            href={resolve('/holidays/[holidayId]/trips/[tripId]', {
              holidayId,
              tripId: item.trip.id
            })}
          >
            {item.trip.name}
          </a>
          <span class="detail">{listSizeText(shoppingLists.get(item.trip.id)?.length ?? 0)}</span>
        {:else}
          {@const nameless = !item.meal.name}
          <!-- A nameless meal's recipe text is its link, so it isn't repeated. -->
          <a
            class={['name', nameless && item.meal.recipeId === null && 'no-recipe']}
            href={resolve('/holidays/[holidayId]/meals/[mealId]', {
              holidayId,
              mealId: item.meal.id
            })}
          >
            {nameless ? recipeText(item.meal.recipeId) : item.meal.name}
          </a>
          <span class="detail">
            {#if !nameless}
              <span class={['recipe', item.meal.recipeId === null && 'empty']}>
                {recipeText(item.meal.recipeId)}
              </span>
            {/if}
            <EaterIcons eaters={item.eaters} />
            <span class="servings">{t('overview.next48.servings', { count: item.servings })}</span>
            {#if item.shortCount > 0}
              <span class="visually-hidden">{shortText(item.shortCount)}</span>
              <span class="mark" aria-hidden="true">{t('overview.next48.shortMark')}</span>
            {/if}
          </span>
          {#if item.diet.length > 0}
            <!-- Notes, not warnings (DESIGN §7.4): plain and muted. -->
            <ul class="diet" aria-label={t('dietNotes.label')}>
              {#each item.diet as note (`${note.attendee.id} ${note.need}`)}
                <li>{dietNoteText(note, recipeText(item.meal.recipeId))}</li>
              {/each}
            </ul>
          {/if}
        {/if}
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
    margin: 0;
    padding: 0;
    list-style: none;
    border-block-start: 1px solid var(--color-border);
  }

  li {
    display: flex;
    flex-direction: column;
    padding: var(--space-2) 0;
    border-block-end: 1px solid var(--color-border);
  }

  ul.diet {
    margin: 0;
    padding: 0;
    border: 0;
    font-size: var(--font-size-sm);
    color: var(--color-text-muted);
  }

  ul.diet li {
    padding: 0;
    border: 0;
    overflow-wrap: anywhere;
  }

  .at {
    font-size: var(--font-size-sm);
    color: var(--color-text-muted);
  }

  .name {
    align-self: flex-start;
    font-weight: var(--font-weight-bold);
    overflow-wrap: anywhere;
    color: var(--color-primary);
    min-block-size: 2.75rem;
    display: inline-flex;
    align-items: center;
  }

  .detail {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--space-1) var(--space-3);
    overflow-wrap: anywhere;
  }

  .no-recipe {
    font-style: italic;
  }

  .empty {
    color: var(--color-text-muted);
    font-style: italic;
  }

  .mark {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    inline-size: 1.25rem;
    block-size: 1.25rem;
    font-size: var(--font-size-sm);
    font-weight: var(--font-weight-bold);
    line-height: 1;
    color: var(--color-surface-raised);
    background: var(--color-danger);
    border-radius: var(--radius-full);
  }

  .visually-hidden {
    position: absolute;
    inline-size: 1px;
    block-size: 1px;
    overflow: hidden;
    clip-path: inset(50%);
    white-space: nowrap;
  }
</style>
