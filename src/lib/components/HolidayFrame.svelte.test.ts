import { render, screen, within } from '@testing-library/svelte';
import userEvent from '@testing-library/user-event';
import { createRawSnippet } from 'svelte';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createApiClient, type Schemas } from '#lib/api/client.js';
import { t } from '#lib/i18n/en.js';
import { CatalogueStore } from '#lib/stores/catalogue.svelte.js';
import { HolidayStore } from '#lib/stores/holiday.svelte.js';
import { NowStore } from '#lib/stores/now.svelte.js';
import { PlanStore } from '#lib/stores/plan.svelte.js';
import { Toasts } from '#lib/stores/toast.svelte.js';
import HolidayFrame from './HolidayFrame.svelte';

const holidayId = '0190a0b0-0000-7000-8000-000000000001';
const otherId = '0190a0b0-0000-7000-8000-000000000002';
const meta = { version: 1, updatedAt: '2026-11-28T00:00:00Z', updatedBy: 'sub-1' };

const facts = (id = holidayId, name = 'Summer'): Schemas['HolidayFacts'] => ({
  holiday: {
    id,
    name,
    timeZone: 'Pacific/Auckland',
    startDate: '2026-12-26',
    endDate: '2027-01-02',
    ...meta
  },
  attendees: [],
  meals: [],
  trips: [],
  stockChanges: [],
  members: []
});

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
const error = (status: number, code: string) => json(status, { error: { code, message: code } });

type Reply = Response | Promise<Response>;

/** What the catalogue fetch answers; a test may set it before `setup()`. */
let catalogueBody: { recipes: Schemas['Recipe'][]; ingredients: Schemas['Ingredient'][] } = {
  recipes: [],
  ingredients: []
};
beforeEach(() => {
  catalogueBody = { recipes: [], ingredients: [] };
});

function setup(...replies: Reply[]) {
  const catalogueFetch = vi.fn<(url: string, init: RequestInit) => Promise<Response>>(() =>
    Promise.resolve(json(200, catalogueBody))
  );
  const catalogue = new CatalogueStore({
    api: createApiClient({ fetch: catalogueFetch, token: () => Promise.resolve('token') }),
    toasts: new Toasts()
  });
  const starts = { running: 0 };
  const now = new NowStore({ timeZone: () => 'UTC' });
  vi.spyOn(now, 'start').mockImplementation(() => {
    starts.running++;
    return () => starts.running--;
  });
  const queue = [...replies];
  const fetch = vi.fn<(url: string, init: RequestInit) => Promise<Response>>(() => {
    const reply = queue.shift();
    return reply ? Promise.resolve(reply) : Promise.reject(new Error('no reply'));
  });
  let clock = 1_000_000;
  const store = new HolidayStore({
    api: createApiClient({ fetch, token: () => Promise.resolve('token') }),
    toasts: new Toasts(),
    now: () => clock,
    sleep: () => Promise.resolve()
  });
  // Before the holiday's first day, so every mealtime is upcoming.
  const plan = new PlanStore({ holiday: store, catalogue, now: { current: '2026-12-25T08:00' } });
  const children = createRawSnippet(() => ({ render: () => '<p>Page content</p>' }));
  const result = render(HolidayFrame, {
    store,
    catalogue,
    now,
    plan,
    holidayId,
    current: 'overview',
    children
  });
  return {
    store,
    fetch,
    reply: (r: Reply) => queue.push(r),
    tick: (ms: number) => (clock += ms),
    rerender: result.rerender,
    unmount: result.unmount,
    children,
    catalogueFetch,
    starts
  };
}

const backLink = () => screen.getByRole('link', { name: t('holiday.backHome') });

/** The sidebar's Refresh (desktop); the phone bar's is the same control. */
const refreshButton = (name: string) =>
  within(screen.getByRole('navigation', { name: t('holiday.nav.label') })).getByRole('button', {
    name
  });

describe('HolidayFrame', () => {
  it('shows a loading status, then the page with the navigation', async () => {
    let answer: (response: Response) => void = () => {};
    const { fetch } = setup(new Promise<Response>((resolve) => (answer = resolve)));

    expect(screen.getByRole('status').textContent).toContain(t('holiday.loading'));
    await vi.waitFor(() => expect(fetch.mock.calls[0]?.[0]).toBe(`/api/holidays/${holidayId}`));

    answer(json(200, facts()));
    expect(await screen.findByText('Page content')).toBeTruthy();
    expect(screen.getByRole('navigation', { name: t('holiday.nav.label') })).toBeTruthy();
    // Loading writes the store's state; that mustn't trigger another load.
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(fetch).toHaveBeenCalledOnce();
  });

  it('shows not-found with a link back to /', async () => {
    setup(error(404, 'not-found'));

    expect(await screen.findByText(t('holiday.errors.notFound'))).toBeTruthy();
    expect(backLink().getAttribute('href')).toBe('/');
    expect(screen.queryByText('Page content')).toBeNull();
    expect(screen.queryByRole('navigation', { name: t('holiday.nav.label') })).toBeNull();
  });

  it('shows not-a-member with a link back to /', async () => {
    setup(error(403, 'not-a-member'));

    expect(await screen.findByText(t('holiday.errors.notAMember'))).toBeTruthy();
    expect(backLink().getAttribute('href')).toBe('/');
  });

  it('offers a retry when the load fails for another reason', async () => {
    const { reply } = setup(error(500, 'internal'));

    expect(await screen.findByText(t('holiday.errors.failed'))).toBeTruthy();
    reply(json(200, facts()));
    await userEvent.setup().click(screen.getByRole('button', { name: t('holiday.retry') }));
    expect(await screen.findByText('Page content')).toBeTruthy();
  });

  it('refreshes from the refresh button, showing a busy state', async () => {
    const { fetch, reply } = setup(json(200, facts()));
    await screen.findByText('Page content');
    let answer: (response: Response) => void = () => {};
    reply(new Promise<Response>((resolve) => (answer = resolve)));

    await userEvent.setup().click(refreshButton(t('holiday.refresh')));

    const busy = refreshButton(t('holiday.refreshing'));
    expect(busy.getAttribute('aria-busy')).toBe('true');
    expect(fetch).toHaveBeenCalledTimes(2);
    answer(json(200, facts(holidayId, 'Summer (renamed)')));
    expect(
      await within(screen.getByRole('navigation', { name: t('holiday.nav.label') })).findByRole(
        'button',
        { name: t('holiday.refresh') }
      )
    ).toBeTruthy();
  });

  it('loads the new holiday when the id changes', async () => {
    const { fetch, reply, rerender } = setup(json(200, facts()));
    await screen.findByText('Page content');
    reply(json(200, facts(otherId, 'Easter')));

    await rerender({ holidayId: otherId });

    await vi.waitFor(() => expect(fetch).toHaveBeenCalledTimes(2));
    expect(fetch.mock.calls[1]?.[0]).toBe(`/api/holidays/${otherId}`);
  });

  it('refetches on window focus once the data is stale', async () => {
    const { fetch, reply, tick } = setup(json(200, facts()));
    await screen.findByText('Page content');
    reply(json(200, facts()));

    tick(31_000);
    window.dispatchEvent(new Event('focus'));

    await vi.waitFor(() => expect(fetch).toHaveBeenCalledTimes(2));
  });
});

describe('HolidayFrame and the catalogue', () => {
  it('loads the catalogue before showing the page', async () => {
    const { catalogueFetch } = setup(json(200, facts()));

    expect(await screen.findByText('Page content')).toBeTruthy();
    expect(catalogueFetch.mock.calls.map(([url]) => url)).toEqual(['/api/catalogue']);
  });

  it('refreshes the catalogue too from the refresh button', async () => {
    const { catalogueFetch, reply } = setup(json(200, facts()));
    await screen.findByText('Page content');
    reply(json(200, facts()));

    await userEvent.setup().click(refreshButton(t('holiday.refresh')));

    await vi.waitFor(() => expect(catalogueFetch).toHaveBeenCalledTimes(2));
  });

  it('keeps now ticking while it’s open', async () => {
    const { starts, unmount } = setup(json(200, facts()));
    await screen.findByText('Page content');

    expect(starts.running).toBe(1);
    unmount();
    expect(starts.running).toBe(0);
  });
});

describe('HolidayFrame’s alerts badge', () => {
  const beansId = '0190a0b0-0000-7000-8000-0000000000b1';
  const stewId = '0190a0b0-0000-7000-8000-0000000000b2';
  const annaId = '0190a0b0-0000-7000-8000-0000000000b3';

  /** One dinner for one, of a stew needing 3 cans of beans; `stocked` adds them first. */
  function stewFacts(
    stocked: number,
    dietaryNeeds: Schemas['DietaryNeed'][] = []
  ): Schemas['HolidayFacts'] {
    const base = facts();
    return {
      ...base,
      attendees: [{ id: annaId, name: 'Anna', awayDates: [], dietaryNeeds, note: '', ...meta }],
      meals: [
        {
          id: '0190a0b0-0000-7000-8000-0000000000b4',
          name: 'Stew',
          slot: 'dinner',
          recipeId: stewId,
          mealtimes: [
            {
              id: '0190a0b0-0000-7000-8000-0000000000b5',
              at: '2026-12-27T18:30',
              attendeeIds: [annaId],
              cookIds: [],
              helpYourself: false
            }
          ],
          ...meta
        }
      ],
      stockChanges:
        stocked > 0
          ? [
              {
                id: '0190a0b0-0000-7000-8000-0000000000b6',
                kind: 'add',
                ingredientId: beansId,
                quantity: stocked,
                at: '2026-12-26T09:00',
                ...meta
              }
            ]
          : []
    };
  }

  beforeEach(() => {
    catalogueBody = {
      ingredients: [
        {
          id: beansId,
          name: 'Beans',
          unit: 'can',
          shopSection: 'pantry',
          deleted: false,
          ...meta
        }
      ],
      recipes: [
        {
          id: stewId,
          name: 'Stew',
          servings: 1,
          lines: [{ ingredientId: beansId, quantity: 3 }],
          notes: '',
          suitability: {},
          tags: [],
          deleted: false,
          ...meta
        }
      ]
    };
  });

  const overview = (name: string) =>
    within(screen.getByRole('navigation', { name: t('holiday.nav.label') })).getByRole('link', {
      name
    });

  it('counts the plan’s upcoming shortfalls and warnings, and drops when stock covers them', async () => {
    const { reply } = setup(json(200, stewFacts(0)));
    await screen.findByText('Page content');

    await vi.waitFor(() => expect(overview('Overview, 1 alert')).toBeTruthy());

    reply(json(200, stewFacts(3)));
    await userEvent.setup().click(refreshButton(t('holiday.refresh')));

    await vi.waitFor(() => expect(overview(t('holiday.nav.overview'))).toBeTruthy());
  });

  it('doesn’t count diet notes', async () => {
    const stew = catalogueBody.recipes[0];
    if (stew) stew.suitability = { vegetarian: 'unsuitable' };
    // Anna is vegetarian and the stew doesn't suit: a note, but only the shortfall counts.
    setup(json(200, stewFacts(0, ['vegetarian'])));
    await screen.findByText('Page content');

    await vi.waitFor(() => expect(overview('Overview, 1 alert')).toBeTruthy());
  });
});

describe('HolidayFrame’s measure', () => {
  const frame = () => document.querySelector('.frame');

  it('is the normal measure by default', async () => {
    setup(json(200, facts()));
    await screen.findByText('Page content');

    expect(frame()?.classList.contains('roomy')).toBe(false);
    expect(frame()?.classList.contains('fit')).toBe(false);
  });

  it('is roomy for the plan, and fits its content in wide view', async () => {
    const { rerender } = setup(json(200, facts()));
    await screen.findByText('Page content');

    await rerender({ measure: 'roomy' });
    expect(frame()?.classList.contains('roomy')).toBe(true);
    expect(frame()?.classList.contains('fit')).toBe(false);

    await rerender({ measure: 'fit' });
    expect(frame()?.classList.contains('fit')).toBe(true);
    expect(frame()?.classList.contains('roomy')).toBe(false);

    await rerender({ measure: 'normal' });
    expect(frame()?.classList.contains('fit')).toBe(false);
  });
});
