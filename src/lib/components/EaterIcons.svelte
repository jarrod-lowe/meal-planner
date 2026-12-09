<!--
  @component
  Who's eating, as a row of `PersonIcon`s (PERSON_ICONS_MORE.md). With a `cap`
  (6 by default), up to that many eaters show as icons; past it, one fewer,
  then a "+N" `PersonIconOverflow` naming the rest. `cap={null}` shows them
  all. Each icon is named, with hidden commas between them so a link or
  heading holding the row reads "Ann, Bob". Renders nothing with no eaters.
  In the planner, the icons set and show its highlight (PERSON_ICON_HIGHLIGHT.md),
  and the "+N" is ringed when it hides the highlighted attendee.

  Given the mealtime's diet `notes` and its `recipeName` (DIET_NOTE_BADGES.md),
  each eater's icon gets their own notes, badged and named by them. Only when
  the row overflows, eaters with notes go first, doesn't suit before
  adaptable, keeping the given order otherwise, and the "+N" gets the notes of
  the eaters it still hides. A row that fits keeps the given order. Notes
  without a recipe name are ignored.
-->
<script lang="ts">
  import type { Schemas } from '#lib/api/client.js';
  import type { DietNote } from '#lib/model/diet.js';
  import type { Eater } from '#lib/model/eaters.js';
  import { iconNotesByAttendee, worstSuitability, type IconNote } from './diet-notes.js';
  import PersonIcon from './PersonIcon.svelte';
  import PersonIconOverflow from './PersonIconOverflow.svelte';

  let {
    eaters,
    cap = 6,
    notes = [],
    recipeName
  }: {
    eaters: readonly Eater[];
    cap?: number | null;
    /** The mealtime's diet notes (`dietNotes`), for its eaters' badges. */
    notes?: readonly DietNote<Pick<Schemas['Attendee'], 'id' | 'name'>>[];
    /** The mealtime's recipe name, for the notes' text. */
    recipeName?: string;
  } = $props();

  const NO_NOTES: readonly IconNote[] = [];

  /** Each eater's notes, by attendee ID. */
  const byAttendee = $derived(
    recipeName === undefined
      ? new Map<string, IconNote[]>()
      : iconNotesByAttendee(notes, recipeName)
  );
  const notesOf = (id: string): readonly IconNote[] => byAttendee.get(id) ?? NO_NOTES;

  /** Where an eater goes in an overflowing row: doesn't suit, adaptable, then the rest. */
  const RANK = { unsuitable: 0, adaptable: 1, none: 2 } as const;
  const rank = (eater: Eater) => RANK[worstSuitability(notesOf(eater.attendee.id)) ?? 'none'];

  /** How many icons show before the "+N", or null when they all fit. */
  const split = $derived(cap !== null && eaters.length > cap ? cap - 1 : null);
  /** The row's order: as given when it fits, eaters with notes first when it overflows. */
  const ordered = $derived(split === null ? eaters : eaters.toSorted((a, b) => rank(a) - rank(b)));
  const shown = $derived(split === null ? ordered : ordered.slice(0, split));
  const hidden = $derived(split === null ? [] : ordered.slice(split));
  const others = $derived(hidden.map(({ attendee }) => attendee));
  const othersNotes = $derived(hidden.flatMap(({ attendee }) => notesOf(attendee.id)));
</script>

<!--
  A plain row, not a list: inside a link a list would only add noise. The
  hidden commas go before each icon after the first, so the space after them
  sits inside the block, where Svelte keeps it.
-->
{#if eaters.length > 0}
  <span class="eaters">
    {#each shown as { attendee, index }, n (attendee.id)}
      {#if n > 0}<span class="visually-hidden">,</span>{/if}
      <PersonIcon {attendee} {index} notes={notesOf(attendee.id)} />
    {/each}
    {#if others.length > 0}
      <span class="visually-hidden">,</span>
      <PersonIconOverflow attendees={others} notes={othersNotes} />
    {/if}
  </span>
{/if}

<style>
  /* Wraps in a narrow space; the icons keep their size. */
  .eaters {
    display: flex;
    flex-wrap: wrap;
    gap: var(--space-1);
    margin-block: var(--space-1);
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
