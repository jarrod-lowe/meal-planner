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
