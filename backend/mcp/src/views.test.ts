import { describe, expect, it } from 'vitest';
import { plan as runEngine } from '#lib/engine/index.js';
import { engineCatalogue, engineFacts } from '#lib/engine/inputs.js';
import { factsBuilder } from '#lib/engine/test/facts-builder.js';
import { compactMealView, mealView, tripView } from './views.js';

describe('mealView', () => {
  it('renders one meal as get_meals shows it: label, recipe, mealtimes by time, eaters and diet notes', () => {
    const b = factsBuilder();
    const [ann, bob] = b.attendees('Ann', 'Bob');
    const mince = b.ingredient('Mince', 'g', 'meat-fish');
    const bolognese = b.recipe('Bolognese', 4, [[mince, 500]], {
      suitability: { vegetarian: 'unsuitable' }
    });
    const meal = b.meal({
      slot: 'dinner',
      name: '',
      ats: ['2027-01-01T18:30', '2027-01-02T18:30'],
      recipe: bolognese,
      eaters: [bob, ann]
    });
    meal.mealtimes.reverse();
    const built = b.build();
    built.facts.attendees = built.facts.attendees.map((attendee) =>
      attendee.id === ann
        ? {
            ...attendee,
            dietaryNeeds: ['vegetarian'],
            awayDates: [{ from: '2027-01-02', to: '2027-01-02' }]
          }
        : attendee
    );
    const recipes = new Map(built.catalogue.recipes.map((recipe) => [recipe.id, recipe]));
    const [first, second] = [...meal.mealtimes].reverse();

    expect(mealView(meal, built.facts.attendees, recipes)).toEqual({
      id: meal.id,
      label: 'Bolognese',
      slot: 'dinner',
      recipe: 'Bolognese',
      mealtimes: [
        {
          id: first?.id,
          at: '2027-01-01T18:30',
          label: 'Bolognese · Dinner, Fri 1 Jan',
          eating: 2,
          attendees: [
            { id: ann, name: 'Ann', dietaryNeeds: ['vegetarian'] },
            { id: bob, name: 'Bob' }
          ],
          dietNotes: [
            { attendeeId: ann, name: 'Ann', need: 'vegetarian', suitability: 'unsuitable' }
          ]
        },
        {
          id: second?.id,
          at: '2027-01-02T18:30',
          label: 'Bolognese · Dinner, Sat 2 Jan',
          eating: 2,
          attendees: [
            { id: ann, name: 'Ann', dietaryNeeds: ['vegetarian'], away: true },
            { id: bob, name: 'Bob' }
          ],
          dietNotes: [
            { attendeeId: ann, name: 'Ann', need: 'vegetarian', suitability: 'unsuitable' }
          ]
        }
      ]
    });
  });

  it('gives a meal with no recipe a null recipe and its slot as its label', () => {
    const b = factsBuilder();
    const meal = b.meal({ slot: 'lunch', name: '', at: '2027-01-02T12:00' });
    const built = b.build();
    expect(mealView(meal, built.facts.attendees, new Map())).toMatchObject({
      label: 'Lunch',
      recipe: null,
      mealtimes: [{ eating: 0, attendees: [] }]
    });
  });

  it('flags a hidden recipe with recipeHidden, in the full and compact views', () => {
    const b = factsBuilder();
    const flour = b.ingredient('Flour', 'g', 'pantry');
    const pancakes = b.recipe('Pancakes', 4, [[flour, 200]]);
    const meal = b.meal({ slot: 'breakfast', name: '', at: '2027-01-02T08:00', recipe: pancakes });
    const built = b.build();
    const recipes = new Map(
      built.catalogue.recipes.map((recipe) => [recipe.id, { ...recipe, deleted: true }])
    );
    expect(mealView(meal, built.facts.attendees, recipes)).toMatchObject({
      recipe: 'Pancakes',
      recipeHidden: true
    });
    expect(compactMealView(meal, built.facts.attendees, recipes)).toMatchObject({
      recipe: 'Pancakes',
      recipeHidden: true
    });
  });
});

describe('cooks and help yourself', () => {
  /** Ann, Bob and Cat; a two-day dinner eaten by Ann only, with `cooks` and `helpYourself`. */
  function cooking(cooks: (ids: string[]) => string[], helpYourself = false) {
    const b = factsBuilder();
    const ids = b.attendees('Ann', 'Bob', 'Cat');
    const gone = b.id();
    const meal = b.meal({
      slot: 'dinner',
      name: 'Tea',
      ats: ['2027-01-01T18:30', '2027-01-02T18:30'],
      eaters: [ids[0] ?? ''],
      cooks: cooks([...ids, gone]),
      helpYourself
    });
    const built = b.build();
    const [ann, bob, cat] = ids;
    // Cat is away on the 2nd.
    built.facts.attendees = built.facts.attendees.map((attendee) =>
      attendee.id === cat
        ? { ...attendee, awayDates: [{ from: '2027-01-02', to: '2027-01-02' }] }
        : attendee
    );
    return { meal, attendees: built.facts.attendees, ann, bob, cat };
  }

  it('gives each mealtime’s cooks, in attendee order, with away when away that day, and leaves out dangling IDs', () => {
    const { meal, attendees, ann, bob, cat } = cooking(([, bob, cat, gone]) => [
      gone ?? '',
      cat ?? '',
      bob ?? ''
    ]);
    const view = mealView(meal, attendees, new Map());
    expect(view.mealtimes.map((each) => each.cooks)).toEqual([
      [
        { id: bob, name: 'Bob' },
        { id: cat, name: 'Cat' }
      ],
      [
        { id: bob, name: 'Bob' },
        { id: cat, name: 'Cat', away: true }
      ]
    ]);
    // A cook who isn't eating isn't counted as an eater.
    expect(view.mealtimes[0]).toMatchObject({ eating: 1, attendees: [{ id: ann, name: 'Ann' }] });
    expect(view.mealtimes[0]).not.toHaveProperty('helpYourself');
  });

  it('leaves cooks out when there are none, or only dangling ones', () => {
    for (const pick of [() => [], (ids: string[]) => [ids[3] ?? '']]) {
      const { meal, attendees } = cooking(pick);
      for (const view of [mealView, compactMealView]) {
        for (const mealtime of view(meal, attendees, new Map()).mealtimes) {
          expect(mealtime).not.toHaveProperty('cooks');
          expect(mealtime).not.toHaveProperty('helpYourself');
        }
      }
    }
  });

  it('gives helpYourself: true when set, with or without cooks, full and compact', () => {
    const alone = cooking(() => [], true);
    const withCook = cooking(([ann]) => [ann ?? ''], true);
    expect(mealView(alone.meal, alone.attendees, new Map()).mealtimes[0]).toMatchObject({
      helpYourself: true
    });
    expect(mealView(alone.meal, alone.attendees, new Map()).mealtimes[0]).not.toHaveProperty(
      'cooks'
    );
    expect(compactMealView(alone.meal, alone.attendees, new Map()).mealtimes[0]).toMatchObject({
      helpYourself: true
    });
    expect(mealView(withCook.meal, withCook.attendees, new Map()).mealtimes[0]).toMatchObject({
      helpYourself: true,
      cooks: [{ id: withCook.ann, name: 'Ann' }]
    });
  });

  it('compact keeps cooks as names only', () => {
    const { meal, attendees } = cooking(([, bob, cat]) => [cat ?? '', bob ?? ''], true);
    expect(compactMealView(meal, attendees, new Map()).mealtimes).toEqual([
      expect.objectContaining({ cooks: ['Bob', 'Cat'], helpYourself: true }),
      expect.objectContaining({ cooks: ['Bob', 'Cat'], helpYourself: true })
    ]);
  });
});

describe('tripView', () => {
  it('renders one trip as get_trips shows it: sections, status, notFinished and item count', () => {
    const b = factsBuilder();
    const [ann] = b.attendees('Ann');
    const mince = b.ingredient('Mince', 'g', 'meat-fish');
    const bolognese = b.recipe('Bolognese', 4, [[mince, 500]]);
    b.meal({ slot: 'dinner', at: '2027-01-01T18:30', recipe: bolognese, eaters: [ann] });
    const trip = b.trip('Big shop', '2027-01-01T10:00');
    const dairy = b.trip('Corner dairy', '2027-01-02T09:00', ['dairy']);
    const built = b.build();
    const plan = runEngine(
      engineFacts({ ...built.facts, members: [] }),
      engineCatalogue(built.catalogue),
      '2027-01-01T20:00'
    );

    expect(tripView(trip, plan)).toEqual({
      id: trip.id,
      name: 'Big shop',
      at: '2027-01-01T10:00',
      sections: 'All sections',
      status: 'planned',
      notFinished: true,
      items: 1
    });
    expect(tripView(dairy, plan)).toMatchObject({
      sections: 'Dairy',
      notFinished: false,
      items: 0
    });
  });
});
