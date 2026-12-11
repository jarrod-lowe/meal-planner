<!--
  @component
  A mealtime's cooks and *Help yourself* (COOKS.md), in words: "Cooking: Ann,
  Bob", "Help yourself", or "Cooking: Ann, help yourself". Renders nothing
  with neither. Give the cooks in attendee order (`cooksOf`).

  With `icons`, a decorative row goes before the words: a `PersonIcon` per
  cook, in their person colour, then the *Help yourself* icon. The words say
  it all, so the icons are hidden from assistive technology. Without `icons`
  (the planner chip, which has no room) it's the words alone.
-->
<script lang="ts">
  import type { Schemas } from '#lib/api/client.js';
  import { t } from '#lib/i18n/en.js';
  import type { Eater } from '#lib/model/eaters.js';
  import HelpYourselfIcon from './HelpYourselfIcon.svelte';
  import PersonIcon from './PersonIcon.svelte';

  let {
    cooks,
    helpYourself,
    icons = false
  }: {
    cooks: readonly Eater<Pick<Schemas['Attendee'], 'id' | 'name' | 'initials'>>[];
    /** Whether the mealtime is marked *Help yourself*. */
    helpYourself: boolean;
    /** Show person icons and the *Help yourself* icon before the words. */
    icons?: boolean;
  } = $props();

  const names = new Intl.ListFormat('en-GB', { type: 'unit', style: 'short' });

  const text = $derived.by(() => {
    if (cooks.length === 0) return helpYourself ? t('cooks.helpYourself') : '';
    const list = names.format(cooks.map(({ attendee }) => attendee.name));
    return t(helpYourself ? 'cooks.withHelpYourself' : 'cooks.label', { names: list });
  });
</script>

{#if text}
  <span class="cooks">
    {#if icons}
      <span class="icons" aria-hidden="true">
        {#each cooks as { attendee, index } (attendee.id)}
          <PersonIcon {attendee} {index} decorative />
        {/each}
        {#if helpYourself}<HelpYourselfIcon />{/if}
      </span>
    {/if}
    <span class="text">{text}</span>
  </span>
{/if}

<style>
  .cooks {
    display: inline-flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--space-1) var(--space-2);
    color: var(--color-text);
  }

  .icons {
    display: inline-flex;
    flex-wrap: wrap;
    gap: var(--space-1);
  }
</style>
