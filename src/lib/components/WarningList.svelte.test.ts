import { render, screen, within } from '@testing-library/svelte';
import { describe, expect, it } from 'vitest';
import type { Schemas } from '#lib/api/client.js';
import type { Warning } from '#lib/engine/index.js';
import { t } from '#lib/i18n/en.js';
import { ingredient, recipe } from '#lib/test/catalogue.js';
import { holidayId, meta } from '#lib/test/holiday.js';
import WarningList from './WarningList.svelte';

const pie = recipe('Pie');
const beans = ingredient('Beans', 'can');
const goneRecipe = '0190a0b0-0000-7000-8000-0000000000e1';
const goneIngredient = '0190a0b0-0000-7000-8000-0000000000e2';
const feast: Schemas['Meal'] = {
  id: '0190a0b0-0000-7000-8000-0000000000c1',
  name: 'Feast',
  slot: 'dinner',
  recipeId: null,
  mealtimes: [
    {
      id: '0190a0b0-0000-7000-8000-0000000000d1',
      at: '2027-01-01T18:30',
      attendeeIds: [],
      cookIds: [],
      helpYourself: false
    }
  ],
  version: 1,
  ...meta
};
const mealPath = `/holidays/${holidayId}/meals/${feast.id}`;
const removal: Schemas['StockChange'] = {
  id: '0190a0b0-0000-7000-8000-0000000000f1',
  kind: 'remove',
  ingredientId: beans.id,
  quantity: 5,
  at: '2027-01-02T09:00',
  version: 1,
  ...meta
};
const early: Schemas['StockChange'] = {
  id: '0190a0b0-0000-7000-8000-0000000000f2',
  kind: 'add',
  ingredientId: beans.id,
  quantity: 2,
  at: '2026-12-20T09:00',
  version: 1,
  ...meta
};
const orphan: Schemas['StockChange'] = {
  id: '0190a0b0-0000-7000-8000-0000000000f3',
  kind: 'add',
  ingredientId: goneIngredient,
  quantity: 1,
  at: '2026-12-27T09:00',
  version: 1,
  ...meta
};
const earlyShop: Schemas['ShoppingTrip'] = {
  id: '0190a0b0-0000-7000-8000-0000000000b1',
  name: 'Early shop',
  at: '2026-12-20T10:00',
  sections: ['pantry'],
  status: 'planned',
  version: 1,
  ...meta
};
// Nameless: by recipe over three mornings, and with no recipe (the slot).
const brekkies: Schemas['Meal'] = {
  ...feast,
  id: '0190a0b0-0000-7000-8000-0000000000c2',
  name: '',
  slot: 'breakfast',
  recipeId: pie.id,
  mealtimes: [
    {
      id: '0190a0b0-0000-7000-8000-0000000000d3',
      at: '2027-01-04T08:00',
      attendeeIds: [],
      cookIds: [],
      helpYourself: false
    },
    {
      id: '0190a0b0-0000-7000-8000-0000000000d2',
      at: '2027-01-02T08:00',
      attendeeIds: [],
      cookIds: [],
      helpYourself: false
    },
    {
      id: '0190a0b0-0000-7000-8000-0000000000d4',
      at: '2027-01-03T08:00',
      attendeeIds: [],
      cookIds: [],
      helpYourself: false
    }
  ]
};
const supper: Schemas['Meal'] = {
  ...feast,
  id: '0190a0b0-0000-7000-8000-0000000000c3',
  name: '',
  mealtimes: [
    {
      id: '0190a0b0-0000-7000-8000-0000000000d5',
      at: '2027-01-02T18:00',
      attendeeIds: [],
      cookIds: [],
      helpYourself: false
    }
  ]
};
const sheetPath = (id: string) => `/holidays/${holidayId}/stock?change=${id}`;

function show(warnings: Warning[], now: string | null = null) {
  render(WarningList, {
    holidayId,
    warnings,
    meals: [feast, brekkies, supper],
    recipes: [pie],
    ingredients: [beans],
    stockChanges: [removal, early, orphan],
    trips: [earlyShop],
    now
  });
  const items = () => screen.queryAllByRole('listitem');
  return { items };
}

const only = (items: HTMLElement[]) => {
  expect(items).toHaveLength(1);
  return items[0] as HTMLElement;
};
const linkIn = (item: HTMLElement) => within(item).getByRole('link');

describe('WarningList', () => {
  it('says when there are no warnings', () => {
    show([]);

    expect(screen.getByText(t('overview.warnings.none'))).toBeTruthy();
    expect(screen.queryByRole('list')).toBeNull();
  });

  it('links a meal without a recipe to its editor', () => {
    const { items } = show([{ code: 'meal-without-recipe', mealId: feast.id }]);

    const item = only(items());
    expect(item.textContent).toContain(
      t('overview.warnings.mealWithoutRecipe', { meal: 'Feast · Dinner, Fri 1 Jan' })
    );
    const link = linkIn(item);
    expect(link.getAttribute('href')).toBe(mealPath);
    expect(link.getAttribute('aria-label')).toBe(
      t('overview.warnings.chooseRecipeLabel', { meal: 'Feast · Dinner, Fri 1 Jan' })
    );
  });

  it('links a mealtime no one eats to the meal’s editor', () => {
    const { items } = show([
      {
        code: 'mealtime-without-attendees',
        mealId: feast.id,
        mealtimeId: feast.mealtimes[0]?.id ?? ''
      }
    ]);

    const item = only(items());
    expect(item.textContent).toContain('No one is eating Feast · Dinner, Fri 1 Jan.');
    expect(linkIn(item).getAttribute('href')).toBe(mealPath);
  });

  it('links a meal whose recipe is gone to its editor', () => {
    const { items } = show([{ code: 'missing-recipe', mealId: feast.id, recipeId: goneRecipe }]);

    const item = only(items());
    expect(item.textContent).toContain(
      t('overview.warnings.missingRecipe', { meal: 'Feast · Dinner, Fri 1 Jan' })
    );
    expect(item.textContent).toContain('a recipe that no longer exists');
    expect(linkIn(item).getAttribute('href')).toBe(mealPath);
  });

  it('links a recipe with a missing ingredient to the recipe editor', () => {
    const { items } = show([
      { code: 'missing-ingredient', ingredientId: goneIngredient, recipeId: pie.id }
    ]);

    const item = only(items());
    expect(item.textContent).toContain(t('overview.warnings.missingIngredient', { recipe: 'Pie' }));
    expect(item.textContent).toContain('an ingredient that no longer exists');
    expect(linkIn(item).getAttribute('href')).toBe(`/recipes/${pie.id}`);
    expect(linkIn(item).getAttribute('aria-label')).toBe(
      t('overview.warnings.fixRecipeLabel', { recipe: 'Pie' })
    );
  });

  it('links a removal of more than was in stock to its sheet', () => {
    const { items } = show([
      {
        code: 'removed-more-than-stock',
        stockChangeId: removal.id,
        ingredientId: beans.id,
        excess: 2
      }
    ]);

    const item = only(items());
    expect(item.textContent).toContain('Removed 2 can more Beans than was in stock');
    const link = linkIn(item);
    expect(link.getAttribute('href')).toBe(sheetPath(removal.id));
    expect(link.getAttribute('aria-label')).toBe(
      t('overview.warnings.editStockChangeLabel', { ingredient: 'Beans', day: 'Sat 2 Jan' })
    );
    // Its name starts with what it shows (WCAG 2.5.3, Label in Name).
    expect(link.getAttribute('aria-label')?.startsWith(link.textContent.trim())).toBe(true);
  });

  it('links a meal outside the holiday’s dates to its editor', () => {
    const { items } = show([{ code: 'outside-holiday-dates', mealId: feast.id }]);

    const item = only(items());
    expect(item.textContent).toContain(
      t('overview.warnings.mealOutsideDates', { meal: 'Feast · Dinner, Fri 1 Jan' })
    );
    const link = linkIn(item);
    expect(link.getAttribute('href')).toBe(mealPath);
    expect(link.getAttribute('aria-label')).toBe(
      t('overview.warnings.editMealLabel', { meal: 'Feast · Dinner, Fri 1 Jan' })
    );
  });

  it('links a stock change outside the holiday’s dates to its sheet', () => {
    const { items } = show([{ code: 'outside-holiday-dates', stockChangeId: early.id }]);

    const item = only(items());
    expect(item.textContent).toContain(
      t('overview.warnings.stockChangeOutsideDates', { ingredient: 'Beans', day: 'Sun 20 Dec' })
    );
    expect(linkIn(item).getAttribute('href')).toBe(sheetPath(early.id));
  });

  it('links a trip outside the holiday’s dates to its sheet on the trips list', () => {
    const { items } = show([{ code: 'outside-holiday-dates', tripId: earlyShop.id }]);

    const item = only(items());
    expect(item.textContent).toContain(
      t('overview.warnings.tripOutsideDates', { trip: 'Early shop' })
    );
    expect(item.textContent).toContain('Early shop is outside the holiday’s dates.');
    const link = linkIn(item);
    expect(link.getAttribute('href')).toBe(`/holidays/${holidayId}/trips?edit=${earlyShop.id}`);
    expect(link.textContent.trim()).toBe(t('overview.warnings.editTrip'));
    expect(link.getAttribute('aria-label')).toBe(
      t('overview.warnings.editTripLabel', { trip: 'Early shop' })
    );
  });

  it('links a stock change whose ingredient is gone to its sheet', () => {
    const { items } = show([
      { code: 'missing-ingredient', ingredientId: goneIngredient, stockChangeId: orphan.id }
    ]);

    const item = only(items());
    expect(item.textContent).toContain(
      t('overview.warnings.stockChangeMissingIngredient', { day: 'Sun 27 Dec' })
    );
    expect(item.textContent).toContain('an ingredient that no longer exists');
    const link = linkIn(item);
    expect(link.getAttribute('href')).toBe(sheetPath(orphan.id));
    expect(link.getAttribute('aria-label')).toBe(
      t('overview.warnings.fixStockChangeLabel', { day: 'Sun 27 Dec' })
    );
  });

  it('prompts to finish a trip whose time has passed, linking to its page', () => {
    const { items } = show([{ code: 'trip-not-finished', tripId: earlyShop.id }]);

    const item = only(items());
    expect(item.textContent).toContain(
      'Early shop’s time has passed. Finish it, or move it if it hasn’t happened.'
    );
    const link = linkIn(item);
    expect(link.getAttribute('href')).toBe(`/holidays/${holidayId}/trips/${earlyShop.id}`);
    expect(link.textContent.trim()).toBe('Open the trip');
    expect(link.getAttribute('aria-label')).toBe('Open the trip Early shop');
  });

  it('names a trip that no longer exists generically', () => {
    const gone = '0190a0b0-0000-7000-8000-0000000000b9';
    const { items } = show([{ code: 'trip-not-finished', tripId: gone }]);

    const item = only(items());
    expect(item.textContent).toContain('A trip’s time has passed.');
    expect(linkIn(item).getAttribute('href')).toBe(`/holidays/${holidayId}/trips/${gone}`);
  });

  it('lists several warnings in the plan’s order', () => {
    const { items } = show([
      { code: 'meal-without-recipe', mealId: feast.id },
      { code: 'missing-ingredient', ingredientId: goneIngredient, recipeId: pie.id }
    ]);

    expect(items()).toHaveLength(2);
    expect(items()[1]?.textContent).toContain('Pie');
  });
});

describe('WarningList, nameless meals', () => {
  it('names a nameless meal without a recipe by its slot and day', () => {
    const { items } = show([{ code: 'meal-without-recipe', mealId: supper.id }]);

    const item = only(items());
    expect(item.textContent).toContain('Dinner, Sat 2 Jan has no recipe yet.');
    expect(linkIn(item).getAttribute('aria-label')).toBe('Choose a recipe for Dinner, Sat 2 Jan');
  });

  it('gives a nameless meal its first mealtime at or after now', () => {
    const { items } = show(
      [{ code: 'outside-holiday-dates', mealId: brekkies.id }],
      '2027-01-02T09:00'
    );

    expect(only(items()).textContent).toContain(
      'Pie · Breakfast, Sun 3 Jan is outside the holiday’s dates.'
    );
  });

  it('gives a nameless meal its last mealtime once all have passed', () => {
    const { items } = show(
      [{ code: 'outside-holiday-dates', mealId: brekkies.id }],
      '2027-01-09T09:00'
    );

    expect(only(items()).textContent).toContain('Pie · Breakfast, Mon 4 Jan');
  });

  it('names a nameless meal whose recipe is gone by its slot', () => {
    const gone = { ...supper, recipeId: goneRecipe };
    render(WarningList, {
      holidayId,
      warnings: [{ code: 'missing-recipe', mealId: gone.id, recipeId: goneRecipe }],
      meals: [gone],
      recipes: [pie],
      ingredients: [],
      stockChanges: [],
      trips: [],
      now: null
    });

    expect(screen.getByRole('listitem').textContent).toContain(
      'Dinner, Sat 2 Jan uses a recipe that no longer exists.'
    );
  });

  it('names the mealtime no one eats, without repeating its day', () => {
    const { items } = show([
      {
        code: 'mealtime-without-attendees',
        mealId: brekkies.id,
        mealtimeId: '0190a0b0-0000-7000-8000-0000000000d4'
      }
    ]);

    const item = only(items());
    expect(item.textContent).toContain('No one is eating Pie · Breakfast, Sun 3 Jan.');
    expect(linkIn(item).getAttribute('aria-label')).toBe(
      'Choose who’s eating Pie · Breakfast, Sun 3 Jan'
    );
  });
});

describe('WarningList, named meals', () => {
  // Named after its own slot, over two evenings: a list of these was
  // "Dinner has no recipe yet." over and over.
  const dinner: Schemas['Meal'] = {
    ...feast,
    id: '0190a0b0-0000-7000-8000-0000000000c4',
    name: 'Dinner',
    mealtimes: [
      {
        id: '0190a0b0-0000-7000-8000-0000000000d7',
        at: '2027-01-03T18:00',
        attendeeIds: [],
        cookIds: [],
        helpYourself: false
      },
      {
        id: '0190a0b0-0000-7000-8000-0000000000d6',
        at: '2027-01-02T18:00',
        attendeeIds: [],
        cookIds: [],
        helpYourself: false
      }
    ]
  };
  const brekkie: Schemas['Meal'] = {
    ...brekkies,
    id: '0190a0b0-0000-7000-8000-0000000000c5',
    name: 'Brekkie'
  };

  function showNamed(warnings: Warning[], now: string | null = null) {
    render(WarningList, {
      holidayId,
      warnings,
      meals: [dinner, brekkie],
      recipes: [pie],
      ingredients: [],
      stockChanges: [],
      trips: [],
      now
    });
    return screen.queryAllByRole('listitem');
  }

  it('names a meal called after its slot by the slot and day only', () => {
    const item = only(showNamed([{ code: 'meal-without-recipe', mealId: dinner.id }]));

    expect(item.textContent).toContain('Dinner, Sat 2 Jan has no recipe yet.');
    expect(linkIn(item).getAttribute('aria-label')).toBe('Choose a recipe for Dinner, Sat 2 Jan');
  });

  it('gives a named meal its slot and its first mealtime at or after now', () => {
    const item = only(
      showNamed(
        [{ code: 'missing-recipe', mealId: brekkie.id, recipeId: goneRecipe }],
        '2027-01-02T09:00'
      )
    );

    expect(item.textContent).toContain(
      'Brekkie · Breakfast, Sun 3 Jan uses a recipe that no longer exists.'
    );
    expect(linkIn(item).getAttribute('aria-label')).toBe(
      'Choose a recipe for Brekkie · Breakfast, Sun 3 Jan'
    );
  });

  it('gives a meal named after its slot its next mealtime’s day', () => {
    const items = showNamed(
      [{ code: 'meal-without-recipe', mealId: dinner.id }],
      '2027-01-02T19:00'
    );

    expect(only(items).textContent).toContain('Dinner, Sun 3 Jan has no recipe yet.');
  });

  it('names the mealtime no one eats of a named meal, without repeating its day', () => {
    const item = only(
      showNamed([
        {
          code: 'mealtime-without-attendees',
          mealId: dinner.id,
          mealtimeId: '0190a0b0-0000-7000-8000-0000000000d7'
        }
      ])
    );

    expect(item.textContent).toContain('No one is eating Dinner, Sun 3 Jan.');
    expect(linkIn(item).getAttribute('aria-label')).toBe('Choose who’s eating Dinner, Sun 3 Jan');
  });

  it('names a meal that no longer exists generically', () => {
    const gone = '0190a0b0-0000-7000-8000-0000000000c9';
    const item = only(showNamed([{ code: 'meal-without-recipe', mealId: gone }]));

    expect(item.textContent).toContain('A meal has no recipe yet.');
  });
});
