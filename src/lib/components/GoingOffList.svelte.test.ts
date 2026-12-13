import { render, screen, within } from '@testing-library/svelte';
import { describe, expect, it } from 'vitest';
import type { Schemas } from '#lib/api/client.js';
import type { Batch, GoesOff, StaleUse } from '#lib/engine/index.js';
import { t } from '#lib/i18n/en.js';
import { ingredient, recipe } from '#lib/test/catalogue.js';
import { holidayId, meta } from '#lib/test/holiday.js';
import GoingOffList from './GoingOffList.svelte';

const lettuce = ingredient('Lettuce', 'head', { shopSection: 'produce', keepsDays: 3 });
const milk = ingredient('Milk', 'l', { shopSection: 'dairy', keepsDays: 5 });
const cress = ingredient('Cress', 'punnet', { shopSection: 'produce', keepsDays: 0 });
const salad = recipe('Salad');

const mealtime = (id: string, at: string) => ({
  id,
  at,
  attendeeIds: [],
  cookIds: [],
  helpYourself: false
});
const lunches: Schemas['Meal'] = {
  id: '0190a0b0-0000-7000-8000-0000000000c1',
  name: '',
  slot: 'lunch',
  recipeId: salad.id,
  mealtimes: [
    mealtime('0190a0b0-0000-7000-8000-0000000000d1', '2026-12-16T12:00'),
    mealtime('0190a0b0-0000-7000-8000-0000000000d2', '2026-12-17T12:00'),
    mealtime('0190a0b0-0000-7000-8000-0000000000d3', '2026-12-18T12:00')
  ],
  version: 1,
  ...meta
};
const [wed, thu, fri] = lunches.mealtimes;

const stale = (at: Schemas['Mealtime'] | undefined, fields: Partial<StaleUse> = {}): StaleUse => ({
  mealtimeId: at?.id ?? '',
  mealId: lunches.id,
  ingredientId: lettuce.id,
  at: at?.at ?? '',
  quantity: 1,
  offFrom: '2026-12-16',
  batchAt: '2026-12-12T10:00',
  past: false,
  ...fields
});

const batch = (fields: Partial<Batch> = {}): Batch => ({
  source: { type: 'trip', tripId: 'trip-1', assumed: false },
  at: '2026-12-12T10:00',
  goodThrough: '2026-12-15',
  offFrom: '2026-12-16',
  quantity: 3,
  assumed: false,
  takes: [],
  ...fields
});

const unused = (fields: Partial<GoesOff> = {}): GoesOff => ({
  ingredientId: milk.id,
  quantity: 1,
  goodThrough: '2026-12-16',
  batchAt: '2026-12-11T09:00',
  source: { type: 'manual', stockChangeId: 'sc-1' },
  assumed: false,
  ...fields
});

function setup(
  staleUses: StaleUse[],
  goesOff: GoesOff[] = [],
  now: string | null = '2026-12-13T09:41'
) {
  return render(GoingOffList, {
    holidayId,
    staleUses,
    goesOff,
    batches: new Map([[lettuce.id, [batch()]]]),
    meals: [lunches],
    recipes: [salad],
    ingredients: [lettuce, milk, cress],
    now
  });
}

const tripsHref = `/holidays/${holidayId}/trips`;
const addTrip = (name = 'Lettuce') =>
  screen.getByRole('link', { name: t('overview.goingOff.addTripLabel', { ingredient: name }) });

describe('GoingOffList', () => {
  it('shows nothing when there’s nothing upcoming', () => {
    setup([stale(wed, { past: true })], [unused({ goodThrough: '2026-12-12' })]);

    expect(screen.queryByRole('heading', { name: t('overview.goingOff.heading') })).toBeNull();
  });

  it('gives a card per batch with the stale quantity, the meals and when it was bought', () => {
    setup([stale(wed), stale(thu), stale(fri)]);

    expect(screen.getByRole('heading', { level: 2, name: 'Going off' })).toBeTruthy();
    const card = screen.getByRole('article');
    expect(within(card).getByRole('heading', { level: 3 }).textContent).toBe(
      '3 head Lettuce may have gone off (bought Sat 12 Dec)'
    );
    const meal = within(card).getByRole('link', { name: 'Salad · Lunch, 16–18 Dec' });
    expect(meal.getAttribute('href')).toBe(`/holidays/${holidayId}/meals/${lunches.id}`);
    expect(card.textContent).not.toMatch(/3 days/u);
  });

  it('leaves out past stale uses', () => {
    setup([stale(wed, { past: true }), stale(thu)]);

    const card = screen.getByRole('article');
    expect(within(card).getByRole('heading', { level: 3 }).textContent).toBe(
      '1 head Lettuce may have gone off (bought Sat 12 Dec)'
    );
    expect(within(card).getByRole('link', { name: 'Salad · Lunch, Thu 17 Dec' })).toBeTruthy();
  });

  it('suggests the window and adds a trip at its start, covering the ingredient’s section', () => {
    setup([stale(wed), stale(thu), stale(fri)]);

    expect(
      screen.getByText('A Produce trip between Tue 15 Dec and Wed 16 Dec 12:00 keeps it fresh.')
    ).toBeTruthy();
    expect(addTrip().textContent?.trim()).toBe('Add a trip');
    expect(addTrip().getAttribute('href')).toBe(
      `${tripsHref}?new=2026-12-15T10:00&sections=produce`
    );
  });

  it('opens the trip no earlier than the next whole hour after now', () => {
    setup([stale(wed)]);

    expect(
      screen.getByText('A Produce trip between Sun 13 Dec and Wed 16 Dec 12:00 keeps it fresh.')
    ).toBeTruthy();
    expect(addTrip().getAttribute('href')).toBe(
      `${tripsHref}?new=2026-12-13T10:00&sections=produce`
    );
  });

  it('starts the sentence no earlier than the next whole hour, as the link', () => {
    setup([stale(wed, { ingredientId: milk.id })]);

    expect(
      screen.getByText('A Dairy trip between Sun 13 Dec and Wed 16 Dec 12:00 keeps it fresh.')
    ).toBeTruthy();
    expect(addTrip('Milk').getAttribute('href')).toBe(
      `${tripsHref}?new=2026-12-13T10:00&sections=dairy`
    );
  });

  it('names the day once for a window within one day, and opens before the use', () => {
    setup([stale(wed, { ingredientId: cress.id })]);

    expect(
      screen.getByText('A Produce trip on Wed 16 Dec before 12:00 keeps it fresh.')
    ).toBeTruthy();
    expect(addTrip('Cress').getAttribute('href')).toBe(
      `${tripsHref}?new=2026-12-16T10:00&sections=produce`
    );
  });

  it('treats a window that the next whole hour closes as empty', () => {
    setup([stale(wed)], [], '2026-12-16T11:20');

    expect(screen.getByText('One trip can’t keep all of these fresh.')).toBeTruthy();
    expect(addTrip().getAttribute('href')).toBe(
      `${tripsHref}?new=2026-12-16T12:00&sections=produce`
    );
  });

  it('says when one trip can’t keep them all fresh, and suggests one before the first', () => {
    const later = mealtime('0190a0b0-0000-7000-8000-0000000000d9', '2026-12-20T12:00');
    setup([stale(wed), stale(later)]);

    expect(screen.getByText('One trip can’t keep all of these fresh.')).toBeTruthy();
    expect(screen.getByText('Start with a Produce trip before Wed 16 Dec 12:00.')).toBeTruthy();
    expect(addTrip().getAttribute('href')).toBe(
      `${tripsHref}?new=2026-12-16T10:00&sections=produce`
    );
  });

  it('gives batches their own cards, and says “added” for a manual add', () => {
    const second = '2026-12-14T08:00';
    render(GoingOffList, {
      holidayId,
      staleUses: [stale(wed), stale(fri, { batchAt: second, offFrom: '2026-12-18' })],
      goesOff: [],
      batches: new Map([
        [
          lettuce.id,
          [batch(), batch({ at: second, source: { type: 'manual', stockChangeId: 'sc-9' } })]
        ]
      ]),
      meals: [lunches],
      recipes: [salad],
      ingredients: [lettuce, milk],
      now: '2026-12-13T09:41'
    });

    const headings = screen
      .getAllByRole('article')
      .map((card) => within(card).getByRole('heading', { level: 3 }).textContent);
    expect(headings).toEqual([
      '1 head Lettuce may have gone off (bought Sat 12 Dec)',
      '1 head Lettuce may have gone off (added Mon 14 Dec)'
    ]);
  });

  it('lists stock that goes off unused, good through today or later, in a closed details', () => {
    const { container } = setup(
      [],
      [unused({ goodThrough: '2026-12-12' }), unused(), unused({ goodThrough: '2026-12-13' })]
    );

    expect(screen.getByRole('heading', { level: 2, name: 'Going off' })).toBeTruthy();
    expect(screen.queryByRole('article')).toBeNull();
    const details = container.querySelector('details');
    expect(details?.open).toBe(false);
    expect(details?.querySelector('summary')?.textContent).toBe('Goes off unused (2)');
    expect([...(details?.querySelectorAll('li') ?? [])].map((item) => item.textContent)).toEqual([
      '1 l Milk may go off unused after Wed 16 Dec (added Fri 11 Dec)',
      '1 l Milk may go off unused after Sun 13 Dec (added Fri 11 Dec)'
    ]);
  });

  it('leaves out the goes-off-unused list when there’s none', () => {
    const { container } = setup([stale(wed)], [unused({ goodThrough: '2026-12-12' })]);

    expect(container.querySelector('details')).toBeNull();
  });
});
