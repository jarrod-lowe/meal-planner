<script lang="ts">
  import { resolve } from '$app/paths';
  import { t } from '#lib/i18n/en.js';
  import { holidaySections as sections, type HolidaySection } from './holiday-sections.js';

  let {
    holidayId,
    current,
    alerts = 0,
    onrefresh,
    refreshing = false
  }: {
    holidayId: string;
    current: HolidaySection;
    /** Overview's badge: its upcoming shortfall cards and warnings. */
    alerts?: number;
    /** Refreshes the holiday; the sidebar's button (desktop only). */
    onrefresh?: () => void;
    refreshing?: boolean;
  } = $props();

  /** Every section's link: one without a page fails the type check. */
  const hrefs = $derived<Record<HolidaySection, string>>({
    overview: resolve('/holidays/[holidayId]', { holidayId }),
    plan: resolve('/holidays/[holidayId]/plan', { holidayId }),
    trips: resolve('/holidays/[holidayId]/trips', { holidayId }),
    stock: resolve('/holidays/[holidayId]/stock', { holidayId }),
    people: resolve('/holidays/[holidayId]/people', { holidayId })
  });

  /** The link's name with its badge's count, which is otherwise only visual. */
  function label(section: HolidaySection): string | undefined {
    if (section !== 'overview' || alerts <= 0) return undefined;
    const name = t(`holiday.nav.${section}`);
    return alerts === 1
      ? t('holiday.nav.alert', { section: name })
      : t('holiday.nav.alerts', { section: name, count: alerts });
  }
</script>

<!-- One nav: a bottom tab bar on phones, a sidebar on wider screens. -->
<nav class="holiday-nav" aria-label={t('holiday.nav.label')}>
  <ul>
    {#each sections as section (section)}
      {@const href = hrefs[section]}
      {@const name = label(section)}
      <li>
        <!-- eslint-disable-next-line svelte/no-navigation-without-resolve -- resolved above -->
        <a {href} aria-current={section === current ? 'page' : undefined} aria-label={name}>
          {t(`holiday.nav.${section}`)}
          {#if name}
            <span class="badge" aria-hidden="true">{alerts}</span>
          {/if}
        </a>
      </li>
    {/each}
  </ul>
  {#if onrefresh}
    <!-- Desktop only (phones refresh from the frame's bar): the sidebar's foot. -->
    <button
      type="button"
      class="refresh"
      onclick={onrefresh}
      aria-disabled={refreshing}
      aria-busy={refreshing}
    >
      {refreshing ? t('holiday.refreshing') : t('holiday.refresh')}
    </button>
  {/if}
</nav>

<style>
  nav {
    position: fixed;
    inset-inline: 0;
    inset-block-end: 0;
    z-index: 5;
    background: var(--color-surface-raised);
    border-block-start: 1px solid var(--color-border);
  }

  ul {
    display: grid;
    /* Equal tabs: a name or the badge can't widen its column. */
    grid-template-columns: repeat(5, minmax(0, 1fr));
    margin: 0;
    padding: 0;
    list-style: none;
  }

  /* Phones refresh from the frame's bar instead. */
  .refresh {
    display: none;
  }

  a {
    /* The badge's corner. */
    position: relative;
    display: flex;
    align-items: center;
    justify-content: center;
    min-block-size: 3rem;
    /* No side padding: the name gets the tab's full width. */
    padding: var(--space-2) 0;
    font-size: var(--font-size-xs);
    text-align: center;
    color: var(--color-text);
    text-decoration: none;
  }

  a:hover {
    text-decoration: underline;
  }

  /* Colour and the top bar, not bold, so the name keeps its width. */
  a[aria-current='page'] {
    color: var(--color-primary);
    box-shadow: inset 0 var(--space-1) 0 var(--color-primary);
  }

  /* Pinned to the tab's top-right corner, half over its edge, as on phones. */
  .badge {
    position: absolute;
    inset-block-start: 0;
    inset-inline-end: var(--space-1);
    translate: 0 -50%;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    min-inline-size: 1.25rem;
    padding: 0 var(--space-1);
    border-radius: var(--radius-full);
    background: var(--color-danger);
    color: var(--color-surface);
    font-size: var(--font-size-sm);
    font-weight: var(--font-weight-bold);
    line-height: 1.25rem;
  }

  @media (min-width: 48rem) {
    nav {
      position: sticky;
      inset-block-start: var(--space-4);
      align-self: start;
      display: flex;
      flex-direction: column;
      border: 1px solid var(--color-border);
      border-radius: var(--radius-md);
    }

    ul {
      grid-template-columns: 1fr;
    }

    .refresh {
      display: flex;
      align-items: center;
      margin-block-start: auto;
      min-block-size: 2.75rem;
      padding: var(--space-2) var(--space-4);
      font: inherit;
      font-size: var(--font-size-base);
      text-align: start;
      color: var(--color-text);
      background: none;
      border: 0;
      border-block-start: 1px solid var(--color-border);
      border-radius: 0 0 var(--radius-md) var(--radius-md);
      cursor: pointer;
    }

    .refresh:hover {
      text-decoration: underline;
    }

    .refresh[aria-disabled='true'] {
      cursor: progress;
    }

    a {
      justify-content: flex-start;
      padding: var(--space-2) var(--space-4);
      font-size: var(--font-size-base);
    }

    a[aria-current='page'] {
      font-weight: var(--font-weight-bold);
      box-shadow: inset var(--space-1) 0 0 var(--color-primary);
    }

    /* Beside the name again in the sidebar. */
    .badge {
      position: static;
      translate: none;
      margin-inline-start: var(--space-1);
    }
  }
</style>
