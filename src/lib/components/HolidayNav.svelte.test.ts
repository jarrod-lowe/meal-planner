import { render, screen, within } from '@testing-library/svelte';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { t } from '#lib/i18n/en.js';
import HolidayNav from './HolidayNav.svelte';
import { holidaySections } from './holiday-sections.js';

const holidayId = '0190a0b0-0000-7000-8000-000000000001';

const nav = () => screen.getByRole('navigation', { name: t('holiday.nav.label') });
const overviewLink = () => within(nav()).getByRole('link', { name: /^Overview/ });

describe('HolidayNav', () => {
  it('links Overview, Plan, Stock and People', () => {
    render(HolidayNav, { holidayId, current: 'overview' });

    const plan = within(nav()).getByRole('link', { name: t('holiday.nav.plan') });
    expect(plan.getAttribute('href')).toBe(`/holidays/${holidayId}/plan`);

    const overview = within(nav()).getByRole('link', { name: t('holiday.nav.overview') });
    const stock = within(nav()).getByRole('link', { name: t('holiday.nav.stock') });
    const people = within(nav()).getByRole('link', { name: t('holiday.nav.people') });
    expect(overview.getAttribute('href')).toBe(`/holidays/${holidayId}`);
    expect(stock.getAttribute('href')).toBe(`/holidays/${holidayId}/stock`);
    expect(stock.hasAttribute('aria-disabled')).toBe(false);
    expect(people.getAttribute('href')).toBe(`/holidays/${holidayId}/people`);
  });

  it('links Trips, enabled, between Plan and Stock', () => {
    render(HolidayNav, { holidayId, current: 'trips' });

    const trips = within(nav()).getByRole('link', { name: t('holiday.nav.trips') });
    expect(trips.getAttribute('href')).toBe(`/holidays/${holidayId}/trips`);
    expect(trips.hasAttribute('aria-disabled')).toBe(false);
    expect(trips.getAttribute('aria-current')).toBe('page');
    expect(
      within(nav())
        .getAllByRole('link')
        .map((link) => link.textContent?.trim())
    ).toEqual([
      t('holiday.nav.overview'),
      t('holiday.nav.plan'),
      t('holiday.nav.trips'),
      t('holiday.nav.stock'),
      t('holiday.nav.people')
    ]);
  });

  it('links every section, none disabled', () => {
    render(HolidayNav, { holidayId, current: 'overview' });

    const links = within(nav()).getAllByRole('link');
    expect(links).toHaveLength(holidaySections.length);
    for (const link of links) {
      expect(link.tagName).toBe('A');
      expect(link.getAttribute('href')).toMatch(/^\/holidays\//);
      expect(link.hasAttribute('aria-disabled')).toBe(false);
    }
  });

  it('marks the current section with aria-current', () => {
    render(HolidayNav, { holidayId, current: 'people' });

    const people = within(nav()).getByRole('link', { name: t('holiday.nav.people') });
    const overview = within(nav()).getByRole('link', { name: t('holiday.nav.overview') });
    expect(people.getAttribute('aria-current')).toBe('page');
    expect(overview.hasAttribute('aria-current')).toBe(false);
  });

  it('shows no alerts badge at 0', () => {
    const { container } = render(HolidayNav, { holidayId, current: 'plan', alerts: 0 });

    expect(overviewLink().textContent?.trim()).toBe(t('holiday.nav.overview'));
    expect(container.querySelector('.badge')).toBeNull();
  });

  it('badges Overview with the alert count, naming it for screen readers', () => {
    const { container } = render(HolidayNav, { holidayId, current: 'plan', alerts: 3 });

    const link = within(nav()).getByRole('link', { name: 'Overview, 3 alerts' });
    expect(link.getAttribute('href')).toBe(`/holidays/${holidayId}`);
    const badge = container.querySelector('.badge');
    expect(badge?.textContent?.trim()).toBe('3');
    expect(badge?.getAttribute('aria-hidden')).toBe('true');
  });

  it('says “1 alert” for one', () => {
    render(HolidayNav, { holidayId, current: 'overview', alerts: 1 });

    expect(within(nav()).getByRole('link', { name: 'Overview, 1 alert' })).toBeTruthy();
  });

  it('updates the badge when the count changes', async () => {
    const { rerender } = render(HolidayNav, { holidayId, current: 'overview', alerts: 2 });

    await rerender({ alerts: 0 });

    expect(within(nav()).getByRole('link', { name: t('holiday.nav.overview') })).toBeTruthy();
  });

  it('shows no refresh button without a handler', () => {
    render(HolidayNav, { holidayId, current: 'plan' });

    expect(within(nav()).queryByRole('button', { name: t('holiday.refresh') })).toBeNull();
  });

  it('refreshes from the sidebar’s button, showing a busy state', async () => {
    const onrefresh = vi.fn();
    const { rerender } = render(HolidayNav, {
      holidayId,
      current: 'plan',
      onrefresh,
      refreshing: false
    });

    await userEvent
      .setup()
      .click(within(nav()).getByRole('button', { name: t('holiday.refresh') }));
    expect(onrefresh).toHaveBeenCalledOnce();

    await rerender({ holidayId, current: 'plan', onrefresh, refreshing: true });
    const busy = within(nav()).getByRole('button', { name: t('holiday.refreshing') });
    expect(busy.getAttribute('aria-busy')).toBe('true');
  });
});
