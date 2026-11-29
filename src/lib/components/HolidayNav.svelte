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

  /** The sections built so far; the rest come with later phases. */
  const hrefs = $derived<Partial<Record<HolidaySection, string>>>({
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
      <li>
        {#if href}
          {@const name = label(section)}
          <!-- eslint-disable-next-line svelte/no-navigation-without-resolve -- resolved above -->
          <a {href} aria-current={section === current ? 'page' : undefined} aria-label={name}>
            {t(`holiday.nav.${section}`)}
            {#if name}
              <span class="badge" aria-hidden="true">{alerts}</span>
            {/if}
          </a>
        {:else}
          <!-- Not built yet: announced as a disabled link, and not focusable. -->
          <span role="link" aria-disabled="true" class="disabled">
            {t(`holiday.nav.${section}`)}
            <span class="visually-hidden">{t('holiday.nav.comingSoon')}</span>
          </span>
        {/if}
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
    grid-template-columns: repeat(5, 1fr);
    margin: 0;
    padding: 0;
    list-style: none;
  }

  /* Phones refresh from the frame's bar instead. */
  .refresh {
    display: none;
  }

  a,
  .disabled {
    display: flex;
    align-items: center;
    justify-content: center;
    min-block-size: 3rem;
    padding: var(--space-2) var(--space-1);
    font-size: var(--font-size-sm);
    text-align: center;
  }

  a {
    color: var(--color-text);
    text-decoration: none;
  }

  a:hover {
    text-decoration: underline;
  }

  a[aria-current='page'] {
    color: var(--color-primary);
    font-weight: var(--font-weight-bold);
    box-shadow: inset 0 var(--space-1) 0 var(--color-primary);
  }

  .disabled {
    color: var(--color-text-muted);
    cursor: not-allowed;
  }

  .badge {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    min-inline-size: 1.25rem;
    margin-inline-start: var(--space-1);
    padding: 0 var(--space-1);
    border-radius: var(--radius-full);
    background: var(--color-danger);
    color: var(--color-surface);
    font-size: var(--font-size-sm);
    font-weight: var(--font-weight-bold);
    line-height: 1.25rem;
  }

  .visually-hidden {
    position: absolute;
    inline-size: 1px;
    block-size: 1px;
    overflow: hidden;
    clip-path: inset(50%);
    white-space: nowrap;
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

    a,
    .disabled {
      justify-content: flex-start;
      padding: var(--space-2) var(--space-4);
      font-size: var(--font-size-base);
    }

    a[aria-current='page'] {
      box-shadow: inset var(--space-1) 0 0 var(--color-primary);
    }
  }
</style>
