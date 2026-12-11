import { render, screen, within } from '@testing-library/svelte';
import { describe, expect, it } from 'vitest';
import type { Schemas } from '#lib/api/client.js';
import { t } from '#lib/i18n/en.js';
import { api } from '#lib/api/client.js';
import { HolidayStore } from '#lib/stores/holiday.svelte.js';
import { Toasts } from '#lib/stores/toast.svelte.js';
import { loadedCatalogue, recipe } from '#lib/test/catalogue.js';
import { facts, holidayId, loadedHoliday, meta } from '#lib/test/holiday.js';
import RecipeUsage from './RecipeUsage.svelte';

const recipeId = '0190a0b0-0000-7000-8000-0000000000aa';

let n = 0;
function meal(name: string, recipe: string | null, at: string): Schemas['Meal'] {
  n++;
  return {
    id: `0190a0b0-0000-7000-8000-${String(n).padStart(12, '0')}`,
    name,
    slot: 'dinner',
    recipeId: recipe,
    mealtimes: [
      {
        id: `0190a0b0-0000-7000-8000-1${String(n).padStart(11, '0')}`,
        at,
        attendeeIds: [],
        cookIds: [],
        helpYourself: false
      }
    ],
    version: 1,
    ...meta
  };
}

const editor = (id: string) => `/holidays/${holidayId}/meals/${id}`;
const heading = () => screen.queryByRole('heading', { name: t('recipe.usedIn') });

describe('RecipeUsage', () => {
  it('links the meals that use the recipe, by first mealtime, with the holiday name', async () => {
    const boxing = meal('Boxing Day roast', recipeId, '2026-12-26T18:00');
    const leftovers = meal('Leftovers', recipeId, '2026-12-27T12:00');
    const other = meal('Pasta', '0190a0b0-0000-7000-8000-0000000000bb', '2026-12-26T12:00');
    const none = meal('Toast', null, '2026-12-26T08:00');
    const { store } = await loadedHoliday(facts({ meals: [leftovers, other, boxing, none] }));
    render(RecipeUsage, { holiday: store, recipeId });

    expect(heading()).toBeTruthy();
    const list = screen.getByRole('list', { name: t('recipe.usedIn') });
    const items = within(list).getAllByRole('listitem');
    expect(items).toHaveLength(2);
    const links = within(list).getAllByRole('link');
    expect(links.map((a) => a.textContent)).toEqual(['Boxing Day roast', 'Leftovers']);
    expect(links.map((a) => a.getAttribute('href'))).toEqual([
      editor(boxing.id),
      editor(leftovers.id)
    ]);
    expect(items[0]?.textContent).toContain(t('recipe.usedInHoliday', { holiday: 'Summer' }));
    expect(screen.queryByText('Pasta')).toBeNull();
    expect(screen.queryByText('Toast')).toBeNull();
  });

  it('says so when no meal in the loaded holiday uses it', async () => {
    const other = meal('Pasta', null, '2026-12-26T12:00');
    const { store } = await loadedHoliday(facts({ meals: [other] }));
    render(RecipeUsage, { holiday: store, recipeId });

    expect(heading()).toBeTruthy();
    expect(screen.getByText(t('recipe.notUsed', { holiday: 'Summer' }))).toBeTruthy();
    expect(screen.queryByRole('list')).toBeNull();
  });

  it('lists a nameless meal by the recipe, with its slot and day or days', async () => {
    const roast = recipe('Roast', { id: recipeId });
    const one = meal('', recipeId, '2026-12-26T18:00');
    const several: Schemas['Meal'] = {
      ...meal('', recipeId, '2026-12-27T18:00'),
      mealtimes: [
        {
          id: '0190a0b0-0000-7000-8000-2000000000a1',
          at: '2026-12-27T18:00',
          attendeeIds: [],
          cookIds: [],
          helpYourself: false
        },
        {
          id: '0190a0b0-0000-7000-8000-2000000000a2',
          at: '2026-12-29T18:00',
          attendeeIds: [],
          cookIds: [],
          helpYourself: false
        }
      ]
    };
    const { store } = await loadedHoliday(facts({ meals: [one, several] }));
    const catalogue = await loadedCatalogue({ recipes: [roast] });
    render(RecipeUsage, { holiday: store, catalogue: catalogue.store, recipeId });

    const list = screen.getByRole('list', { name: t('recipe.usedIn') });
    expect(
      within(list)
        .getAllByRole('link')
        .map((a) => a.textContent?.trim())
    ).toEqual(['Roast · Dinner, Sat 26 Dec', 'Roast · Dinner, 27–29 Dec']);
  });

  it('shows nothing when no holiday is loaded', () => {
    const store = new HolidayStore({ api, toasts: new Toasts() });
    const { container } = render(RecipeUsage, { holiday: store, recipeId });

    expect(heading()).toBeNull();
    expect(container.textContent?.trim()).toBe('');
  });
});
