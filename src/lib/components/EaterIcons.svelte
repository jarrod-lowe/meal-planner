<!--
  @component
  Who's eating, as a row of `PersonIcon`s (PERSON_ICONS_MORE.md). With a `cap`
  (6 by default), up to that many eaters show as icons; past it, one fewer,
  then a "+N" `PersonIconOverflow` naming the rest. `cap={null}` shows them
  all. Each icon is named, with hidden commas between them so a link or
  heading holding the row reads "Ann, Bob". Renders nothing with no eaters.
  In the planner, the icons set and show its highlight (PERSON_ICON_HIGHLIGHT.md),
  and the "+N" is ringed when it hides the highlighted attendee.
-->
<script lang="ts">
  import PersonIcon from './PersonIcon.svelte';
  import PersonIconOverflow from './PersonIconOverflow.svelte';
  import type { Eater } from '#lib/model/eaters.js';

  let { eaters, cap = 6 }: { eaters: readonly Eater[]; cap?: number | null } = $props();

  /** How many icons show before the "+N", or null when they all fit. */
  const split = $derived(cap !== null && eaters.length > cap ? cap - 1 : null);
  const shown = $derived(split === null ? eaters : eaters.slice(0, split));
  const others = $derived(
    split === null ? [] : eaters.slice(split).map(({ attendee }) => attendee)
  );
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
      <PersonIcon {attendee} {index} />
    {/each}
    {#if others.length > 0}
      <span class="visually-hidden">,</span>
      <PersonIconOverflow attendees={others} />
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
