import { render, screen, within } from '@testing-library/svelte';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { t } from '#lib/i18n/en.js';
import type { DietaryNeed, Suitability } from '#lib/model/diet.js';
import type { Recipe } from '#lib/stores/catalogue.svelte.js';
import { loadedCatalogue, recipe, stored } from '#lib/test/catalogue.js';
import RecipeList from './RecipeList.svelte';

const line = (ingredientId: string) => ({ ingredientId, quantity: 1 });
const pancakes = recipe('Pancakes', { servings: 4, lines: [line('a'), line('b')] });
const porridge = recipe('Porridge', { servings: 1, lines: [line('a')] });
const gruel = recipe('Gruel', { servings: 2, deleted: true });

async function setup(recipes: Recipe[] = [pancakes, porridge, gruel]) {
  const env = await loadedCatalogue({ recipes });
  render(RecipeList, { store: env.store });
  return { ...env, user: userEvent.setup() };
}

const list = () => screen.getByRole('list', { name: t('recipes.heading') });
const names = () =>
  within(list())
    .getAllByRole('link')
    .map((link) => link.textContent?.trim());

describe('RecipeList', () => {
  it('lists recipes by name with servings and ingredient counts, leaving out hidden ones', async () => {
    await setup();

    expect(names()).toEqual(['Pancakes', 'Porridge']);
    const link = within(list()).getByRole('link', { name: 'Pancakes' });
    expect(link.getAttribute('href')).toBe(`/recipes/${pancakes.id}`);
    const item = link.closest('li') as HTMLElement;
    expect(
      within(item).getByText(t('recipes.serves', { count: 4 }), { exact: false })
    ).toBeTruthy();
    expect(
      within(item).getByText(t('recipes.ingredientCount', { count: 2 }), { exact: false })
    ).toBeTruthy();
    const single = within(list())
      .getByRole('link', { name: 'Porridge' })
      .closest('li') as HTMLElement;
    expect(within(single).getByText(t('recipes.oneIngredient'), { exact: false })).toBeTruthy();
  });

  it('links to a new recipe', async () => {
    await setup();

    expect(screen.getByRole('link', { name: t('recipes.new') }).getAttribute('href')).toBe(
      '/recipes/new'
    );
  });

  it('searches by name', async () => {
    const { user } = await setup();

    await user.type(screen.getByRole('searchbox', { name: t('recipes.search') }), 'porrige');

    expect(names()).toEqual(['Porridge']);
  });

  it('says when nothing matches, and when there are none', async () => {
    const { user } = await setup();
    await user.type(screen.getByRole('searchbox', { name: t('recipes.search') }), 'qqqq');
    expect(screen.getByText(t('recipes.noMatches', { query: 'qqqq' }))).toBeTruthy();
  });

  it('says when there are no recipes', async () => {
    await setup([]);
    expect(screen.getByText(t('recipes.empty'))).toBeTruthy();
  });

  it('shows hidden recipes, marked hidden, and shows one again', async () => {
    const { user, reply, writes } = await setup();
    reply(`PUT /catalogue/recipes/${gruel.id}`, stored);

    await user.click(screen.getByRole('checkbox', { name: t('recipes.showHidden') }));
    expect(names()).toEqual(['Gruel', 'Pancakes', 'Porridge']);
    const item = within(list()).getByRole('link', { name: 'Gruel' }).closest('li') as HTMLElement;
    expect(within(item).getByText(t('recipes.hidden'))).toBeTruthy();

    await user.click(
      within(item).getByRole('button', { name: t('recipes.showAgainLabel', { name: 'Gruel' }) })
    );

    expect(writes()).toHaveLength(1);
    expect(writes()[0]?.body).toMatchObject({ name: 'Gruel', deleted: false, version: 1 });
    expect(within(item).queryByText(t('recipes.hidden'))).toBeNull();
  });
});

describe('RecipeList, suitability', () => {
  const label = (need: DietaryNeed, suitability: Suitability) =>
    t('recipes.suitabilityBadge', {
      need: t(`dietaryNeeds.${need}`),
      suitability: t(`recipes.suitability.${suitability}`)
    });
  /** A symbol's text, leaving out its aria-hidden glyphs. */
  const spoken = (symbol: HTMLElement) => {
    const copy = symbol.cloneNode(true) as HTMLElement;
    for (const hidden of copy.querySelectorAll('[aria-hidden="true"]')) hidden.remove();
    return copy.textContent?.trim();
  };
  const symbols = (name: string) => {
    const item = within(list()).getByRole('link', { name }).closest('li') as HTMLElement;
    return [...item.querySelectorAll<HTMLElement>('[data-suitability]')];
  };

  it('shows each set need as a symbol, in DIETARY_NEEDS order, with its meaning as text', async () => {
    const lasagne = recipe('Lasagne', {
      suitability: { 'lactose-intolerant': 'unsuitable', vegetarian: 'adaptable' }
    });
    const salad = recipe('Salad', { suitability: { vegetarian: 'suits' } });
    await setup([lasagne, porridge, salad]);

    const lasagneSymbols = symbols('Lasagne');
    expect(lasagneSymbols.map((s) => [s.dataset.need, s.dataset.suitability])).toEqual([
      ['vegetarian', 'adaptable'],
      ['lactose-intolerant', 'unsuitable']
    ]);
    expect(lasagneSymbols.map(spoken)).toEqual([
      label('vegetarian', 'adaptable'),
      label('lactose-intolerant', 'unsuitable')
    ]);
    expect(lasagneSymbols.map((s) => s.title)).toEqual([
      label('vegetarian', 'adaptable'),
      label('lactose-intolerant', 'unsuitable')
    ]);
    expect(label('vegetarian', 'adaptable')).toBe('Vegetarian: adaptable');
    for (const s of lasagneSymbols) {
      expect(s.querySelector('svg')?.getAttribute('aria-hidden')).toBe('true');
    }
    const within0 = within(lasagneSymbols[0] as HTMLElement);
    expect(within0.getByText(label('vegetarian', 'adaptable'))).toBeTruthy();

    const [adaptable, unsuitable] = lasagneSymbols as [HTMLElement, HTMLElement];
    expect(adaptable.querySelector('.adaptable-mark')?.getAttribute('aria-hidden')).toBe('true');
    expect(adaptable.querySelector('.strike')).toBeNull();
    expect(unsuitable.querySelector('.strike')).not.toBeNull();
    expect(unsuitable.querySelector('.adaptable-mark')).toBeNull();

    const [suits] = symbols('Salad') as [HTMLElement];
    expect(suits.dataset.suitability).toBe('suits');
    expect(spoken(suits)).toBe(label('vegetarian', 'suits'));
    expect(suits.querySelector('.strike')).toBeNull();
    expect(suits.querySelector('.adaptable-mark')).toBeNull();

    expect(symbols('Porridge')).toEqual([]);
  });
});

describe('RecipeList, suitability filter', () => {
  const veggie = recipe('Veggie curry', { suitability: { vegetarian: 'suits' } });
  const lasagne = recipe('Lasagne', {
    suitability: { vegetarian: 'adaptable', 'lactose-intolerant': 'unsuitable' }
  });
  const steak = recipe('Steak', { suitability: { vegetarian: 'unsuitable' } });
  const toast = recipe('Toast');
  const salad = recipe('Salad', {
    suitability: { vegetarian: 'suits', 'lactose-intolerant': 'suits' }
  });
  const all = [veggie, lasagne, steak, toast, salad];

  const select = (need: DietaryNeed) =>
    screen.getByRole<HTMLSelectElement>('combobox', { name: t(`dietaryNeeds.${need}`) });
  const choose = async (
    user: ReturnType<typeof userEvent.setup>,
    need: DietaryNeed,
    option: 'any' | 'suits' | 'suitsOrAdaptable'
  ) => user.selectOptions(select(need), t(`recipes.filter.${option}`));

  it('offers a labelled select per need, in DIETARY_NEEDS order, with Any, Suits and Suits or adaptable', async () => {
    await setup(all);

    const selects = screen.getAllByRole<HTMLSelectElement>('combobox');
    expect(selects.map((s) => s.labels?.[0]?.textContent?.trim())).toEqual([
      t('dietaryNeeds.vegetarian'),
      t('dietaryNeeds.lactose-intolerant')
    ]);
    for (const s of selects) {
      expect([...s.options].map((o) => o.textContent?.trim())).toEqual([
        t('recipes.filter.any'),
        t('recipes.filter.suits'),
        t('recipes.filter.suitsOrAdaptable')
      ]);
      expect(s.selectedOptions[0]?.textContent?.trim()).toBe(t('recipes.filter.any'));
    }
  });

  it('Suits hides adaptable, unsuitable and not-set recipes', async () => {
    const { user } = await setup(all);
    await choose(user, 'vegetarian', 'suits');
    expect(names()).toEqual(['Salad', 'Veggie curry']);
  });

  it('Suits or adaptable keeps adaptable ones', async () => {
    const { user } = await setup(all);
    await choose(user, 'vegetarian', 'suitsOrAdaptable');
    expect(names()).toEqual(['Lasagne', 'Salad', 'Veggie curry']);
  });

  it('combines two needs', async () => {
    const { user } = await setup(all);
    await choose(user, 'vegetarian', 'suitsOrAdaptable');
    await choose(user, 'lactose-intolerant', 'suits');
    expect(names()).toEqual(['Salad']);
  });

  it('combines with the query', async () => {
    const { user } = await setup(all);
    await choose(user, 'vegetarian', 'suitsOrAdaptable');
    await user.type(screen.getByRole('searchbox', { name: t('recipes.search') }), 'curry');
    expect(names()).toEqual(['Veggie curry']);
  });

  it('Any shows everything again', async () => {
    const { user } = await setup(all);
    await choose(user, 'vegetarian', 'suits');
    await choose(user, 'vegetarian', 'any');
    expect(names()).toEqual(['Lasagne', 'Salad', 'Steak', 'Toast', 'Veggie curry']);
  });

  it('says the filter matches nothing without quoting an empty query', async () => {
    const { user } = await setup([lasagne, steak, toast]);
    await choose(user, 'vegetarian', 'suits');
    expect(screen.getByText(t('recipes.noFilterMatches'))).toBeTruthy();
    expect(screen.queryByText(t('recipes.noMatches', { query: '' }))).toBeNull();
  });

  it('names the query when the query and filter match nothing', async () => {
    const { user } = await setup(all);
    await choose(user, 'vegetarian', 'suits');
    await user.type(screen.getByRole('searchbox', { name: t('recipes.search') }), 'steak');
    expect(screen.getByText(t('recipes.noMatches', { query: 'steak' }))).toBeTruthy();
  });

  it('works from the keyboard', async () => {
    const { user } = await setup(all);
    // jsdom has no native select keys, so check Tab reaches each select in order.
    screen.getByRole('link', { name: t('recipes.new') }).focus();
    await user.tab();
    expect(document.activeElement).toBe(select('vegetarian'));
    await user.tab();
    expect(document.activeElement).toBe(select('lactose-intolerant'));
    await user.tab({ shift: true });
    await choose(user, 'vegetarian', 'suits');
    expect(select('vegetarian').value).toBe('suits');
    expect(names()).toEqual(['Salad', 'Veggie curry']);
  });
});

describe('RecipeList, tags', () => {
  const ribs = recipe('Ribs', {
    tags: ['BBQ', 'Dinner'],
    suitability: { vegetarian: 'unsuitable' }
  });
  const skewers = recipe('Veggie skewers', {
    tags: ['BBQ'],
    suitability: { vegetarian: 'suits' }
  });
  const stew = recipe('Stew', { tags: ['Dinner'] });
  const plain = recipe('Toast');
  const smoked = recipe('Smoked brisket', { tags: ['Smoker', 'BBQ'], deleted: true });
  const all = [ribs, skewers, stew, plain, smoked];

  const group = () => screen.getByRole('group', { name: t('recipes.tags.label') });
  const chip = (tag: string) => within(group()).getByRole('button', { name: tag });
  const chipNames = () =>
    within(group())
      .getAllByRole('button')
      .map((button) => button.textContent?.trim());

  it('shows each row’s tags', async () => {
    await setup(all);

    const item = within(list()).getByRole('link', { name: 'Ribs' }).closest('li') as HTMLElement;
    expect(within(item).getByText('BBQ')).toBeTruthy();
    expect(within(item).getByText('Dinner')).toBeTruthy();
  });

  it('offers a toggle chip per tag in use, sorted, hidden recipes’ only with Show hidden', async () => {
    const { user } = await setup(all);

    expect(chipNames()).toEqual(['BBQ', 'Dinner']);
    expect(chip('BBQ').getAttribute('aria-pressed')).toBe('false');
    await user.click(screen.getByRole('checkbox', { name: t('recipes.showHidden') }));
    expect(chipNames()).toEqual(['BBQ', 'Dinner', 'Smoker']);
  });

  it('presses a chip to filter, and again to stop', async () => {
    const { user } = await setup(all);

    await user.click(chip('Dinner'));
    expect(chip('Dinner').getAttribute('aria-pressed')).toBe('true');
    expect(names()).toEqual(['Ribs', 'Stew']);
    await user.click(chip('Dinner'));
    expect(chip('Dinner').getAttribute('aria-pressed')).toBe('false');
    expect(names()).toEqual(['Ribs', 'Stew', 'Toast', 'Veggie skewers']);
  });

  it('needs every tag chosen', async () => {
    const { user } = await setup(all);

    await user.click(chip('BBQ'));
    await user.click(chip('Dinner'));
    expect(names()).toEqual(['Ribs']);
  });

  it('combines with the query and the suitability selects', async () => {
    const { user } = await setup(all);

    await user.click(chip('BBQ'));
    expect(names()).toEqual(['Ribs', 'Veggie skewers']);
    await user.selectOptions(
      screen.getByRole('combobox', { name: t('dietaryNeeds.vegetarian') }),
      t('recipes.filter.suits')
    );
    expect(names()).toEqual(['Veggie skewers']);
    await user.type(screen.getByRole('searchbox', { name: t('recipes.search') }), 'ribs');
    expect(screen.getByText(t('recipes.noMatches', { query: 'ribs' }))).toBeTruthy();
  });

  it('works from the keyboard', async () => {
    const { user } = await setup(all);

    chip('BBQ').focus();
    await user.keyboard('{Enter}');
    expect(chip('BBQ').getAttribute('aria-pressed')).toBe('true');
    await user.tab();
    expect(document.activeElement).toBe(chip('Dinner'));
    await user.keyboard(' ');
    expect(names()).toEqual(['Ribs']);
  });

  it('stops filtering by a hidden recipe’s tag once Show hidden is off', async () => {
    const { user } = await setup(all);
    const showHidden = screen.getByRole('checkbox', { name: t('recipes.showHidden') });

    await user.click(showHidden);
    await user.click(chip('Smoker'));
    expect(names()).toEqual(['Smoked brisket']);
    await user.click(showHidden);
    expect(names()).toEqual(['Ribs', 'Stew', 'Toast', 'Veggie skewers']);
  });

  it('says the filters match nothing', async () => {
    const { user } = await setup(all);

    await user.click(chip('Dinner'));
    await user.selectOptions(
      screen.getByRole('combobox', { name: t('dietaryNeeds.vegetarian') }),
      t('recipes.filter.suits')
    );
    expect(screen.getByText(t('recipes.noFilterMatches'))).toBeTruthy();
  });

  it('finds a recipe by its tag', async () => {
    const { user } = await setup(all);

    await user.type(screen.getByRole('searchbox', { name: t('recipes.search') }), 'bbq');
    expect(names()).toEqual(expect.arrayContaining(['Ribs', 'Veggie skewers']));
    expect(names()).not.toContain('Stew');
  });

  it('has no chips row when no recipe has tags', async () => {
    await setup([plain]);

    expect(screen.queryByRole('group', { name: t('recipes.tags.label') })).toBeNull();
  });
});
