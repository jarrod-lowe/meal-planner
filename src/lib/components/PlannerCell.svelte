<script lang="ts">
  import { resolve } from '$app/paths';
  import type { Schemas } from '#lib/api/client.js';
  import { formatDay } from '#lib/format/dates.js';
  import { t } from '#lib/i18n/en.js';
  import type { MealSlot } from '#lib/model/slots.js';
  import CookList from './CookList.svelte';
  import EaterIcons from './EaterIcons.svelte';
  import { readHighlight } from './highlight.svelte.js';
  import type { Chip } from './planner-grid.js';

  let {
    holidayId,
    date,
    slot,
    chips,
    recipes,
    joined = false,
    wide = false
  }: {
    holidayId: string;
    date: string;
    slot: MealSlot;
    chips: readonly Chip[];
    recipes: ReadonlyMap<string, Schemas['Recipe']>;
    /** Draw runs as joined bars across rows (the desktop table). */
    joined?: boolean;
    /** Wide view (WIDER_PLAN.md): each chip line stays on one line, and chips fill the cell, never narrower than their natural width. */
    wide?: boolean;
  } = $props();

  const editor = (mealId: string) =>
    resolve('/holidays/[holidayId]/meals/[mealId]', { holidayId, mealId });
  const addHref = $derived(`${editor('new')}?${new URLSearchParams({ date, slot }).toString()}`);
  const where = $derived({ slot: t(`slots.${slot}`), date: formatDay(date) });
  /** In the table, a cell in a joined bar puts "+" beside its chip, so the bar can reach the next row. */
  const hasRun = $derived(joined && chips.some((chip) => chip.join !== 'none'));

  const names = new Intl.ListFormat('en-GB', { type: 'conjunction' });
  /** "Bob away", "Bob and Cat away": the chip's eaters who are away that day. */
  const awayText = (away: readonly { readonly name: string }[]) =>
    t('plan.away', { names: names.format(away.map((attendee) => attendee.name)) });

  /** The planner's highlight, if any (PERSON_ICON_HIGHLIGHT.md, COOK_HIGHLIGHT.md). */
  const highlight = readHighlight();
  /**
   * A chip fades while something is highlighted that it isn't: a person not
   * among its eaters (those in its "+N" count), a cook not among its cooks
   * (even if they eat at it), or help yourself when it isn't help yourself.
   */
  const fades = (chip: Chip) => highlight?.fades(chip) ?? false;

  const shortText = (count: number) =>
    count === 1 ? t('plan.shortOne') : t('plan.short', { count });

  function recipeText(recipeId: string | null): string {
    if (recipeId === null) return t('plan.noRecipe');
    return recipes.get(recipeId)?.name ?? t('plan.missingRecipe');
  }
</script>

{#snippet recipeLine(recipeId: string | null, lead: boolean, hidden: boolean)}
  <span
    class={['recipe', recipeId === null && 'none', lead && 'lead', hidden && 'visually-hidden']}
  >
    {recipeText(recipeId)}
  </span><span class="visually-hidden">, </span>
{/snippet}

<div class={['cell', hasRun && 'run', wide && 'wide']}>
  {#if chips.length > 0}
    <ul class="chips">
      {#each chips as chip (chip.mealtime.id)}
        {@const { meal, servings, run, shortCount, away, diet, eaters, cooks, helpYourself } = chip}
        <!-- Only the table draws bars; the phone list's cards each stand alone. -->
        {@const join = joined ? chip.join : 'none'}
        {@const continued = join === 'middle' || join === 'end'}
        <!-- Named or not, continued or not, its notes need the recipe name. -->
        {@const recipeName = recipeText(meal.recipeId)}
        <li>
          <!--
            A bar's chips after its first continue it, and don't repeat the name
            or recipe. A run's chip on a day it shares its cell stands alone, named.
            A nameless meal has no name line: its recipe leads, and a continued
            chip keeps it for screen readers, so the link still says what it is.
          -->
          <a
            class={[
              'chip',
              (join === 'start' || join === 'middle') && 'continues',
              shortCount > 0 && 'short',
              fades(chip) && 'faded'
            ]}
            href={editor(meal.id)}
            data-run={join === 'none' ? undefined : continued ? 'continued' : 'start'}
          >
            {#if meal.name}
              <span class={['name', 'lead', continued && 'visually-hidden']}>
                {meal.name}
              </span><span class="visually-hidden">, </span>
            {:else}
              {@render recipeLine(meal.recipeId, true, continued)}
            {/if}
            {#if run.length > 1}
              <span class="day">
                {t('plan.runDay', { index: run.index, length: run.length })}
              </span><span class="visually-hidden">, </span>
            {/if}
            {#if meal.name && !continued}
              {@render recipeLine(meal.recipeId, false, false)}
            {/if}
            <!--
              Who's eating: each icon is named, so the link says who, then how
              many. EaterIcons puts the hidden commas between the icons. An eater
              with diet notes is badged and named by them (DIET_NOTE_BADGES.md).
            -->
            {#if eaters.length > 0}
              <EaterIcons {eaters} notes={diet} {recipeName} /><span class="visually-hidden">
                ,
              </span>
            {/if}
            <span class="servings">
              {t('plan.servings', { count: servings })}
            </span>{#if cooks.length > 0 || helpYourself}<span class="visually-hidden">, </span>
              <!-- Who's cooking (COOKS.md): words only, as the chip has no room for icons. -->
              <span class="cook-line">
                <CookList {cooks} {helpYourself} />
              </span>{/if}{#if away.length > 0}<span class="visually-hidden">, </span>
              <span class="away">{awayText(away)}</span>{/if}{#if shortCount > 0}<span
                class="visually-hidden"
              >
                , {shortText(shortCount)}
              </span><span class="dot" aria-hidden="true">!</span>{/if}
          </a>
        </li>
      {/each}
    </ul>
    <!-- eslint-disable-next-line svelte/no-navigation-without-resolve -- resolved, plus a query -->
    <a class="another" href={addHref} aria-label={t('plan.addAnotherLabel', where)}>
      {hasRun ? t('plan.add') : t('plan.addAnother')}
    </a>
  {:else}
    <!-- eslint-disable-next-line svelte/no-navigation-without-resolve -- resolved, plus a query -->
    <a class="add" href={addHref} aria-label={t('plan.addLabel', where)}>{t('plan.add')}</a>
  {/if}
</div>

<style>
  .cell {
    display: flex;
    flex-direction: column;
    align-items: stretch;
    gap: var(--space-1);
  }

  .chips {
    display: flex;
    flex-wrap: nowrap;
    gap: var(--space-1);
    margin: 0;
    padding: 0;
    list-style: none;
  }

  .chips > li {
    flex: 1 1 0;
    min-inline-size: 0;
  }

  .chip {
    position: relative;
    display: flex;
    flex-direction: column;
    block-size: 100%;
    box-sizing: border-box;
    padding: var(--space-1) var(--space-2);
    color: var(--color-text);
    text-decoration: none;
    background: var(--color-surface-raised);
    border: 1px solid var(--color-border);
    border-inline-start: var(--space-1) solid var(--color-primary);
    border-radius: var(--radius-md);
    overflow-wrap: anywhere;
    transition: opacity 120ms;
  }

  /*
   * Wide view (WIDER_PLAN.md): each of a chip's lines stays on one line, still
   * stacked, with the eater icons in one row, and the table's column grows to
   * fit the widest cell. Chips grow to fill their cell but never shrink below
   * their natural width, so a run's days line up as one bar and parallel meals
   * share any spare width.
   */
  .wide .chips > li {
    flex: 1 0 auto;
  }

  .wide .chip {
    overflow-wrap: normal;
    white-space: nowrap;
  }

  .wide .chip :global(.eaters) {
    flex-wrap: nowrap;
  }

  /*
   * Not the highlighted person's, cook's or help yourself mealtime
   * (PERSON_ICON_HIGHLIGHT.md, COOK_HIGHLIGHT.md): opacity only, so nothing
   * moves. Still a link.
   */
  .chip.faded {
    opacity: 0.4;
  }

  @media (prefers-reduced-motion: reduce) {
    .chip {
      transition: none;
    }
  }

  .chip:hover .lead {
    text-decoration: underline;
  }

  /*
   * Joined bars (the desktop table): a cell holding a run fills its table cell
   * (PlannerGrid lets cells take their row's height, which still grows to fit
   * the tallest cell), with "+" beside the chips rather than below them. So a
   * chip stretches to its row's foot, and reaches through the table cell's
   * padding to meet the next row's chip, which reaches up to meet it.
   */
  .run {
    flex-direction: row;
    block-size: 100%;
  }

  .run .chips {
    flex: 1 1 auto;
    min-inline-size: 0;
  }

  .run .chips > li {
    display: flex;
    flex-direction: column;
  }

  .run .chip {
    position: relative;
    flex: 1 1 auto;
    block-size: auto;
  }

  .run .chip.continues {
    margin-block-end: calc(-1 * var(--space-1));
    border-block-end: 0;
    border-end-start-radius: 0;
    border-end-end-radius: 0;
  }

  /* Carries the bar's edge over the table's 1px line between the rows. */
  .run .chip.continues::after {
    position: absolute;
    inset-block-start: 100%;
    inset-inline-start: calc(-1 * var(--space-1));
    inline-size: var(--space-1);
    block-size: 1px;
    background: var(--color-primary);
    content: '';
  }

  .run .chip[data-run='continued'] {
    margin-block-start: calc(-1 * var(--space-1));
    border-block-start: 0;
    border-start-start-radius: 0;
    border-start-end-radius: 0;
  }

  .run .another {
    flex: 0 0 auto;
    min-inline-size: 1.75rem;
    font-size: var(--font-size-lg);
    text-decoration: none;
  }

  /* A shortfall (DESIGN §7.4): a "!" dot in the chip's top corner, clear of its text. */
  .chip.short {
    padding-inline-end: calc(var(--space-2) + 1.25rem);
  }

  .dot {
    position: absolute;
    inset-block-start: var(--space-1);
    inset-inline-end: var(--space-1);
    display: flex;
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

  .name {
    font-weight: var(--font-weight-bold);
  }

  .day,
  .recipe,
  .servings,
  .cook-line {
    font-size: var(--font-size-sm);
  }

  .recipe.none {
    font-style: italic;
    color: var(--color-text-muted);
  }

  .day,
  .servings {
    color: var(--color-text-muted);
  }

  /* Eaters away that day (DESIGN §7.4): said in words, not colour alone. */
  .away {
    font-size: var(--font-size-sm);
    font-weight: var(--font-weight-bold);
    color: var(--color-warning);
  }

  .add,
  .another {
    display: flex;
    align-items: center;
    justify-content: center;
    min-block-size: 2.75rem;
    color: var(--color-primary);
    border-radius: var(--radius-md);
  }

  .add {
    font-size: var(--font-size-lg);
    text-decoration: none;
    border: 1px dashed var(--color-border);
  }

  .another {
    min-block-size: 2rem;
    font-size: var(--font-size-sm);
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
