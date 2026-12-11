<script lang="ts">
  import { resolve } from '$app/paths';
  import type { Schemas } from '#lib/api/client.js';
  import type { Shortfall } from '#lib/engine/index.js';
  import { formatDate, formatDay } from '#lib/format/dates.js';
  import { t } from '#lib/i18n/en.js';
  import { MEAL_SLOTS } from '#lib/model/slots.js';
  import { mealLabel } from '#lib/plan/meal-label.js';
  import HighlightPicker from './HighlightPicker.svelte';
  import { matchesTarget, NO_COOK, provideHighlight } from './highlight.svelte.js';
  import PlannerCell from './PlannerCell.svelte';
  import { plannerGrid } from './planner-grid.js';

  let {
    holidayId,
    facts,
    recipes,
    shortfalls = [],
    wide = false
  }: {
    holidayId: string;
    facts: Schemas['HolidayFacts'];
    recipes: readonly Schemas['Recipe'][];
    /** The plan's shortfalls, for the chips' dots. */
    shortfalls?: readonly Shortfall[];
    /** Wide view (WIDER_PLAN.md): the table sizes its slot columns to their meals. */
    wide?: boolean;
  } = $props();

  const uid = $props.id();
  // The highlighted target's mealtimes stand out in both layouts: the one selected in
  // the highlight control, or the person whose icon the mouse is over
  // (PERSON_HIGHLIGHT_CONTROL.md, PERSON_ICON_HIGHLIGHT.md, COOK_HIGHLIGHT.md).
  const highlight = provideHighlight();

  const recipesById = $derived(new Map(recipes.map((recipe) => [recipe.id, recipe])));
  const grid = $derived(plannerGrid({ ...facts, shortfalls, recipes: recipesById }));

  // The "Highlight cook" control's buttons, from the chips (the mealtimes within the
  // holiday's dates), as those are what it fades: the attendees who cook one (the
  // picker lists them in holiday order), help yourself while one is, and no cook while
  // one has no cooks and isn't help yourself (UNASSIGNED_HIGHLIGHT.md).
  const chips = $derived(grid.days.flatMap((day) => MEAL_SLOTS.flatMap((slot) => day.cells[slot])));
  const cookIds = $derived(
    new Set(chips.flatMap((chip) => chip.cooks.map(({ attendee }) => attendee.id)))
  );
  const helpYourself = $derived(chips.some((chip) => chip.helpYourself));
  const noCook = $derived(chips.some((chip) => matchesTarget(NO_COOK, chip)));

  // The selection clears when its button goes away, and stays cleared if it comes
  // back: a person who has left the holiday, a cook who no longer cooks any
  // chip's mealtime, help yourself once no chip is, or no cook once every chip
  // has a cook or is help yourself.
  $effect(() => {
    const selected = highlight.selected;
    if (!selected) return;
    const gone =
      selected.kind === 'noCook'
        ? !noCook
        : selected.kind === 'helpYourself'
          ? !helpYourself
          : !facts.attendees.some((attendee) => attendee.id === selected.id) ||
            (selected.kind === 'cook' && !cookIds.has(selected.id));
    if (gone) highlight.clearSelection();
  });

  /** Row and column steps for each arrow key. */
  const moves: Readonly<Record<string, readonly [number, number]>> = {
    ArrowUp: [-1, 0],
    ArrowDown: [1, 0],
    ArrowLeft: [0, -1],
    ArrowRight: [0, 1]
  };

  /** Arrow keys move focus to the first link in the next cell over (the links stay in the tab order). */
  function arrowKeys(table: HTMLTableElement) {
    const onKeydown = (event: KeyboardEvent) => {
      const move = moves[event.key];
      if (!move || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
      if (!(event.target instanceof Element)) return;
      const cell = event.target.closest<HTMLElement>('td[data-row]');
      if (!cell) return;
      const row = Number(cell.dataset.row) + move[0];
      const col = Number(cell.dataset.col) + move[1];
      const next = table.querySelector<HTMLElement>(`td[data-row="${row}"][data-col="${col}"] a`);
      if (!next) return;
      event.preventDefault();
      next.focus();
    };
    table.addEventListener('keydown', onKeydown);
    return () => table.removeEventListener('keydown', onKeydown);
  }

  /**
   * Focus doesn't scroll a link that's already in the scrollport, even one
   * beneath the sticky day column, so this slides the grid until the link and
   * its focus ring clear the column. (A cell's "+" can be wider than the
   * scrollport, so `scrollIntoView` would leave it be.)
   */
  function revealFocus(wrap: HTMLElement) {
    const onFocusin = (event: FocusEvent) => {
      if (!(event.target instanceof HTMLElement)) return;
      const day = event.target.closest('tr')?.querySelector('th[scope="row"]');
      if (!day || !event.target.closest('td')) return;
      const style = getComputedStyle(event.target);
      const reach = (parseFloat(style.outlineOffset) || 0) + (parseFloat(style.outlineWidth) || 0);
      const hidden =
        day.getBoundingClientRect().right + reach - event.target.getBoundingClientRect().left;
      if (hidden > 0) wrap.scrollLeft -= hidden;
    };
    wrap.addEventListener('focusin', onFocusin);
    return () => wrap.removeEventListener('focusin', onFocusin);
  }

  const firstDate = (meal: Schemas['Meal']) => formatDate(meal.mealtimes[0]?.at.slice(0, 10) ?? '');

  const tripHref = (trip: Schemas['ShoppingTrip']) =>
    resolve('/holidays/[holidayId]/trips/[tripId]', { holidayId, tripId: trip.id });

  /** The trips list; a trip outside the dates opens its sheet there (`?edit=`), to move it. */
  const tripsHref = $derived(resolve('/holidays/[holidayId]/trips', { holidayId }));

  const time = (trip: Schemas['ShoppingTrip']) => trip.at.slice(11, 16);
</script>

{#snippet tripMarkers(trips: readonly Schemas['ShoppingTrip'][])}
  {#if trips.length > 0}
    <ul class="trips" aria-label={t('plan.trips')}>
      {#each trips as trip (trip.id)}
        <li>
          <a
            href={tripHref(trip)}
            aria-label={t('plan.tripLabel', { time: time(trip), name: trip.name })}
          >
            <span class="glyph" aria-hidden="true">{t('plan.tripGlyph')}</span>
            {t('plan.trip', { time: time(trip), name: trip.name })}
          </a>
        </li>
      {/each}
    </ul>
  {/if}
{/snippet}

<div class={['planner', { wide }]}>
  <!-- Above both layouts; its colours follow the holiday's attendee order, as the chips' do. -->
  <HighlightPicker attendees={facts.attendees} {cookIds} {helpYourself} {noCook} />

  <!-- Desktop: a table of days × meal slots (DESIGN §7.6). -->
  <div class="table-wrap" {@attach revealFocus}>
    <table class={{ wide }} {@attach arrowKeys}>
      <caption class="visually-hidden">{t('plan.caption')}</caption>
      <thead>
        <tr>
          <th scope="col"><span class="visually-hidden">{t('plan.day')}</span></th>
          {#each MEAL_SLOTS as slot (slot)}
            <th scope="col">{t(`slots.${slot}`)}</th>
          {/each}
        </tr>
      </thead>
      <tbody>
        {#each grid.days as day, row (day.date)}
          <tr>
            <th scope="row" aria-labelledby="{uid}-row-{day.date}">
              <span class="date" id="{uid}-row-{day.date}">{formatDay(day.date)}</span>
              {@render tripMarkers(day.trips)}
            </th>
            {#each MEAL_SLOTS as slot, col (slot)}
              <td data-row={row} data-col={col}>
                <PlannerCell
                  {holidayId}
                  date={day.date}
                  {slot}
                  chips={day.cells[slot]}
                  recipes={recipesById}
                  joined
                  {wide}
                />
              </td>
            {/each}
          </tr>
        {/each}
      </tbody>
    </table>
  </div>

  <!-- Phones: a list of days, each with its slots, using the same cells. -->
  <ol class="days" data-testid="planner-days">
    {#each grid.days as day (day.date)}
      <li aria-labelledby="{uid}-day-{day.date}">
        <h2 id="{uid}-day-{day.date}">{formatDay(day.date)}</h2>
        {@render tripMarkers(day.trips)}
        <div class="slots">
          {#each MEAL_SLOTS as slot (slot)}
            <div class="slot">
              <h3>{t(`slots.${slot}`)}</h3>
              <PlannerCell
                {holidayId}
                date={day.date}
                {slot}
                chips={day.cells[slot]}
                recipes={recipesById}
              />
            </div>
          {/each}
        </div>
      </li>
    {/each}
  </ol>

  {#if grid.outside.length > 0}
    <section class="outside" aria-labelledby="{uid}-outside">
      <h2 id="{uid}-outside">{t('plan.outside.heading')}</h2>
      <p>{t('plan.outside.intro')}</p>
      <ul>
        {#each grid.outside as item (item.id)}
          <li>
            {#if 'mealtimes' in item}
              <a
                href={resolve('/holidays/[holidayId]/meals/[mealId]', {
                  holidayId,
                  mealId: item.id
                })}
              >
                {t('plan.outside.meal', {
                  name: mealLabel(item, recipesById),
                  date: firstDate(item)
                })}
              </a>
            {:else}
              <a href="{tripsHref}?edit={encodeURIComponent(item.id)}">
                {t('plan.outside.trip', {
                  name: item.name,
                  date: formatDate(item.at.slice(0, 10)),
                  time: time(item)
                })}
              </a>
            {/if}
          </li>
        {/each}
      </ul>
    </section>
  {/if}
</div>

<style>
  .planner {
    display: flex;
    flex-direction: column;
    gap: var(--space-6);
  }

  /*
   * In wide view the holiday frame fits its content (HolidayFrame's `fit`), so
   * only the table may set the width: the picker and the "outside" section
   * wrap within it, rather than stretching the frame to their text's length.
   */
  @media (min-width: 48rem) {
    .planner.wide > :global(:not(.table-wrap)) {
      contain: inline-size;
    }
  }

  .table-wrap {
    overflow-x: auto;
  }

  /*
   * Separate borders, not collapsed: a collapsed border belongs to the table,
   * so it stays put while the sticky day column scrolls. Each cell draws its
   * own end and bottom lines, and the first row and column their top and
   * start, for the same 1px grid.
   */
  table {
    inline-size: 100%;
    border-collapse: separate;
    border-spacing: 0;
    table-layout: fixed;
  }

  /*
   * Wide view (WIDER_PLAN.md): each slot column takes its widest cell's width,
   * and the table its natural width, at least the wrap's. Past that, the wrap
   * scrolls sideways. The day column keeps its 6.5rem.
   */
  table.wide {
    inline-size: max-content;
    min-inline-size: 100%;
    table-layout: auto;
  }

  th,
  td {
    padding: var(--space-1);
    border-inline-end: 1px solid var(--color-border);
    border-block-end: 1px solid var(--color-border);
    vertical-align: top;
  }

  tr > :first-child {
    border-inline-start: 1px solid var(--color-border);
  }

  thead th {
    border-block-start: 1px solid var(--color-border);
  }

  /*
   * Lets a cell's contents fill its row, for joined bars, while rows still
   * grow to fit their tallest cell. The table's nominal height is a minimum;
   * the percentages give each row and cell a height for its contents' 100% to
   * resolve against. (A nominal height on the cells alone works in Chromium
   * and WebKit, but Firefox then holds every row to it, and chips overlap the
   * next day.)
   */
  table {
    block-size: 1px;
  }

  tr,
  td {
    block-size: 100%;
  }

  thead th {
    text-align: start;
  }

  thead th:first-child {
    inline-size: 6.5rem;
  }

  th[scope='row'] {
    text-align: start;
    white-space: nowrap;
  }

  /*
   * The day column (each row's day and the top-left cell) stays at the left of
   * `.table-wrap` as it scrolls sideways (STICKY_DAY_COLUMN.md), in the page's
   * colour so the meals slide beneath it unseen. Its z-index lifts it above
   * the chips, which are positioned for their dots and joined bars.
   */
  th[scope='row'],
  thead th:first-child {
    position: sticky;
    inset-inline-start: 0;
    z-index: 1;
    background: var(--color-surface);
  }

  /*
   * A chip's focus ring reaches past its cell's padding, which in the first
   * slot column is under the sticky day cell's border. Padding there as wide
   * as the ring's reach keeps it whole until the chip scrolls beneath.
   */
  td[data-col='0'] {
    padding-inline-start: max(
      var(--space-1),
      calc(var(--focus-ring-offset) + var(--focus-ring-width))
    );
  }

  .trips {
    display: flex;
    flex-direction: column;
    gap: var(--space-1);
    margin: 0;
    padding: 0;
    list-style: none;
    font-size: var(--font-size-sm);
    font-weight: normal;
  }

  th .trips {
    margin-block-start: var(--space-1);
    white-space: normal;
  }

  .trips a {
    display: inline-flex;
    gap: var(--space-1);
    align-items: baseline;
  }

  .date {
    display: block;
  }

  .days {
    display: none;
    margin: 0;
    padding: 0;
    list-style: none;
  }

  .days > li {
    display: flex;
    flex-direction: column;
    gap: var(--space-2);
    padding-block: var(--space-3);
    border-block-end: 1px solid var(--color-border);
  }

  .slots {
    display: flex;
    flex-direction: column;
    gap: var(--space-2);
  }

  .slot {
    display: grid;
    grid-template-columns: 6rem minmax(0, 1fr);
    align-items: start;
    gap: var(--space-2);
  }

  h2 {
    font-size: var(--font-size-lg);
    line-height: var(--line-height-tight);
    margin: 0;
  }

  h3 {
    font-size: var(--font-size-base);
    margin: 0;
    padding-block-start: var(--space-2);
  }

  @media (max-width: 47.99rem) {
    .table-wrap {
      display: none;
    }

    .days {
      display: block;
    }
  }

  .outside {
    display: flex;
    flex-direction: column;
    gap: var(--space-2);
  }

  .outside p {
    margin: 0;
    color: var(--color-text-muted);
  }

  .outside ul {
    margin: 0;
    padding-inline-start: var(--space-6);
  }

  a {
    color: var(--color-primary);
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
