<script lang="ts">
  import { onDestroy, tick, untrack } from 'svelte';
  import { v7 as uuidv7 } from 'uuid';
  import { resolve } from '$app/paths';
  import type { Schemas } from '#lib/api/client.js';
  import { plan, type LocalDateTime, type Shortfall } from '#lib/engine/index.js';
  import { formatDay } from '#lib/format/dates.js';
  import { formatQuantity } from '#lib/format/quantity.js';
  import { t } from '#lib/i18n/en.js';
  import { awayCooks, awayEaters, leaveOutAway } from '#lib/model/away.js';
  import { isLocalDate } from '#lib/model/dates.js';
  import { attendeeDietNotes } from '#lib/model/diet.js';
  import { servings as servingsOf } from '#lib/model/meals.js';
  import type { Mealtime } from '#lib/model/mealtimes.js';
  import { MEAL_SLOTS, SLOT_DEFAULT_TIMES, type MealSlot } from '#lib/model/slots.js';
  import {
    catalogue as appCatalogue,
    type CatalogueStore,
    type Recipe
  } from '#lib/stores/catalogue.svelte.js';
  import { holiday as appHoliday, type HolidayStore } from '#lib/stores/holiday.svelte.js';
  import { mealDraftKey, mealDrafts, type MealDrafts } from '#lib/stores/meal-drafts.js';
  import { now as appNow } from '#lib/stores/now.svelte.js';
  import { engineCatalogue, engineFacts } from '#lib/engine/inputs.js';
  import ConfirmDialog from './ConfirmDialog.svelte';
  import DietSymbols from './DietSymbols.svelte';
  import {
    afterSave,
    hasErrors,
    mealErrors,
    mealFields,
    severalDays,
    toSeveralDays,
    withRange,
    type MealDraft,
    type MealErrors
  } from './meal-draft.js';
  import { mealLabel, mealLabelOn } from '#lib/plan/meal-label.js';
  import { maxNameLength } from './names.js';
  import RecipePicker from './RecipePicker.svelte';
  import UnsavedGuard from './UnsavedGuard.svelte';
  import HelpYourselfIcon from './HelpYourselfIcon.svelte';
  import PersonIcon from './PersonIcon.svelte';
  import WhoIsEating from './WhoIsEating.svelte';
  import { iconNotesByAttendee, iconNotesLabel } from './diet-notes.js';

  type Meal = Schemas['Meal'];

  let {
    store = appHoliday,
    catalogue = appCatalogue,
    now = appNow,
    drafts = mealDrafts,
    mealId,
    date: queryDate = null,
    slot: querySlot = null,
    recipe: returnedRecipeId = null,
    oncreated,
    ondeleted,
    oncreaterecipe
  }: {
    store?: HolidayStore;
    catalogue?: CatalogueStore;
    now?: { readonly current: LocalDateTime | null };
    /** Unsaved drafts kept while the user makes a recipe for the meal. */
    drafts?: MealDrafts;
    /** The meal to edit, or `new`. The route remounts the editor when it changes. */
    mealId: string;
    /** A new meal's date and slot, from the query; ignored unless valid. */
    date?: string | null;
    slot?: string | null;
    /** A recipe just made for this meal, to use in place of the draft's. */
    recipe?: string | null;
    /** A new meal was saved under `id`. */
    oncreated?: (id: string) => void;
    /** The meal was deleted. */
    ondeleted?: () => void;
    /**
     * *Create new recipe* in the picker, with what was typed. The draft is kept
     * in `drafts` meanwhile. Without it, there's no such option.
     */
    oncreaterecipe?: (query: string) => void;
  } = $props();

  const uid = $props.id();
  // The editor is keyed by `mealId`, so these are fixed for its lifetime.
  // svelte-ignore state_referenced_locally
  const isNew = mealId === 'new';
  /** Where this editor's draft is kept while the user makes a recipe for it. */
  const draftKey = untrack(() =>
    mealDraftKey(store.facts?.holiday.id ?? '', mealId, queryDate, querySlot)
  );
  /** The draft left here on the way to making a recipe, if any. */
  const restored = untrack(() => drafts.take(draftKey));
  // svelte-ignore state_referenced_locally
  const id = restored?.id ?? (isNew ? uuidv7() : mealId);

  const facts = $derived(store.facts);
  const attendees = $derived(facts?.attendees ?? []);
  const everyone = () => attendees.map((attendee) => attendee.id);
  const existing = $derived(isNew ? undefined : facts?.meals.find((meal) => meal.id === id));
  const recipesById = $derived(new Map(catalogue.recipes.map((recipe) => [recipe.id, recipe])));
  /** The stored meal's label: its name, or its recipe or slot (PHASE_9). */
  const existingLabel = $derived(existing && mealLabel(existing, recipesById));
  /** The heading and title: a named meal's name, else the label with its slot and day or range. */
  const existingHeading = $derived(
    existing && (existing.name || mealLabelOn(existing, null, recipesById))
  );
  const ingredientsById = $derived(new Map(catalogue.ingredients.map((item) => [item.id, item])));

  function isSlot(value: string | null): value is MealSlot {
    return MEAL_SLOTS.some((slot) => slot === value);
  }

  const copy = (mealtime: Mealtime): Mealtime => ({
    ...mealtime,
    attendeeIds: [...mealtime.attendeeIds],
    cookIds: [...mealtime.cookIds]
  });

  /** The draft for a stored meal, in Several days when it has more than one mealtime, or for a new one. */
  function seed(meal: Meal | undefined): MealDraft {
    if (meal) {
      const kept = { name: meal.name, slot: meal.slot, recipeId: meal.recipeId, removedDays: [] };
      if (meal.mealtimes.length > 1) {
        return { ...kept, ...severalDays(meal.mealtimes, everyone(), uuidv7, attendees) };
      }
      const [first] = meal.mealtimes;
      const date = first?.at.slice(0, 10) ?? '';
      return {
        ...kept,
        several: false,
        date,
        to: date,
        time: first?.at.slice(11, 16) ?? '',
        mealtimes: [
          first
            ? copy(first)
            : { id: uuidv7(), at: '', attendeeIds: [], cookIds: [], helpYourself: false }
        ]
      };
    }
    const slot: MealSlot = isSlot(querySlot) ? querySlot : 'dinner';
    const date =
      queryDate !== null && isLocalDate(queryDate) ? queryDate : (facts?.holiday.startDate ?? '');
    const time = SLOT_DEFAULT_TIMES[slot];
    return {
      name: '',
      slot,
      recipeId: null,
      several: false,
      date,
      to: date,
      time,
      mealtimes: [
        {
          id: uuidv7(),
          at: `${date}T${time}`,
          attendeeIds: leaveOutAway(everyone(), attendees, date),
          cookIds: [],
          helpYourself: false
        }
      ],
      removedDays: []
    };
  }

  /** What a draft would save, for telling whether it has edits. */
  const fieldsOf = (from: MealDraft) => mealFields(from, attendees);
  const saveable = (from: MealDraft) => JSON.stringify(fieldsOf(from));

  /**
   * The working copy: the restored draft, or seeded from the stored meal (and
   * again on Load latest). A recipe just made for the meal replaces its own.
   */
  const start = untrack(() => restored?.draft ?? seed(existing));
  let draft = $state<MealDraft>(
    untrack(() => {
      const made = catalogue.recipes.find((candidate) => candidate.id === returnedRecipeId);
      return made ? { ...start, recipeId: made.id } : { ...start };
    })
  );
  /** The time follows the slot until the user edits it. */
  let timeEdited = $state(
    untrack(() => restored?.timeEdited ?? draft.time !== SLOT_DEFAULT_TIMES[draft.slot])
  );
  /**
   * The stored version the draft is based on, and what it saved as then. A
   * save sends it as the expected version, so it can't overwrite a change
   * that someone else made since.
   */
  let base = $state.raw(
    untrack(() => restored?.base ?? { version: existing?.version, fields: saveable(start) })
  );
  /** This editor's own saves in flight: they change the version too. */
  let ownWrites = $state(0);
  const busy = $derived(ownWrites > 0);

  const dirty = $derived(saveable(draft) !== base.fields);
  const changedElsewhere = $derived(
    existing !== undefined && ownWrites === 0 && existing.version !== base.version
  );
  /** What the save in flight sent: those edits are on their way, so leaving doesn't lose them. */
  let sending = $state<string | null>(null);
  /** Edits that leaving would lose: in a meal that's here, neither saved nor being saved. */
  const unsaved = $derived(
    (isNew || existing !== undefined) && dirty && saveable(draft) !== sending
  );

  let submitted = $state(false);
  let saving = $state(false);
  // A create that finishes after the user has left must not pull them back.
  let gone = false;
  onDestroy(() => (gone = true));
  /** Asks before leaving with unsaved changes; the editor's own ways out tell it not to. */
  let guard = $state<{ allowLeave(): void }>();
  let saved = $state(false);
  let confirmingDelete = $state(false);
  /** Going back to One day, which would remove the other days. */
  let confirmingOneDay = $state(false);
  let severalRadio = $state<HTMLInputElement>();
  /** Choosing a recipe in place of the one the meal has. */
  let changingRecipe = $state(false);
  let changeButton = $state<HTMLButtonElement>();
  let picker = $state<{ focus(): void }>();
  /** A new meal's fields while its first save is in flight: the editor remounts from its response. */
  const locked = $derived(isNew && saving);
  const errors = $derived<MealErrors>(submitted ? mealErrors(draft) : {});

  const fieldId = (name: string) => `${uid}-${name}`;

  function edited() {
    saved = false;
  }

  /** In Several days, one mealtime per day of the range, once it's valid. */
  function regenerate() {
    if (!draft.several) return;
    const next = withRange($state.snapshot(draft), everyone(), uuidv7, attendees);
    draft.mealtimes = next.mealtimes;
    draft.removedDays = next.removedDays;
  }

  function setSlot(slot: MealSlot) {
    edited();
    draft.slot = slot;
    if (!timeEdited) draft.time = SLOT_DEFAULT_TIMES[slot];
    regenerate();
  }

  function setDate(date: string) {
    edited();
    draft.date = date;
    regenerate();
  }

  function setTo(to: string) {
    edited();
    draft.to = to;
    regenerate();
  }

  function setName(name: string) {
    edited();
    draft.name = name;
  }

  function setTime(time: string) {
    edited();
    draft.time = time;
    timeEdited = true;
    regenerate();
  }

  /** One day keeps the first mealtime; Several days starts with it, to the same date. */
  function chooseDays(several: boolean, radio: HTMLInputElement) {
    if (several === draft.several) return;
    if (several) {
      edited();
      const next = toSeveralDays($state.snapshot(draft));
      draft.several = next.several;
      draft.to = next.to;
      draft.mealtimes = next.mealtimes;
      regenerate();
    } else if (draft.mealtimes.length > 1) {
      // Still Several days unless the confirm says otherwise.
      radio.checked = false;
      if (severalRadio) severalRadio.checked = true;
      confirmingOneDay = true;
    } else toOneDay();
  }

  function toOneDay() {
    edited();
    draft.several = false;
    draft.mealtimes = draft.mealtimes.slice(0, 1);
    draft.to = draft.date;
  }

  function setAttendee(attendeeId: string, eating: boolean) {
    const [first] = draft.mealtimes;
    if (!first) return;
    edited();
    const was = first.attendeeIds;
    first.attendeeIds = everyone().filter((attendee) =>
      attendee === attendeeId ? eating : was.includes(attendee)
    );
  }

  function setEveryone(all: boolean) {
    edited();
    for (const mealtime of draft.mealtimes) mealtime.attendeeIds = all ? everyone() : [];
  }

  /** One day's cooks (COOKS.md): only a label, so the eaters stay as they are. */
  function setCook(attendeeId: string, cooking: boolean) {
    const [first] = draft.mealtimes;
    if (!first) return;
    edited();
    const was = first.cookIds;
    first.cookIds = everyone().filter((attendee) =>
      attendee === attendeeId ? cooking : was.includes(attendee)
    );
  }

  /** One day's Help yourself, independent of its cooks. */
  function setHelpYourself(on: boolean) {
    const [first] = draft.mealtimes;
    if (!first) return;
    edited();
    first.helpYourself = on;
  }

  /** *No one* for cooks: clears every mealtime's cooks and Help yourself. */
  function clearCooks() {
    edited();
    for (const mealtime of draft.mealtimes) {
      mealtime.cookIds = [];
      mealtime.helpYourself = false;
    }
  }

  /**
   * Eaters and cooks who are away on their mealtime's day (DESIGN §7.4,
   * COOKS.md): derived from the draft, so ticking someone back in flags them,
   * and taking them off clears it. Per mealtime, the eaters' flags come
   * first, then the cooks'; only an eater's has Remove. Help yourself is no
   * one, so it's never flagged. One day's mealtime is at the draft's date.
   */
  const awayFlags = $derived(
    (draft.several ? draft.mealtimes : draft.mealtimes.slice(0, 1)).flatMap((mealtime) => {
      const at = draft.several ? mealtime.at : `${draft.date}T${draft.time}`;
      const day = formatDay(at.slice(0, 10));
      const flag = (cooking: boolean) => (attendee: (typeof attendees)[number]) => ({
        mealtimeId: mealtime.id,
        attendee,
        day,
        cooking
      });
      return [
        ...awayEaters({ at, attendeeIds: mealtime.attendeeIds }, attendees).map(flag(false)),
        ...awayCooks({ at, cookIds: mealtime.cookIds }, attendees).map(flag(true))
      ];
    })
  );
  let eatingGroup = $state<HTMLFieldSetElement>();

  /** Takes an away attendee off one mealtime, then focuses their checkbox for it. */
  async function takeOff(mealtimeId: string, attendeeId: string) {
    const mealtime = draft.mealtimes.find((candidate) => candidate.id === mealtimeId);
    if (!mealtime) return;
    edited();
    mealtime.attendeeIds = mealtime.attendeeIds.filter((id) => id !== attendeeId);
    await tick();
    const box = draft.several
      ? eatingGroup?.querySelector<HTMLInputElement>(`[data-cell="${mealtimeId} ${attendeeId}"]`)
      : document.getElementById(fieldId(`attendee-${attendeeId}`));
    box?.focus();
  }

  async function chooseRecipe(recipe: Recipe) {
    if (locked) return;
    edited();
    draft.recipeId = recipe.id;
    changingRecipe = false;
    await tick();
    changeButton?.focus();
  }

  async function changeRecipe() {
    changingRecipe = true;
    await tick();
    picker?.focus();
  }

  async function removeRecipe() {
    edited();
    draft.recipeId = null;
    changingRecipe = false;
    await tick();
    picker?.focus();
  }

  async function focusElement(elementId: string) {
    await tick();
    document.getElementById(elementId)?.focus();
  }

  async function save() {
    if (busy) return;
    submitted = true;
    saved = false;
    const found = mealErrors(draft);
    if (hasErrors(found)) {
      const first = (['name', 'date', 'to', 'time'] as const).find((name) => found[name]);
      return void focusElement(fieldId(first ?? 'name'));
    }
    saving = true;
    ownWrites++;
    try {
      const fields = fieldsOf(draft);
      const sent = JSON.stringify(fields);
      sending = sent;
      const result = await store.mutate({
        kind: 'meals',
        id,
        fields,
        expectedVersion: base.version,
        label: mealLabel(fields, recipesById)
      });
      if (result.outcome === 'saved') {
        draft.removedDays = afterSave(draft, fields).removedDays;
        base = { version: existing?.version, fields: sent };
        saved = true;
        drafts.clear(draftKey);
        if (isNew && !gone) {
          guard?.allowLeave();
          oncreated?.(id);
        }
      }
    } finally {
      ownWrites--;
      saving = false;
      sending = null;
    }
  }

  /** Reseeds the draft from the stored meal, dropping its edits. */
  function reseed() {
    draft = seed(existing);
    timeEdited = draft.time !== SLOT_DEFAULT_TIMES[draft.slot];
    base = { version: existing?.version, fields: saveable(draft) };
    changingRecipe = false;
    submitted = false;
    saved = false;
  }

  function loadLatest() {
    reseed();
    void focusElement(fieldId('name'));
  }

  // Someone else's change, with nothing here to lose: take it. An effect, not
  // a `$derived`, since the draft is a working copy the inputs bind to.
  $effect(() => {
    if (changedElsewhere && !dirty) untrack(reseed);
  });

  function askDelete() {
    if (!busy) confirmingDelete = true;
  }

  function remove() {
    // Optimistic: the meal leaves the plan at once, and a failure brings it back with a toast.
    void store.mutate({ kind: 'meals', id, remove: true, label: existingLabel });
    drafts.clear(draftKey);
    guard?.allowLeave();
    ondeleted?.();
  }

  /** Keeps the draft, as it is, for when the user comes back with a recipe. */
  function createRecipe(query: string) {
    // A save in flight would clear the stash when it lands, losing the newer edits.
    if (busy) return;
    drafts.put(draftKey, {
      id,
      draft: $state.snapshot(draft),
      timeEdited,
      base
    });
    guard?.allowLeave();
    oncreaterecipe?.(query);
  }

  const recipe = $derived(draft.recipeId === null ? undefined : recipesById.get(draft.recipeId));
  const firstMealtime = $derived(draft.mealtimes[0]);

  /**
   * Each attendee's diet notes for the draft's recipe (DESIGN §7.4), ticked
   * or not, by attendee ID: badges on their icons, and hidden text after
   * their names. Notes only, they never stop a save.
   */
  const notesByAttendee = $derived(
    iconNotesByAttendee(attendeeDietNotes(attendees, recipe), recipe?.name ?? '')
  );
  const servings = $derived(servingsOf(firstMealtime ?? { attendeeIds: [] }, attendees));

  /**
   * The engine's plan with the draft in place of the stored meal: its
   * consumption for the draft's mealtimes, and their shortfalls (past and
   * upcoming alike, as on the planner), so the preview follows unsaved edits.
   */
  const drafted = $derived.by(() => {
    if (!facts || !recipe) return undefined;
    const meal: Meal = {
      ...fieldsOf(draft),
      id,
      version: existing?.version ?? 0,
      updatedAt: '',
      updatedBy: ''
    };
    const others = facts.meals.filter((other) => other.id !== id);
    const result = plan(
      { ...engineFacts(facts), meals: [...others, meal] },
      engineCatalogue(catalogue),
      now.current ?? ''
    );
    return result;
  });
  const planned = $derived(
    drafted?.consumption ?? new Map<string, { ingredientId: string; quantity: number }[]>()
  );
  const lineKey = (mealtimeId: string, ingredientId: string) =>
    JSON.stringify([mealtimeId, ingredientId]);
  /** The draft's shortfalls, by mealtime and ingredient. */
  const shortfalls = $derived(
    new Map(
      (drafted?.shortfalls ?? [])
        .filter((shortfall) => shortfall.mealId === id)
        .map((shortfall) => [lineKey(shortfall.mealtimeId, shortfall.ingredientId), shortfall])
    )
  );
  const shortOf = (mealtimeId: string | undefined, ingredientId: string) =>
    shortfalls.get(lineKey(mealtimeId ?? '', ingredientId));
  const consumption = $derived(planned.get(firstMealtime?.id ?? '') ?? []);
  const stockHref = (ingredientId: string) =>
    resolve('/holidays/[holidayId]/stock/[ingredientId]', { holidayId, ingredientId });

  /** Several days' preview: a row per day, a column per ingredient, and the totals. */
  const series = $derived.by(() => {
    if (!draft.several || !recipe) return undefined;
    const days = draft.mealtimes.map((mealtime) => {
      const eating = servingsOf(mealtime, attendees);
      // The engine gives one line per ingredient.
      const lines = new Map(
        (planned.get(mealtime.id) ?? []).map((line) => [line.ingredientId, line.quantity])
      );
      return {
        id: mealtime.id,
        day: formatDay(mealtime.at.slice(0, 10)),
        servings: eating,
        factor: eating / recipe.servings,
        lines
      };
    });
    const ingredientIds = [...new Set(days.flatMap((day) => [...day.lines.keys()]))];
    const sum = (of: (day: (typeof days)[number]) => number) =>
      days.reduce((total, day) => total + of(day), 0);
    return {
      days,
      ingredientIds,
      servings: sum((day) => day.servings),
      totals: ingredientIds.map((ingredientId) => sum((day) => day.lines.get(ingredientId) ?? 0))
    };
  });

  const otherDays = $derived(draft.mealtimes.length - 1);
  const holidayId = $derived(facts?.holiday.id ?? '');

  /** The holiday-local date of now, so today's Cook link moves on at midnight. */
  const today = $derived(now.current?.slice(0, 10) ?? null);

  /**
   * The stored meal's mealtimes to cook: each with someone eating, when the
   * stored meal has a recipe. From the stored meal, not the draft, so an
   * unsaved edit neither adds nor hides a link to what isn't saved.
   */
  const cookable = $derived(
    existing && existing.recipeId !== null && recipesById.has(existing.recipeId)
      ? existing.mealtimes
          .filter((mealtime) => servingsOf(mealtime, attendees) > 0)
          .map((mealtime) => ({
            id: mealtime.id,
            day: formatDay(mealtime.at.slice(0, 10)),
            today: mealtime.at.slice(0, 10) === today,
            href: resolve('/holidays/[holidayId]/meals/[mealId]/cook/[mealtimeId]', {
              holidayId,
              mealId: existing.id,
              mealtimeId: mealtime.id
            })
          }))
      : []
  );
  /** A stored series links each day; a single mealtime, just "Cook". */
  const cookSeries = $derived((existing?.mealtimes.length ?? 0) > 1);
  /** When a series runs over today, its other days step back to secondary buttons. */
  const cookToday = $derived(cookable.some((mealtime) => mealtime.today));
  const holidayName = $derived(facts?.holiday.name ?? '');
</script>

<svelte:head>
  <title>
    {existing
      ? t('meal.title', { name: existingHeading ?? '', holiday: holidayName })
      : t('meal.newTitle', { holiday: holidayName })}
  </title>
</svelte:head>

<!-- A shortfall in the preview (DESIGN §7.4): how much is short, for screen readers, and the planner's "!" dot. -->
{#snippet shortText(shortfall: Shortfall | undefined, ingredientId: string)}
  {#if shortfall}<span class="visually-hidden">
      , {t('meal.preview.short', {
        missing: formatQuantity(shortfall.missing),
        unit: ingredientsById.get(ingredientId)?.unit ?? ''
      })}
    </span>{/if}
{/snippet}

{#snippet dot(shortfall: Shortfall | undefined)}
  {#if shortfall}<span class="dot" aria-hidden="true">!</span>{/if}
{/snippet}

<div class="editor">
  <a class="back" href={resolve('/holidays/[holidayId]/plan', { holidayId })}>{t('meal.back')}</a>

  {#if !isNew && !existing}
    <h1>{t('meal.notFound.heading')}</h1>
    <p role="alert" class="error">{t('meal.notFound.message')}</p>
  {:else}
    <div class="title">
      <h1>{existingHeading ?? t('meal.newHeading')}</h1>
      {#if existing}
        <div class="title-actions">
          {#if cookable.length > 0 && !cookSeries}
            <a class="button primary" href={cookable[0]?.href}>{t('meal.cook')}</a>
          {/if}
          <button type="button" class="danger" onclick={askDelete} aria-disabled={busy}>
            {t('meal.delete')}
          </button>
        </div>
      {/if}
      {#if cookable.length > 0 && cookSeries}
        <div class="cook">
          <span id={fieldId('cook')} class="cook-heading">{t('meal.cook')}</span>
          <ul aria-labelledby={fieldId('cook')}>
            {#each cookable as mealtime (mealtime.id)}
              <li>
                <a
                  class="button"
                  class:primary={mealtime.today || !cookToday}
                  href={mealtime.href}
                  aria-current={mealtime.today ? 'date' : undefined}
                  aria-label={t('meal.cookLabel', { day: mealtime.day })}
                >
                  {mealtime.day}
                </a>
              </li>
            {/each}
          </ul>
        </div>
      {/if}
    </div>
    <!-- Always present, so screen readers announce the notice when it appears. -->
    <div role="status">
      {#if changedElsewhere}
        <div class="changed">
          <p>{t('meal.changedElsewhere')}</p>
          <button type="button" onclick={loadLatest}>{t('meal.loadLatest')}</button>
        </div>
      {/if}
    </div>

    <!-- A new meal's first save remounts the editor from the response, so lock its fields meanwhile. -->
    <fieldset class="draft" role="presentation" disabled={locked}>
      <div class="fields">
        <div class="field grow">
          <label for={fieldId('name')}>{t('meal.name')}</label>
          <input
            id={fieldId('name')}
            type="text"
            autocomplete="off"
            maxlength={maxNameLength}
            bind:value={() => draft.name, setName}
            aria-invalid={errors.name ? true : undefined}
            aria-describedby={errors.name ? fieldId('name-error') : undefined}
          />
          {#if errors.name}
            <p id={fieldId('name-error')} class="error">{t(`meal.errors.${errors.name}`)}</p>
          {/if}
        </div>
        <div class="field">
          <label for={fieldId('slot')}>{t('meal.slot')}</label>
          <select id={fieldId('slot')} bind:value={() => draft.slot, setSlot}>
            {#each MEAL_SLOTS as slot (slot)}
              <option value={slot}>{t(`slots.${slot}`)}</option>
            {/each}
          </select>
        </div>
      </div>

      <fieldset class="when">
        <legend class="label">{t('meal.when')}</legend>
        <div class="choices">
          <label class="choice">
            <input
              type="radio"
              name={fieldId('days')}
              checked={!draft.several}
              onchange={(event) => chooseDays(false, event.currentTarget)}
            />
            {t('meal.oneDay')}
          </label>
          <label class="choice">
            <input
              bind:this={severalRadio}
              type="radio"
              name={fieldId('days')}
              checked={draft.several}
              onchange={(event) => chooseDays(true, event.currentTarget)}
            />
            {t('meal.severalDays')}
          </label>
        </div>
        <div class="fields">
          <div class="field">
            <label for={fieldId('date')}>{draft.several ? t('meal.from') : t('meal.date')}</label>
            <input
              id={fieldId('date')}
              type="date"
              bind:value={() => draft.date, setDate}
              aria-invalid={errors.date ? true : undefined}
              aria-describedby={errors.date ? fieldId('date-error') : undefined}
            />
            {#if errors.date}
              <p id={fieldId('date-error')} class="error">{t(`meal.errors.${errors.date}`)}</p>
            {/if}
          </div>
          {#if draft.several}
            <div class="field">
              <label for={fieldId('to')}>{t('meal.to')}</label>
              <input
                id={fieldId('to')}
                type="date"
                bind:value={() => draft.to, setTo}
                aria-invalid={errors.to ? true : undefined}
                aria-describedby={errors.to ? fieldId('to-error') : undefined}
              />
              {#if errors.to}
                <p id={fieldId('to-error')} class="error">{t(`meal.errors.${errors.to}`)}</p>
              {/if}
            </div>
          {/if}
          <div class="field">
            <label for={fieldId('time')}>{t('meal.time')}</label>
            <input
              id={fieldId('time')}
              type="time"
              bind:value={() => draft.time, setTime}
              aria-invalid={errors.time ? true : undefined}
              aria-describedby={errors.time ? fieldId('time-error') : undefined}
            />
            {#if errors.time}
              <p id={fieldId('time-error')} class="error">{t(`meal.errors.${errors.time}`)}</p>
            {/if}
          </div>
        </div>
      </fieldset>

      <section class="recipe" aria-labelledby={fieldId('recipe')}>
        <h2 id={fieldId('recipe')}>{t('meal.recipe')}</h2>
        {#if draft.recipeId !== null}
          <div class="chosen">
            <span class="chosen-name">
              {recipe ? recipe.name : t('meal.missingRecipe')}
              {#if recipe}
                <DietSymbols suitability={recipe.suitability} />
              {/if}
              {#if recipe?.deleted}
                <span class="badge">{t('meal.hiddenRecipe')}</span>
              {/if}
            </span>
            <button
              type="button"
              bind:this={changeButton}
              aria-label={t('meal.changeLabel')}
              aria-expanded={changingRecipe}
              onclick={changeRecipe}
            >
              {t('meal.change')}
            </button>
            <button type="button" aria-label={t('meal.removeLabel')} onclick={removeRecipe}>
              {t('meal.remove')}
            </button>
          </div>
        {:else}
          <p class="none">{t('meal.noRecipe')}</p>
        {/if}
        {#if draft.recipeId === null || changingRecipe}
          <RecipePicker
            bind:this={picker}
            store={catalogue}
            label={t('meal.findRecipe')}
            onselect={chooseRecipe}
            oncreate={oncreaterecipe && !busy ? createRecipe : undefined}
          />
        {/if}
      </section>

      <fieldset class="eating" bind:this={eatingGroup}>
        <legend>{t('meal.eating')}</legend>
        {#if attendees.length === 0}
          <p class="note">{t('meal.noAttendees')}</p>
        {:else}
          <div class="shortcuts">
            <button type="button" onclick={() => setEveryone(true)}>{t('meal.everyone')}</button>
            <button type="button" onclick={() => setEveryone(false)}>{t('meal.noOne')}</button>
          </div>
          {#if draft.several}
            <WhoIsEating
              {attendees}
              notes={notesByAttendee}
              bind:mealtimes={draft.mealtimes}
              onchange={edited}
            />
          {:else}
            <ul>
              {#each attendees as attendee, index (attendee.id)}
                {@const own = notesByAttendee.get(attendee.id) ?? []}
                <li>
                  <input
                    id={fieldId(`attendee-${attendee.id}`)}
                    type="checkbox"
                    checked={firstMealtime?.attendeeIds.includes(attendee.id)}
                    onchange={(event) => setAttendee(attendee.id, event.currentTarget.checked)}
                  />
                  <label for={fieldId(`attendee-${attendee.id}`)}>
                    <PersonIcon {attendee} {index} decorative notes={own} />
                    <span>
                      {attendee.name}{#if own.length > 0}<span class="visually-hidden">
                          {t('dietNotes.afterName', { notes: iconNotesLabel(own) })}
                        </span>{/if}
                    </span>
                  </label>
                </li>
              {/each}
            </ul>
          {/if}
        {/if}
      </fieldset>

      <!-- Only a label (COOKS.md): it never changes the eaters or the servings. -->
      <fieldset class="eating cooking">
        <legend>{t('meal.cooking')}</legend>
        <div class="shortcuts">
          <button type="button" aria-label={t('meal.noOneCooking')} onclick={clearCooks}>
            {t('meal.noOne')}
          </button>
        </div>
        {#if draft.several}
          <WhoIsEating
            {attendees}
            field="cookIds"
            bind:mealtimes={draft.mealtimes}
            onchange={edited}
          />
        {:else}
          <ul>
            <li>
              <input
                id={fieldId('help-yourself')}
                type="checkbox"
                checked={firstMealtime?.helpYourself ?? false}
                onchange={(event) => setHelpYourself(event.currentTarget.checked)}
              />
              <label for={fieldId('help-yourself')}>
                <HelpYourselfIcon />
                <span>{t('meal.helpYourself')}</span>
              </label>
            </li>
            {#each attendees as attendee, index (attendee.id)}
              <li>
                <input
                  id={fieldId(`cook-${attendee.id}`)}
                  type="checkbox"
                  checked={firstMealtime?.cookIds.includes(attendee.id)}
                  onchange={(event) => setCook(attendee.id, event.currentTarget.checked)}
                />
                <label for={fieldId(`cook-${attendee.id}`)}>
                  <PersonIcon {attendee} {index} decorative />
                  <span>{attendee.name}</span>
                </label>
              </li>
            {/each}
          </ul>
        {/if}
      </fieldset>

      <!-- Below both lists, so it covers eaters and cooks (COOKS.md). -->
      {#if awayFlags.length > 0}
        <ul class="away" aria-label={t('meal.away.label')}>
          {#each awayFlags as flag (`${flag.mealtimeId} ${flag.attendee.id} ${String(flag.cooking)}`)}
            <li>
              {#if flag.cooking}
                <span>{t('meal.away.cookFlag', { name: flag.attendee.name, day: flag.day })}</span>
              {:else}
                <span>{t('meal.away.flag', { name: flag.attendee.name, day: flag.day })}</span>
                <button
                  type="button"
                  aria-label={t('meal.away.takeOffLabel', {
                    name: flag.attendee.name,
                    day: flag.day
                  })}
                  onclick={() => takeOff(flag.mealtimeId, flag.attendee.id)}
                >
                  {t('meal.away.takeOff')}
                </button>
              {/if}
            </li>
          {/each}
        </ul>
      {/if}

      <section class="preview" aria-labelledby={fieldId('preview')}>
        <h2 id={fieldId('preview')}>{t('meal.preview.heading')}</h2>
        {#if !recipe}
          <p class="note">{t('meal.preview.noRecipe')}</p>
        {:else if series}
          {#if series.servings === 0}
            <p class="note">{t('meal.preview.noOne')}</p>
          {:else}
            {#if series.ingredientIds.length === 0}
              <p class="note">{t('meal.preview.empty')}</p>
            {/if}
            <div class="scroll">
              <table>
                <caption class="visually-hidden">{t('meal.preview.days')}</caption>
                <thead>
                  <tr>
                    <th scope="col">{t('meal.preview.day')}</th>
                    <th scope="col" class="number">{t('meal.preview.servings')}</th>
                    <th scope="col" class="number">{t('meal.preview.scale')}</th>
                    {#each series.ingredientIds as ingredientId (ingredientId)}
                      {@const item = ingredientsById.get(ingredientId)}
                      <th scope="col" class="number">
                        <a href={stockHref(ingredientId)}>{item?.name ?? ''}</a>
                        {t('meal.preview.columnUnit', { unit: item?.unit ?? '' })}
                      </th>
                    {/each}
                  </tr>
                </thead>
                <tbody>
                  {#each series.days as day (day.id)}
                    <tr>
                      <th scope="row">{day.day}</th>
                      <td class="number">{day.servings}</td>
                      <td class="number">
                        {t('meal.preview.factor', { factor: formatQuantity(day.factor) })}
                      </td>
                      {#each series.ingredientIds as ingredientId (ingredientId)}
                        {@const short = shortOf(day.id, ingredientId)}
                        <td class="number">
                          {formatQuantity(day.lines.get(ingredientId) ?? 0)}{@render shortText(
                            short,
                            ingredientId
                          )}{@render dot(short)}
                        </td>
                      {/each}
                    </tr>
                  {/each}
                </tbody>
                <tfoot>
                  <tr>
                    <th scope="row">{t('meal.preview.total')}</th>
                    <td class="number">{series.servings}</td>
                    <td></td>
                    {#each series.totals as total, column (series.ingredientIds[column])}
                      <td class="number">{formatQuantity(total)}</td>
                    {/each}
                  </tr>
                </tfoot>
              </table>
            </div>
          {/if}
        {:else if servings === 0}
          <p class="note">{t('meal.preview.noOne')}</p>
        {:else}
          <p>
            {t('meal.preview.serves', {
              servings,
              recipeServings: formatQuantity(recipe.servings),
              factor: formatQuantity(servings / recipe.servings)
            })}
          </p>
          {#if consumption.length === 0}
            <p class="note">{t('meal.preview.empty')}</p>
          {:else}
            <table>
              <thead>
                <tr>
                  <th scope="col">{t('meal.preview.ingredient')}</th>
                  <th scope="col" class="number">{t('meal.preview.quantity')}</th>
                  <th scope="col">{t('meal.preview.unit')}</th>
                </tr>
              </thead>
              <tbody>
                {#each consumption as line (line.ingredientId)}
                  {@const item = ingredientsById.get(line.ingredientId)}
                  {@const short = shortOf(firstMealtime?.id, line.ingredientId)}
                  <tr>
                    <td>
                      <a href={stockHref(line.ingredientId)}>
                        {item?.name ?? ''}{@render shortText(short, line.ingredientId)}
                      </a>{@render dot(short)}
                    </td>
                    <td class="number">{formatQuantity(line.quantity)}</td>
                    <td>{item?.unit}</td>
                  </tr>
                {/each}
              </tbody>
            </table>
          {/if}
        {/if}
      </section>
    </fieldset>

    <div class="actions">
      <button type="button" class="primary" onclick={save} aria-disabled={busy} aria-busy={saving}>
        {saving ? t('meal.saving') : t('meal.save')}
      </button>
      <p role="status" class="saved" class:unsaved>
        {unsaved ? t('unsaved.status') : saved ? t('meal.saved') : ''}
      </p>
    </div>

    <ConfirmDialog
      bind:open={confirmingOneDay}
      heading={t('meal.toOneDay.heading')}
      message={otherDays === 1
        ? t('meal.toOneDay.otherDay')
        : t('meal.toOneDay.otherDays', { count: otherDays })}
      confirmLabel={t('meal.toOneDay.confirm')}
      onconfirm={toOneDay}
    />

    {#if existing}
      <ConfirmDialog
        bind:open={confirmingDelete}
        heading={t('meal.deleteHeading', { name: existingLabel ?? '' })}
        message={t('meal.deleteMessage', { name: existingLabel ?? '' })}
        confirmLabel={t('meal.deleteConfirm')}
        onconfirm={remove}
      />
    {/if}
  {/if}

  <UnsavedGuard bind:this={guard} {unsaved} message={t('meal.leaveMessage')} />
</div>

<style>
  .editor {
    display: flex;
    flex-direction: column;
    gap: var(--space-6);
  }

  .back {
    color: var(--color-primary);
    align-self: start;
  }

  .title {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-3);
  }

  /* Cook, the primary action, first; Delete meal stays secondary. */
  .title-actions {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--space-3);
  }

  /* A series' cooking views: a labelled row of day links, under the heading. */
  .cook {
    flex: 1 0 100%;
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--space-2) var(--space-3);
  }

  .cook-heading {
    font-weight: var(--font-weight-bold);
  }

  .cook ul {
    display: flex;
    flex-wrap: wrap;
    gap: var(--space-2);
    margin: 0;
    padding: 0;
    list-style: none;
  }

  h1 {
    font-size: var(--font-size-2xl);
    line-height: var(--line-height-tight);
    margin: 0;
    overflow-wrap: anywhere;
  }

  h2,
  legend {
    font-size: var(--font-size-lg);
    font-weight: var(--font-weight-bold);
    line-height: var(--line-height-tight);
    margin: 0;
  }

  p {
    margin: 0;
  }

  .note,
  .none {
    color: var(--color-text-muted);
  }

  .none {
    font-style: italic;
  }

  .error {
    color: var(--color-danger);
    font-weight: var(--font-weight-bold);
  }

  .changed {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-2) var(--space-3);
    padding: var(--space-3);
    color: var(--color-warning);
    border: 1px solid var(--color-warning);
    border-radius: var(--radius-md);
  }

  .changed p {
    font-weight: var(--font-weight-bold);
  }

  .fields {
    display: flex;
    flex-wrap: wrap;
    gap: var(--space-4);
  }

  .field {
    display: flex;
    flex-direction: column;
    gap: var(--space-1);
  }

  .field.grow {
    flex: 1 1 16rem;
  }

  label {
    font-weight: var(--font-weight-bold);
  }

  section,
  fieldset {
    display: flex;
    flex-direction: column;
    gap: var(--space-3);
  }

  fieldset {
    /* Not its content's min-content width: wide grids scroll inside it. */
    min-inline-size: 0;
    margin: 0;
    padding: 0;
    border: 0;
  }

  .draft {
    gap: var(--space-6);
  }

  legend {
    padding: 0;
    margin-block-end: var(--space-3);
  }

  .chosen,
  .shortcuts {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--space-2);
  }

  .chosen-name {
    flex: 1 1 10rem;
    overflow-wrap: anywhere;
    --diet-icon-halo: var(--color-surface);
  }

  .badge {
    margin-inline-start: var(--space-2);
    font-size: var(--font-size-sm);
    color: var(--color-text-muted);
    border: 1px solid var(--color-border);
    border-radius: var(--radius-full);
    padding: 0 var(--space-2);
  }

  .when {
    gap: var(--space-2);
  }

  legend.label {
    font-size: var(--font-size-base);
    margin-block-end: var(--space-2);
  }

  .choices {
    display: flex;
    flex-wrap: wrap;
    gap: var(--space-1) var(--space-4);
  }

  .choice {
    display: flex;
    align-items: center;
    gap: var(--space-2);
    min-block-size: 2.75rem;
    font-weight: var(--font-weight-normal);
    cursor: pointer;
  }

  input[type='radio'] {
    inline-size: 1.25rem;
    block-size: 1.25rem;
    margin: 0;
    accent-color: var(--color-primary);
  }

  .scroll {
    /* Its cells' visually hidden text is absolute: contained here, it scrolls
       with the table instead of widening the page. */
    position: relative;
    max-inline-size: 100%;
    overflow-x: auto;
  }

  .scroll table {
    inline-size: auto;
    min-inline-size: min(100%, 32rem);
  }

  th[scope='row'] {
    white-space: nowrap;
  }

  tfoot th,
  tfoot td {
    font-weight: var(--font-weight-bold);
    border-block-end: 0;
  }

  .visually-hidden {
    position: absolute;
    inline-size: 1px;
    block-size: 1px;
    overflow: hidden;
    clip-path: inset(50%);
    white-space: nowrap;
  }

  /* As on the planner's chips (PlannerCell), inline after the line's name or quantity. */
  .dot {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    inline-size: 1.25rem;
    block-size: 1.25rem;
    margin-inline-start: var(--space-1);
    vertical-align: middle;
    font-size: var(--font-size-sm);
    font-weight: var(--font-weight-bold);
    line-height: 1;
    color: var(--color-surface-raised);
    background: var(--color-danger);
    border-radius: var(--radius-full);
  }

  .preview a {
    color: var(--color-primary);
  }

  .eating ul {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(10rem, 1fr));
    gap: var(--space-1) var(--space-4);
    margin: 0;
    padding: 0;
    list-style: none;
  }

  .eating li {
    display: flex;
    align-items: center;
    gap: var(--space-2);
    min-block-size: 2.75rem;
  }

  .eating li label {
    display: inline-flex;
    align-items: center;
    gap: var(--space-2);
    font-weight: var(--font-weight-normal);
  }

  /* Eaters and cooks away that day (DESIGN §7.4, COOKS.md): one line each,
     an eater's with Remove. Close under Who's cooking, not a section's gap away. */
  ul.away {
    display: flex;
    flex-direction: column;
    gap: var(--space-1);
    margin: calc(var(--space-2) - var(--space-6)) 0 0;
    padding: 0;
    list-style: none;
  }

  ul.away li {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--space-2);
    min-block-size: 2.75rem;
    color: var(--color-warning);
    font-weight: var(--font-weight-bold);
  }

  input[type='checkbox'] {
    inline-size: 1.25rem;
    block-size: 1.25rem;
    accent-color: var(--color-primary);
  }

  input:not([type='checkbox'], [type='radio']),
  select {
    min-block-size: 2.75rem;
    font: inherit;
    color: var(--color-text);
    background: var(--color-surface-raised);
    border: 1px solid var(--color-border);
    border-radius: var(--radius-md);
    padding: var(--space-2) var(--space-3);
  }

  [aria-invalid='true'] {
    border-color: var(--color-danger);
  }

  table {
    border-collapse: collapse;
    inline-size: min(100%, 32rem);
  }

  th,
  td {
    padding: var(--space-1) var(--space-2);
    text-align: start;
    border-block-end: 1px solid var(--color-border);
  }

  .number {
    text-align: end;
    font-variant-numeric: tabular-nums;
  }

  .actions {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--space-4);
  }

  .saved {
    color: var(--color-success);
    font-weight: var(--font-weight-bold);
  }

  .saved.unsaved {
    color: var(--color-text-muted);
  }

  button,
  .button {
    font: inherit;
    cursor: pointer;
    min-block-size: 2.75rem;
    padding: var(--space-2) var(--space-3);
    color: var(--color-text);
    background: var(--color-surface);
    border: 1px solid var(--color-border);
    border-radius: var(--radius-md);
  }

  /* A link that looks like a button: it navigates, so it stays an <a>. */
  .button {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    box-sizing: border-box;
    text-decoration: none;
  }

  .primary {
    color: var(--color-primary-text);
    background: var(--color-primary);
    border-color: var(--color-primary);
    font-weight: var(--font-weight-bold);
  }

  .danger {
    color: var(--color-danger);
    border-color: var(--color-danger);
  }

  button[aria-disabled='true'] {
    cursor: progress;
  }
</style>
