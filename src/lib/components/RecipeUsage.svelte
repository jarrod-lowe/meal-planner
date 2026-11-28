<script lang="ts">
  import { resolve } from '$app/paths';
  import { recipeUsage } from '#lib/catalogue/usage.js';
  import { t } from '#lib/i18n/en.js';
  import { holiday as appHoliday, type HolidayStore } from '#lib/stores/holiday.svelte.js';

  let {
    holiday = appHoliday,
    recipeId
  }: {
    holiday?: HolidayStore;
    recipeId: string;
  } = $props();

  const uid = $props.id();
  const headingId = `${uid}-used-in`;

  /** Only the open holiday is checked (DESIGN §7.4): a convenience, not a guarantee. */
  const facts = $derived(holiday.facts);
  const meals = $derived(facts ? recipeUsage(facts.meals, recipeId) : []);
</script>

{#if facts}
  {@const holidayName = facts.holiday.name}
  <section aria-labelledby={headingId}>
    <h2 id={headingId}>{t('recipe.usedIn')}</h2>
    {#if meals.length > 0}
      <ul aria-labelledby={headingId}>
        {#each meals as meal (meal.id)}
          <li>
            <a
              href={resolve('/holidays/[holidayId]/meals/[mealId]', {
                holidayId: facts.holiday.id,
                mealId: meal.id
              })}
            >
              {meal.name}
            </a>
            <span class="context">{t('recipe.usedInHoliday', { holiday: holidayName })}</span>
          </li>
        {/each}
      </ul>
    {:else}
      <p class="note">{t('recipe.notUsed', { holiday: holidayName })}</p>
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

  p {
    margin: 0;
  }

  ul {
    display: flex;
    flex-direction: column;
    gap: var(--space-2);
    margin: 0;
    padding-inline-start: var(--space-6);
  }

  li {
    overflow-wrap: anywhere;
  }

  a {
    color: var(--color-primary);
  }

  .note,
  .context {
    color: var(--color-text-muted);
  }
</style>
