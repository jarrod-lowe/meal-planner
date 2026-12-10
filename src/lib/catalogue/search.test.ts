import { describe, expect, it } from 'vitest';
import type { components } from '#lib/api/types.js';
import {
  COMMON_UNITS,
  SUITABILITY_CHOICES,
  findDuplicate,
  isDuplicate,
  searchIngredients,
  searchRecipes,
  suggestIngredients,
  unitSuggestions,
  type CommonIngredient,
  type RecipeFilter
} from './search.js';

type Ingredient = components['schemas']['Ingredient'];
type Recipe = components['schemas']['Recipe'];

let nextId = 0;

function ingredient(name: string, unit: string, extra: Partial<Ingredient> = {}): Ingredient {
  nextId += 1;
  return {
    id: `00000000-0000-4000-8000-${String(nextId).padStart(12, '0')}`,
    name,
    unit,
    shopSection: 'pantry',
    deleted: false,
    version: 1,
    updatedAt: '2026-11-28T00:00:00Z',
    updatedBy: 'user',
    ...extra
  };
}

function recipe(name: string, extra: Partial<Recipe> = {}): Recipe {
  nextId += 1;
  return {
    id: `00000000-0000-4000-9000-${String(nextId).padStart(12, '0')}`,
    name,
    servings: 4,
    lines: [],
    notes: '',
    suitability: {},
    tags: [],
    deleted: false,
    version: 1,
    updatedAt: '2026-11-28T00:00:00Z',
    updatedBy: 'user',
    ...extra
  };
}

const label = (i: { name: string; unit: string }) => `${i.name} · ${i.unit}`;

const catalogue = [
  ingredient('Tomato', 'each'),
  ingredient('Tomato', 'can'),
  ingredient('Tomato', 'kg'),
  ingredient('Milk', 'l'),
  ingredient('Mince', 'kg'),
  ingredient('Sugar', 'g'),
  ingredient('Cherry tomatoes', 'punnet'),
  ingredient('Chicken thighs', 'kg'),
  ingredient('Old spice', 'jar', { deleted: true })
];

describe('searchIngredients', () => {
  it.each(['tomatoe', 'tomatos', 'tomatp', 'tmato', 'tomato', 'TOMATO', '  tomato '])(
    'matches a misspelt "tomato" (%s)',
    (query) => {
      const results = searchIngredients(catalogue, query).map(label);
      expect(results).toEqual(
        expect.arrayContaining(['Tomato · can', 'Tomato · each', 'Tomato · kg'])
      );
    }
  );

  it('puts the closer name first', () => {
    // "tomatoe" is part of "Cherry tomatoes" exactly, but one letter off "Tomato".
    expect(searchIngredients(catalogue, 'tomatoe')[0]?.name).toBe('Cherry tomatoes');
    expect(searchIngredients(catalogue, 'tomatos')[0]?.name).toBe('Tomato');
    expect(searchIngredients(catalogue, 'tomato')[0]?.name).toBe('Tomato');
  });

  it('does not match "milk" to "mince"', () => {
    const results = searchIngredients(catalogue, 'milk');
    expect(results.map(label)).toEqual(['Milk · l']);
  });

  it('matches part of a longer name', () => {
    expect(searchIngredients(catalogue, 'thigh').map(label)).toEqual(['Chicken thighs · kg']);
  });

  it('keeps same-name items together, sorted by unit', () => {
    const results = searchIngredients(catalogue, 'tomato').map(label);
    expect(results.slice(0, 3)).toEqual(['Tomato · can', 'Tomato · each', 'Tomato · kg']);
    expect(results).toContain('Cherry tomatoes · punnet');
  });

  it('orders groups by their best score', () => {
    const results = searchIngredients(catalogue, 'tomato').map((i) => i.name);
    expect(results.indexOf('Tomato')).toBeLessThan(results.indexOf('Cherry tomatoes'));
  });

  it('groups names case-insensitively', () => {
    const mixed = [
      ingredient('Lemon', 'each'),
      ingredient('Lemonade', 'l'),
      ingredient('lemon', 'bag')
    ];
    expect(searchIngredients(mixed, 'lemon').map(label)).toEqual([
      'lemon · bag',
      'Lemon · each',
      'Lemonade · l'
    ]);
  });

  it('leaves out hidden items unless asked', () => {
    expect(searchIngredients(catalogue, 'spice')).toEqual([]);
    expect(searchIngredients(catalogue, 'spice', { includeHidden: true }).map(label)).toEqual([
      'Old spice · jar'
    ]);
  });

  it('returns everything for an empty query, sorted by name then unit', () => {
    expect(searchIngredients(catalogue, '  ').map(label)).toEqual([
      'Cherry tomatoes · punnet',
      'Chicken thighs · kg',
      'Milk · l',
      'Mince · kg',
      'Sugar · g',
      'Tomato · can',
      'Tomato · each',
      'Tomato · kg'
    ]);
    expect(searchIngredients(catalogue, '', { includeHidden: true })).toHaveLength(9);
  });

  it('applies a limit', () => {
    expect(searchIngredients(catalogue, 'tomato', { limit: 2 }).map(label)).toEqual([
      'Tomato · can',
      'Tomato · each'
    ]);
    expect(searchIngredients(catalogue, '', { limit: 1 })).toHaveLength(1);
  });

  it('sees a changed catalogue (a new array)', () => {
    const first = [ingredient('Basil', 'bunch')];
    expect(searchIngredients(first, 'basil')).toHaveLength(1);
    const second = [...first, ingredient('Basil', 'g')];
    expect(searchIngredients(second, 'basil')).toHaveLength(2);
  });
});

describe('searchRecipes', () => {
  const recipes = [
    recipe('Spaghetti bolognese'),
    recipe('Chicken curry'),
    recipe('Pancakes'),
    recipe('Fish pie', { deleted: true })
  ];

  it('matches a typo', () => {
    expect(searchRecipes(recipes, 'spagetti').map((r) => r.name)).toEqual(['Spaghetti bolognese']);
  });

  it('leaves out hidden recipes unless asked', () => {
    expect(searchRecipes(recipes, 'fish pie')).toEqual([]);
    expect(searchRecipes(recipes, 'fish pie', { includeHidden: true }).map((r) => r.name)).toEqual([
      'Fish pie'
    ]);
  });

  it('returns everything for an empty query, sorted by name', () => {
    expect(searchRecipes(recipes, '').map((r) => r.name)).toEqual([
      'Chicken curry',
      'Pancakes',
      'Spaghetti bolognese'
    ]);
  });

  it('applies a limit', () => {
    expect(searchRecipes(recipes, '', { limit: 2 })).toHaveLength(2);
  });
});

describe('searchRecipes with a suitability filter', () => {
  const recipes = [
    recipe('Vegetable curry', {
      suitability: { vegetarian: 'suits', 'lactose-intolerant': 'suits' }
    }),
    recipe('Chicken curry', { suitability: { vegetarian: 'unsuitable' } }),
    recipe('Curried eggs', { suitability: { vegetarian: 'suits' } }),
    recipe('Mac and cheese', {
      suitability: { vegetarian: 'suits', 'lactose-intolerant': 'unsuitable' }
    }),
    recipe('Lasagne', { suitability: { vegetarian: 'adaptable', 'lactose-intolerant': 'suits' } }),
    recipe('Toast', { suitability: {} }),
    recipe('Pizza', { suitability: { 'lactose-intolerant': 'adaptable' } }),
    recipe('Pumpkin soup', { suitability: { vegetarian: 'suits' }, deleted: true })
  ];
  const names = (results: readonly { name: string }[]) => results.map((r) => r.name);

  it('returns the same as before with no filter, or an empty one', () => {
    expect(names(searchRecipes(recipes, '', { filter: {} }))).toEqual(
      names(searchRecipes(recipes, ''))
    );
    expect(names(searchRecipes(recipes, 'curry', { filter: { suitability: {} } }))).toEqual(
      names(searchRecipes(recipes, 'curry'))
    );
  });

  it('keeps only recipes that suit a need', () => {
    expect(
      names(searchRecipes(recipes, '', { filter: { suitability: { vegetarian: ['suits'] } } }))
    ).toEqual(['Curried eggs', 'Mac and cheese', 'Vegetable curry']);
  });

  it('keeps recipes that suit or are adaptable', () => {
    expect(
      names(
        searchRecipes(recipes, '', {
          filter: { suitability: { vegetarian: ['suits', 'adaptable'] } }
        })
      )
    ).toEqual(['Curried eggs', 'Lasagne', 'Mac and cheese', 'Vegetable curry']);
  });

  it('keeps recipes without the need set for notSet', () => {
    expect(
      names(searchRecipes(recipes, '', { filter: { suitability: { vegetarian: ['notSet'] } } }))
    ).toEqual(['Pizza', 'Toast']);
  });

  it('needs every need named to match', () => {
    expect(
      names(
        searchRecipes(recipes, '', {
          filter: {
            suitability: { vegetarian: ['suits', 'adaptable'], 'lactose-intolerant': ['suits'] }
          }
        })
      )
    ).toEqual(['Lasagne', 'Vegetable curry']);
  });

  it('keeps the order of a fuzzy query', () => {
    expect(names(searchRecipes(recipes, 'curry'))).toEqual([
      'Chicken curry',
      'Vegetable curry',
      'Curried eggs'
    ]);
    expect(
      names(searchRecipes(recipes, 'curry', { filter: { suitability: { vegetarian: ['suits'] } } }))
    ).toEqual(['Vegetable curry', 'Curried eggs']);
  });

  it('applies the limit after the filter', () => {
    expect(
      names(
        searchRecipes(recipes, '', {
          filter: { suitability: { vegetarian: ['suits'] } },
          limit: 2
        })
      )
    ).toEqual(['Curried eggs', 'Mac and cheese']);
  });

  it('leaves out hidden recipes unless asked', () => {
    const filter: RecipeFilter = { suitability: { vegetarian: ['suits'] } };
    expect(names(searchRecipes(recipes, 'pumpkin', { filter }))).toEqual([]);
    expect(names(searchRecipes(recipes, 'pumpkin', { filter, includeHidden: true }))).toEqual([
      'Pumpkin soup'
    ]);
    expect(names(searchRecipes(recipes, '', { filter, includeHidden: true }))).toEqual([
      'Curried eggs',
      'Mac and cheese',
      'Pumpkin soup',
      'Vegetable curry'
    ]);
  });

  it('offers each suitability and notSet as a choice', () => {
    expect(SUITABILITY_CHOICES).toEqual(['suits', 'adaptable', 'unsuitable', 'notSet']);
  });
});

describe('searchRecipes with tags', () => {
  const recipes = [
    recipe('Sticky ribs', { tags: ['BBQ', 'Mains'] }),
    recipe('Pavlova', { tags: ['Dessert'] }),
    recipe('Veggie skewers', {
      tags: ['bbq', 'Quick'],
      suitability: { vegetarian: 'suits' }
    }),
    recipe('Steak', { tags: ['BBQ', 'Quick'], suitability: { vegetarian: 'unsuitable' } }),
    recipe('Burgers', { tags: ['BBQ'], deleted: true })
  ];
  const names = (results: readonly { name: string }[]) => results.map((r) => r.name);

  // A wrong letter in a three-letter tag is a third of it, over the threshold,
  // so the typo here is an extra letter.
  it.each(['bbq', 'BBQ', 'bbbq'])('finds a recipe by its tag (%s)', (query) => {
    expect(names(searchRecipes(recipes, query))).toContain('Sticky ribs');
  });

  it('finds a misspelt tag', () => {
    expect(names(searchRecipes(recipes, 'desert'))).toEqual(['Pavlova']);
  });

  it('ranks a name match above an equally good tag match', () => {
    const both = [recipe('Ribs', { tags: ['Pavlova'] }), recipe('Pavlova', { tags: ['Ribs'] })];
    expect(names(searchRecipes(both, 'pavlova'))).toEqual(['Pavlova', 'Ribs']);
    expect(names(searchRecipes(both, 'pavlov'))).toEqual(['Pavlova', 'Ribs']);
    expect(names(searchRecipes(both, 'ribs'))).toEqual(['Ribs', 'Pavlova']);
  });

  it('keeps ingredient search to names, even on the same array', () => {
    const tagged = [
      { ...ingredient('Ribs', 'kg'), tags: ['Pavlova'] },
      { ...ingredient('Pavlova', 'each'), tags: [] }
    ];
    // Searched as recipes first, so a shared index would carry the tags key.
    expect(names(searchRecipes(tagged as unknown as Recipe[], 'pavlova'))).toEqual([
      'Pavlova',
      'Ribs'
    ]);
    expect(names(searchIngredients(tagged, 'pavlova'))).toEqual(['Pavlova']);
  });

  it('keeps only recipes with every tag given, ignoring case', () => {
    expect(names(searchRecipes(recipes, '', { filter: { tags: ['bbq'] } }))).toEqual([
      'Steak',
      'Sticky ribs',
      'Veggie skewers'
    ]);
    expect(names(searchRecipes(recipes, '', { filter: { tags: ['BBQ', 'quick'] } }))).toEqual([
      'Steak',
      'Veggie skewers'
    ]);
    expect(names(searchRecipes(recipes, '', { filter: { tags: ['bb'] } }))).toEqual([]);
    expect(names(searchRecipes(recipes, '', { filter: { tags: [] } }))).toEqual(
      names(searchRecipes(recipes, ''))
    );
  });

  it('combines the tags filter with suitability, the query and hidden', () => {
    expect(
      names(
        searchRecipes(recipes, '', {
          filter: { tags: ['bbq'], suitability: { vegetarian: ['suits'] } }
        })
      )
    ).toEqual(['Veggie skewers']);
    expect(names(searchRecipes(recipes, 'steak', { filter: { tags: ['quick'] } }))).toEqual([
      'Steak'
    ]);
    expect(names(searchRecipes(recipes, 'ribs', { filter: { tags: ['quick'] } }))).toEqual([]);
    expect(
      names(searchRecipes(recipes, '', { filter: { tags: ['BBQ'] }, includeHidden: true }))
    ).toEqual(['Burgers', 'Steak', 'Sticky ribs', 'Veggie skewers']);
  });
});

describe('suggestIngredients', () => {
  const common: CommonIngredient[] = [
    { name: 'Tomato', unit: 'each', shopSection: 'produce' },
    { name: 'Tomato', unit: 'can', shopSection: 'pantry' },
    { name: 'Tomato paste', unit: 'tube', shopSection: 'pantry' },
    { name: 'Milk', unit: 'l', shopSection: 'dairy' },
    { name: 'Old spice', unit: 'jar', shopSection: 'pantry' },
    { name: 'Sugar', unit: 'kg', shopSection: 'pantry' }
  ];

  it('fuzzy matches the common list', () => {
    expect(suggestIngredients(common, [], 'tomatoe').map(label)).toEqual([
      'Tomato · can',
      'Tomato · each',
      'Tomato paste · tube'
    ]);
  });

  it('leaves out names + units already in the catalogue, ignoring case and spaces', () => {
    const existing = [ingredient(' tomato ', 'EACH'), ingredient('Milk', 'l')];
    expect(suggestIngredients(common, existing, 'tomato').map(label)).toEqual([
      'Tomato · can',
      'Tomato paste · tube'
    ]);
    expect(suggestIngredients(common, existing, 'milk')).toEqual([]);
  });

  it('leaves out entries that exist but are hidden (show them again instead)', () => {
    const existing = [ingredient('Old spice', 'jar', { deleted: true })];
    expect(suggestIngredients(common, existing, 'spice')).toEqual([]);
  });

  it('keeps an entry whose name exists with another unit', () => {
    const existing = [ingredient('Sugar', 'g')];
    expect(suggestIngredients(common, existing, 'sugar').map(label)).toEqual(['Sugar · kg']);
  });

  it('suggests nothing for an empty query', () => {
    expect(suggestIngredients(common, [], ' ')).toEqual([]);
  });

  it('applies a limit', () => {
    expect(suggestIngredients(common, [], 'tomato', 1).map(label)).toEqual(['Tomato · can']);
  });
});

describe('isDuplicate', () => {
  const items = [ingredient('Sugar', 'g'), ingredient('Old spice', 'jar', { deleted: true })];

  it('finds the same name and unit, ignoring case and spaces', () => {
    expect(isDuplicate(items, '  sugar ', 'G')).toBe(true);
    expect(isDuplicate(items, 'Sugar', 'kg')).toBe(false);
    expect(isDuplicate(items, 'Brown sugar', 'g')).toBe(false);
  });

  it('includes hidden items', () => {
    expect(isDuplicate(items, 'old spice', 'jar')).toBe(true);
  });

  it('ignores the item being edited', () => {
    const sugar = items[0];
    expect(sugar).toBeDefined();
    expect(isDuplicate(items, 'Sugar', 'g', sugar?.id)).toBe(false);
  });

  it('findDuplicate returns the existing item, or undefined', () => {
    expect(findDuplicate(items, 'OLD SPICE', ' jar')).toBe(items[1]);
    expect(findDuplicate(items, 'Sugar', 'kg')).toBeUndefined();
    expect(findDuplicate(items, 'Sugar', 'g', items[0]?.id)).toBeUndefined();
  });
});

describe('unitSuggestions', () => {
  it('puts units already used for the name first, then the common list without repeats', () => {
    const items = [
      ingredient('Milk', 'l'),
      ingredient('milk', 'carton'),
      ingredient('Milk', 'ML'),
      ingredient('Mince', 'kg')
    ];
    expect(unitSuggestions(items, ' MILK ')).toEqual([
      'carton',
      'l',
      'ML',
      'g',
      'kg',
      'each',
      'can',
      'packet',
      'bottle',
      'bunch',
      'dozen'
    ]);
  });

  it('gives the common list for a new name', () => {
    expect(unitSuggestions([], 'Anything')).toEqual([...COMMON_UNITS]);
    expect(COMMON_UNITS).toEqual([
      'g',
      'kg',
      'ml',
      'l',
      'each',
      'can',
      'packet',
      'bottle',
      'bunch',
      'dozen'
    ]);
  });
});
