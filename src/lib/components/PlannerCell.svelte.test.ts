import { render, screen } from '@testing-library/svelte';
import { flushSync } from 'svelte';
import { describe, expect, it } from 'vitest';
import type { Schemas } from '#lib/api/client.js';
import { t } from '#lib/i18n/en.js';
import { recipe } from '#lib/test/catalogue.js';
import { holidayId, meta } from '#lib/test/holiday.js';
import PlannerCell from './PlannerCell.svelte';
import {
  cookTarget,
  HELP_YOURSELF,
  Highlight,
  highlightContext,
  NO_COOK,
  personTarget
} from './highlight.svelte.js';
import type { Chip } from './planner-grid.js';

const NAMES = ['Ann', 'Bob', 'Cat', 'Dan', 'Eve', 'Fay', 'Gus', 'Hal', 'Ivy'];
const people: Schemas['Attendee'][] = NAMES.map((name, n) => ({
  id: `0190a0b0-0000-7000-8000-0000000000b${n}`,
  name,
  awayDates: [],
  dietaryNeeds: [],
  note: '',
  version: 1,
  ...meta
}));

function chip(count: number, overrides: Partial<Chip> = {}): Chip {
  const eaters = people.slice(0, count).map((attendee, index) => ({ attendee, index }));
  return {
    meal: {
      id: '0190a0b0-0000-7000-8000-0000000000c1',
      name: 'Dinner',
      slot: 'dinner',
      recipeId: null,
      mealtimes: [],
      version: 1,
      ...meta
    },
    mealtime: {
      id: '0190a0b0-0000-7000-8000-0000000001c1',
      at: '2027-01-01T18:30',
      attendeeIds: eaters.map(({ attendee }) => attendee.id),
      cookIds: [],
      helpYourself: false
    },
    servings: count,
    run: { index: 1, length: 1 },
    join: 'none',
    shortCount: 0,
    away: [],
    diet: [],
    eaters,
    cooks: [],
    helpYourself: false,
    ...overrides
  };
}

function setup(
  chipData: Chip,
  joined = false,
  recipes: ReadonlyMap<string, Schemas['Recipe']> = new Map()
) {
  render(PlannerCell, {
    holidayId,
    date: '2027-01-01',
    slot: 'dinner',
    chips: [chipData],
    recipes,
    joined
  });
}

const icons = () => screen.queryAllByRole('img');

describe('PlannerCell eaters', () => {
  it.each([false, true])(
    'shows an icon for each of 6 eaters, with no overflow (joined %s)',
    (joined) => {
      setup(chip(6), joined);

      expect(icons().map((icon) => icon.getAttribute('aria-label'))).toEqual(NAMES.slice(0, 6));
      expect(screen.queryByText(t('people.icon.overflowCount', { count: 1 }))).toBeNull();
      expect(screen.getByText(t('plan.servings', { count: 6 }))).toBeTruthy();
    }
  );

  it('shows 5 icons and a +4 for 9 eaters, naming the other 4', () => {
    setup(chip(9));

    const overflow = screen.getByRole('img', {
      name: t('people.icon.overflow', { names: 'Fay, Gus, Hal, Ivy' })
    });
    expect(overflow.textContent?.trim()).toBe('+4');
    expect(
      icons()
        .filter((icon) => icon !== overflow)
        .map((icon) => icon.getAttribute('aria-label'))
    ).toEqual(NAMES.slice(0, 5));
    expect(screen.getByText(t('plan.servings', { count: 9 }))).toBeTruthy();
  });

  it('names the eaters in the chip’s link, before the count', () => {
    setup(chip(2));

    expect(
      screen.getByRole('link', {
        name: `Dinner, ${t('plan.noRecipe')}, Ann, Bob, ${t('plan.servings', { count: 2 })}`
      })
    ).toBeTruthy();
  });

  it('shows no icons with no eaters', () => {
    setup(chip(0));

    expect(icons()).toEqual([]);
    expect(screen.getByText(t('plan.servings', { count: 0 }))).toBeTruthy();
  });

  it('keeps the away mark as text', () => {
    const [, bob] = people;
    if (!bob) throw new Error('no people');
    setup(chip(2, { away: [bob] }));

    expect(screen.getByText(t('plan.away', { names: 'Bob' }))).toBeTruthy();
  });
});

describe('PlannerCell diet badges', () => {
  const lasagne = recipe('Lasagne');
  const recipes = new Map([[lasagne.id, lasagne]]);
  const [ann, bob, cat] = people;
  if (!ann || !bob || !cat) throw new Error('no people');
  const unsuitable = 'Ann (vegetarian): Lasagne doesn’t suit';
  const adaptable = 'Bob (lactose intolerant): Lasagne is adaptable, see notes';
  const diet = [
    { attendee: ann, need: 'vegetarian' as const, suitability: 'unsuitable' as const },
    { attendee: bob, need: 'lactose-intolerant' as const, suitability: 'adaptable' as const }
  ];
  /** A chip for Lasagne, eaten by Ann, Bob and Cat. */
  const lasagneChip = (overrides: Partial<Chip> = {}) => {
    const base = chip(3);
    return chip(3, { meal: { ...base.meal, recipeId: lasagne.id }, ...overrides });
  };
  const badge = (name: string) =>
    screen
      .getByRole('img', { name })
      .querySelector('.diet-badge')
      ?.getAttribute('data-suitability');

  it('badges the icons of eaters with notes, named by the notes, with no diet text', () => {
    setup(lasagneChip({ diet }), false, recipes);

    expect(badge(unsuitable)).toBe('unsuitable');
    expect(badge(adaptable)).toBe('adaptable');
    expect(screen.getByRole('img', { name: 'Cat' }).querySelector('.diet-badge')).toBeNull();
    expect(screen.queryByText(/doesn’t suit|adaptable/u)).toBeNull();
  });

  it('keeps each note’s text in the chip link’s name', () => {
    setup(lasagneChip({ diet }), false, recipes);

    expect(
      screen.getByRole('link', {
        name: `Dinner, Lasagne, ${unsuitable}, ${adaptable}, Cat, ${t('plan.servings', { count: 3 })}`
      })
    ).toBeTruthy();
  });

  it('badges a nameless chip’s icons with its recipe’s name', () => {
    const base = lasagneChip({ diet });
    setup({ ...base, meal: { ...base.meal, name: '' } }, false, recipes);

    expect(badge(unsuitable)).toBe('unsuitable');
  });

  it('badges a continued chip’s icons with its recipe’s name', () => {
    const base = lasagneChip({ diet });
    setup({ ...base, meal: { ...base.meal, name: '' }, join: 'end' }, true, recipes);

    expect(badge(unsuitable)).toBe('unsuitable');
  });

  it('leaves a chip without notes unchanged', () => {
    setup(lasagneChip(), false, recipes);

    expect(document.querySelector('.diet-badge')).toBeNull();
    expect(
      screen.getByRole('link', {
        name: `Dinner, Lasagne, Ann, Bob, Cat, ${t('plan.servings', { count: 3 })}`
      })
    ).toBeTruthy();
  });
});

describe('PlannerCell highlight', () => {
  /** A chip eaten by the people at these indexes. */
  function chipOf(id: string, who: readonly number[]): Chip {
    const eaters = who.flatMap((index) => {
      const attendee = people[index];
      return attendee ? [{ attendee, index }] : [];
    });
    return chip(0, {
      meal: { ...chip(0).meal, id: `0190a0b0-0000-7000-8000-0000000000${id}`, name: id },
      mealtime: {
        id: `0190a0b0-0000-7000-8000-0000000001${id}`,
        at: '2027-01-01T18:30',
        attendeeIds: eaters.map(({ attendee }) => attendee.id),
        cookIds: [],
        helpYourself: false
      },
      servings: eaters.length,
      eaters
    });
  }

  function setupHighlight(chips: Chip[]) {
    const highlight = new Highlight();
    render(PlannerCell, {
      props: { holidayId, date: '2027-01-01', slot: 'dinner', chips, recipes: new Map() },
      context: highlightContext(highlight)
    });
    return highlight;
  }

  const faded = () =>
    screen
      .getAllByRole('link')
      .filter((link) => link.classList.contains('faded'))
      .map((link) => link.querySelector('.name')?.textContent?.trim());

  it('fades no chip while no one is highlighted', () => {
    setupHighlight([chipOf('d1', [0, 1]), chipOf('d2', [2])]);

    expect(faded()).toEqual([]);
  });

  it('fades the chips the highlighted attendee isn’t eating at, and not theirs', () => {
    const highlight = setupHighlight([chipOf('d1', [0, 1]), chipOf('d2', [2]), chipOf('d3', [])]);

    highlight.select(personTarget(people[1]?.id ?? ''));
    flushSync();
    expect(faded()).toEqual(['d2', 'd3']);

    highlight.clearSelection();
    flushSync();
    expect(faded()).toEqual([]);
  });

  it('doesn’t fade a chip with the highlighted attendee in its +N', () => {
    const highlight = setupHighlight([
      chipOf('d1', [0, 1, 2, 3, 4, 5, 6, 7, 8]),
      chipOf('d2', [0])
    ]);

    highlight.select(personTarget(people[8]?.id ?? ''));
    flushSync();
    expect(faded()).toEqual(['d2']);
  });

  /** A chip eaten by the people at `who`, cooked by those at `cooks`, maybe help yourself. */
  function cooked(
    id: string,
    who: readonly number[],
    cooks: readonly number[],
    helpYourself = false
  ) {
    const base = chipOf(id, who);
    const cookers = cooks.flatMap((index) => {
      const attendee = people[index];
      return attendee ? [{ attendee, index }] : [];
    });
    return {
      ...base,
      mealtime: {
        ...base.mealtime,
        cookIds: cookers.map(({ attendee }) => attendee.id),
        helpYourself
      },
      cooks: cookers,
      helpYourself
    };
  }

  const ringed = () => [...document.querySelectorAll('.highlighted')];

  it('fades the chips a cook isn’t cooking, even ones they eat at, and not theirs', () => {
    const highlight = setupHighlight([
      cooked('d1', [0, 1], [1]),
      cooked('d2', [1], [0]),
      cooked('d3', [], [1, 2]),
      cooked('d4', [1], [], true)
    ]);

    highlight.select(cookTarget(people[1]?.id ?? ''));
    flushSync();
    expect(faded()).toEqual(['d2', 'd4']);
    expect(ringed()).toEqual([]);
  });

  it('fades the chips that aren’t help yourself while help yourself is highlighted', () => {
    const highlight = setupHighlight([
      cooked('d1', [0, 1], [1]),
      cooked('d2', [1], [], true),
      cooked('d3', [0], [0], true),
      cooked('d4', [2], [])
    ]);

    highlight.select(HELP_YOURSELF);
    flushSync();
    expect(faded()).toEqual(['d1', 'd4']);
    expect(ringed()).toEqual([]);
  });

  it('fades the chips with a cook or help yourself while no cook is highlighted', () => {
    // plannerGrid leaves deleted cooks out, so d3, whose only cook was deleted, has none.
    const base = cooked('d3', [0], []);
    const highlight = setupHighlight([
      cooked('d1', [0, 1], [1]),
      cooked('d2', [1], [], true),
      { ...base, mealtime: { ...base.mealtime, cookIds: ['gone'] } },
      cooked('d4', [], []),
      cooked('d5', [2], [0], true)
    ]);

    highlight.select(NO_COOK);
    flushSync();
    expect(faded()).toEqual(['d1', 'd2', 'd5']);
    expect(ringed()).toEqual([]);
  });

  it('rings the eater icon of a highlighted person, but not of a highlighted cook', () => {
    const highlight = setupHighlight([cooked('d1', [0, 1], [1])]);

    highlight.select(personTarget(people[1]?.id ?? ''));
    flushSync();
    expect(ringed().map((icon) => icon.getAttribute('aria-label'))).toEqual(['Bob']);

    highlight.select(cookTarget(people[1]?.id ?? ''));
    flushSync();
    expect(ringed()).toEqual([]);
  });
});

describe('PlannerCell cooks', () => {
  const cook = (n: number) => ({ attendee: people[n] as Schemas['Attendee'], index: n });

  it('says who’s cooking in text, after the servings, in the chip’s link', () => {
    setup(chip(2, { cooks: [cook(0), cook(2)] }));

    expect(screen.getByText(t('cooks.label', { names: 'Ann, Cat' }))).toBeTruthy();
    expect(
      screen.getByRole('link', {
        name: `Dinner, ${t('plan.noRecipe')}, Ann, Bob, ${t('plan.servings', { count: 2 })}, ${t('cooks.label', { names: 'Ann, Cat' })}`
      })
    ).toBeTruthy();
  });

  it('shows a cook who isn’t eating without an icon, and without changing the servings', () => {
    setup(chip(1, { cooks: [cook(2)] }));

    expect(screen.getByText('Cooking: Cat')).toBeTruthy();
    // Only the eater's icon: the cook line is text only.
    expect(icons().map((icon) => icon.getAttribute('aria-label'))).toEqual(['Ann']);
    expect(document.querySelector('.help-yourself-icon')).toBeNull();
    expect(screen.getByText(t('plan.servings', { count: 1 }))).toBeTruthy();
  });

  it('shows nothing about cooks with none', () => {
    setup(chip(2));

    expect(screen.queryByText(/^Cooking:/)).toBeNull();
    expect(screen.queryByText(t('cooks.helpYourself'))).toBeNull();
  });

  it('says help yourself alone, in text only', () => {
    setup(chip(2, { helpYourself: true }));

    expect(screen.getByText('Help yourself')).toBeTruthy();
    expect(document.querySelector('.help-yourself-icon')).toBeNull();
  });

  it('says cooks and help yourself together', () => {
    setup(chip(2, { cooks: [cook(0)], helpYourself: true }));

    expect(screen.getByText('Cooking: Ann, help yourself')).toBeTruthy();
  });

  it('says help yourself when its only cooks were deleted', () => {
    // plannerGrid leaves deleted cooks out, so the chip has none.
    const data = chip(2, { helpYourself: true });
    setup({ ...data, mealtime: { ...data.mealtime, cookIds: ['gone'], helpYourself: true } });

    expect(screen.getByText('Help yourself')).toBeTruthy();
    expect(screen.queryByText(/^Cooking:/)).toBeNull();
  });
});

describe('PlannerCell wide', () => {
  const cell = () => document.querySelector('.cell');

  it('is marked wide when wide', () => {
    render(PlannerCell, {
      holidayId,
      date: '2027-01-01',
      slot: 'dinner',
      chips: [chip(2)],
      recipes: new Map(),
      joined: true,
      wide: true
    });

    expect(cell()?.classList.contains('wide')).toBe(true);
  });

  it('is not marked wide by default', () => {
    setup(chip(2), true);

    expect(cell()?.classList.contains('wide')).toBe(false);
  });
});
