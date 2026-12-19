import { describe, expect, it } from 'vitest';
import type { Schemas } from '#lib/api/client.js';
import type { Batch, BatchTake, ShoppingListLine } from '#lib/engine/index.js';
import { t } from '#lib/i18n/en.js';
import { SHOP_SECTIONS } from '#lib/model/sections.js';
import { ingredient, meta } from '#lib/test/catalogue.js';
import type { LaterNeed } from './later-needs.js';
import {
  arrangeRows,
  hasSomethingToBuy,
  listSizeText,
  nameInitials,
  nameParts,
  offeredLetters,
  shoppingListGroups,
  shoppingListText,
  tripSectionsText
} from './shopping-list.js';

const line = (ingredientId: string, listQuantity: number): ShoppingListLine => ({
  ingredientId,
  listQuantity,
  recordedQuantity: 0
});

const names = (groups: ReturnType<typeof shoppingListGroups>) =>
  groups.map((group) => [
    group.section,
    group.lines.map((row) => `${row.ingredient.name} · ${row.ingredient.unit}`)
  ]);

describe('shoppingListGroups', () => {
  it('groups lines in SHOP_SECTIONS order, leaving out empty sections', () => {
    const milk = ingredient('Milk', 'l', { shopSection: 'dairy' });
    const apples = ingredient('Apples', 'each', { shopSection: 'produce' });
    const beans = ingredient('Beans', 'can', { shopSection: 'pantry' });
    const peas = ingredient('Peas', 'g', { shopSection: 'frozen' });
    const hummus = ingredient('Hummus', 'tub', { shopSection: 'chilled' });
    const lollies = ingredient('Lollies', 'bag', { shopSection: 'corner-shop' });

    const groups = shoppingListGroups(
      [
        line(beans.id, 4),
        line(hummus.id, 1),
        line(milk.id, 2),
        line(peas.id, 500),
        line(apples.id, 6),
        line(lollies.id, 1)
      ],
      [milk, apples, beans, peas, hummus, lollies]
    );

    expect(names(groups)).toEqual([
      ['produce', ['Apples · each']],
      ['dairy', ['Milk · l']],
      ['chilled', ['Hummus · tub']],
      ['frozen', ['Peas · g']],
      ['pantry', ['Beans · can']],
      ['corner-shop', ['Lollies · bag']]
    ]);
  });

  it('sorts by name, then unit, then ID, so same-named ingredients sit side by side', () => {
    const cerealKg = ingredient('Cereal', 'kg');
    const cerealBox = ingredient('Cereal', 'box');
    const beans = ingredient('Beans', 'can');
    const rice = ingredient('rice', 'kg');
    const twinA = ingredient('Pasta', 'g', { id: '0190a0b0-0000-7000-8000-0000000009a2' });
    const twinB = ingredient('Pasta', 'g', { id: '0190a0b0-0000-7000-8000-0000000009a1' });

    const groups = shoppingListGroups(
      [cerealKg, rice, twinA, beans, cerealBox, twinB].map((item) => line(item.id, 1)),
      [cerealKg, cerealBox, beans, rice, twinA, twinB]
    );

    expect(names(groups)).toEqual([
      [
        'pantry',
        ['Beans · can', 'Cereal · box', 'Cereal · kg', 'Pasta · g', 'Pasta · g', 'rice · kg']
      ]
    ]);
    expect(groups[0]?.lines.slice(3, 5).map((row) => row.ingredient.id)).toEqual([
      twinB.id,
      twinA.id
    ]);
  });

  it('gives each line its quantity in the display format, with its unit', () => {
    const flour = ingredient('Flour', 'kg');
    const eggs = ingredient('Eggs', 'each', { shopSection: 'dairy' });

    const groups = shoppingListGroups([line(flour.id, 1 / 3), line(eggs.id, 12)], [flour, eggs]);

    expect(groups.flatMap((group) => group.lines.map((row) => row.quantity))).toEqual([
      '12 each',
      '0.33 kg'
    ]);
  });

  it('leaves out lines whose ingredient the catalogue no longer has', () => {
    const beans = ingredient('Beans', 'can');

    expect(names(shoppingListGroups([line('gone', 2), line(beans.id, 1)], [beans]))).toEqual([
      ['pantry', ['Beans · can']]
    ]);
  });

  it('is empty with no lines', () => {
    expect(shoppingListGroups([], [])).toEqual([]);
  });
});

describe('tripSectionsText', () => {
  it('says "All sections" when the trip covers every section', () => {
    expect(tripSectionsText([...SHOP_SECTIONS].reverse())).toBe(t('trip.allSections'));
  });

  it('names the sections in SHOP_SECTIONS order', () => {
    expect(tripSectionsText(['dairy', 'bakery'])).toBe('Bakery, Dairy');
  });
});

describe('listSizeText', () => {
  it('counts the lines', () => {
    expect(listSizeText(4)).toBe('4 items');
  });

  it('says "1 item" for one line', () => {
    expect(listSizeText(1)).toBe('1 item');
  });

  it('says "Nothing to buy" with no lines', () => {
    expect(listSizeText(0)).toBe('Nothing to buy');
  });
});

describe('shoppingListGroups, recorded state', () => {
  const tripId = '0190a0b0-0000-7000-8000-0000000000b1';
  const otherTrip = '0190a0b0-0000-7000-8000-0000000000b2';
  const beans = ingredient('Beans', 'can');
  const milk = ingredient('Milk', 'l', { shopSection: 'dairy' });

  const got = (
    listQuantity: number,
    recordedQuantity: number,
    id = beans.id
  ): ShoppingListLine => ({
    ingredientId: id,
    listQuantity,
    recordedQuantity
  });

  const purchase = (
    id: string,
    quantity: number,
    overrides: Partial<Schemas['Purchase']> = {}
  ): Schemas['Purchase'] => ({
    id,
    kind: 'purchase',
    tripId,
    ingredientId: beans.id,
    quantity,
    version: 1,
    ...meta,
    ...overrides
  });

  const only = (
    lines: ShoppingListLine[],
    options: Parameters<typeof shoppingListGroups>[2] = { tripId, status: 'planned' }
  ) => {
    const row = shoppingListGroups(lines, [beans, milk], options)[0]?.lines[0];
    if (!row) throw new Error('no row');
    return row;
  };

  it('leaves a line with nothing recorded unrecorded, with no text', () => {
    const row = only([got(4, 0)]);

    expect(row.state).toBe('unrecorded');
    expect(row.text).toBeNull();
    expect(row.quantity).toBe('4 can');
  });

  it('says "Got 4 can" for a line got in full, or more', () => {
    expect([only([got(4, 4)]).state, only([got(4, 4)]).text]).toEqual(['got', 'Got 4 can']);
    expect(only([got(4, 5)]).text).toBe('Got 5 can');
  });

  it('says "Got 2 of 4 can" for a line got short', () => {
    const row = only([got(4, 2)]);

    expect(row.state).toBe('short');
    expect(row.text).toBe('Got 2 of 4 can');
  });

  it('gives a short line what’s left and "Got 1 can already", keeping its text', () => {
    const row = only([got(2, 1)]);

    expect([row.left, row.alreadyText, row.text]).toEqual([
      '1 can',
      'Got 1 can already',
      'Got 1 of 2 can'
    ]);
  });

  it('gives a short line’s amounts in the display format', () => {
    const row = only([got(2.88, 2.5)]);

    expect([row.left, row.alreadyText]).toEqual(['0.38 can', 'Got 2.5 can already']);
  });

  it('gives unrecorded, got, extra and not-bought lines no left or already text', () => {
    const rows = [
      only([got(4, 0)]),
      only([got(4, 4)]),
      only([got(0, 1)]),
      only([got(4, 0)], { tripId, status: 'done' })
    ];

    expect(rows.map((row) => [row.state, row.left, row.alreadyText])).toEqual([
      ['unrecorded', null, null],
      ['got', null, null],
      ['extra', null, null],
      ['notBought', null, null]
    ]);
  });

  it('says "Got 1 can, not on the list" for an extra purchase', () => {
    const row = only([got(0, 1)]);

    expect(row.state).toBe('extra');
    expect(row.text).toBe('Got 1 can, not on the list');
  });

  it('says "Not bought" for a line with nothing recorded on a done trip', () => {
    const row = only([got(4, 0)], { tripId, status: 'done' });

    expect(row.state).toBe('notBought');
    expect(row.text).toBe('Not bought');
    expect(only([got(4, 2)], { tripId, status: 'done' }).text).toBe('Got 2 of 4 can');
  });

  it('gives quantities in the display format', () => {
    expect(only([got(1 / 3, 0.25)]).text).toBe('Got 0.25 of 0.33 can');
    expect(only([got(1 / 3, 1 / 3)]).text).toBe('Got 0.33 can');
  });

  it('counts a line got to within EPSILON as got in full', () => {
    expect(only([got(1, 1 - 1e-12)]).state).toBe('got');
  });

  it('gives each row its own purchases on this trip, in creation order', () => {
    const second = purchase('0190a0b0-0000-7000-8000-0000000000f2', 1);
    const first = purchase('0190a0b0-0000-7000-8000-0000000000f1', 2);
    const elsewhere = purchase('0190a0b0-0000-7000-8000-0000000000f3', 1, { tripId: otherTrip });
    const ofMilk = purchase('0190a0b0-0000-7000-8000-0000000000f4', 1, { ingredientId: milk.id });
    const manual: Schemas['ManualStockChange'] = {
      id: '0190a0b0-0000-7000-8000-0000000000f5',
      kind: 'add',
      ingredientId: beans.id,
      quantity: 1,
      at: '2026-12-26T08:00',
      version: 1,
      ...meta
    };

    const row = only([got(4, 3)], {
      tripId,
      status: 'planned',
      stockChanges: [second, manual, elsewhere, first, ofMilk]
    });

    expect(row.purchases.map((item) => item.id)).toEqual([first.id, second.id]);
  });

  it('puts an extra purchase’s row in its own section', () => {
    const groups = shoppingListGroups([got(4, 0), got(0, 1, milk.id)], [beans, milk], {
      tripId,
      status: 'planned'
    });

    expect(groups.map((group) => [group.section, group.lines.map((row) => row.state)])).toEqual([
      ['dairy', ['extra']],
      ['pantry', ['unrecorded']]
    ]);
  });

  it('has no purchases without the stock changes', () => {
    expect(only([got(4, 4)]).purchases).toEqual([]);
  });

  const marked = (listQuantity: number, recordedQuantity: number): ShoppingListLine => ({
    ...got(listQuantity, recordedQuantity),
    notGetting: true
  });

  it.each(['planned', 'done'] as const)(
    'says "Not getting" for a marked line with nothing recorded, on a %s trip',
    (status) => {
      const row = only([marked(2, 0)], { tripId, status });

      expect([row.state, row.text, row.left, row.alreadyText]).toEqual([
        'notGetting',
        'Not getting',
        null,
        null
      ]);
    }
  );

  it.each(['planned', 'done'] as const)(
    'says "Got 1 of 2 can · not getting the rest" for a marked line got in part, on a %s trip',
    (status) => {
      const row = only([marked(2, 1)], { tripId, status });

      expect([row.state, row.text, row.left, row.alreadyText]).toEqual([
        'notGetting',
        'Got 1 of 2 can · not getting the rest',
        null,
        null
      ]);
    }
  );

  it('leaves a marked line got in full got, and a marked extra purchase extra', () => {
    expect([only([marked(2, 2)]).state, only([marked(2, 2)]).text]).toEqual(['got', 'Got 2 can']);
    expect(only([marked(0, 1)]).state).toBe('extra');
  });

  it('gives a marked line’s amounts in the display format', () => {
    expect(only([marked(1 / 3, 0.25)]).text).toBe('Got 0.25 of 0.33 can · not getting the rest');
  });
});

describe('shoppingListText', () => {
  const tripId = '0190a0b0-0000-7000-8000-0000000000c1';
  const trip = { name: 'Shopping trip', at: '2027-01-02T10:00' };
  const milk = ingredient('Milk', 'l', { shopSection: 'dairy' });
  const cheddar = ingredient('Cheddar', 'kg', { shopSection: 'dairy' });
  const carrots = ingredient('Carrots', 'kg', { shopSection: 'produce' });
  const chickpeas = ingredient('Chickpeas', 'can', { shopSection: 'pantry' });
  const lollies = ingredient('Lollies', 'bag', { shopSection: 'corner-shop' });
  const catalogue = [milk, cheddar, carrots, chickpeas, lollies];

  const recorded = (
    item: Schemas['Ingredient'],
    listQuantity: number,
    recordedQuantity = 0
  ): ShoppingListLine => ({ ingredientId: item.id, listQuantity, recordedQuantity });

  const groupsOf = (lines: ShoppingListLine[], status: Schemas['TripStatus'] = 'planned') =>
    shoppingListGroups(lines, catalogue, { tripId, status });

  it('starts with the trip’s name and time, then a blank line', () => {
    const text = shoppingListText(trip, groupsOf([recorded(milk, 2)]));

    expect(text.split('\n').slice(0, 2)).toEqual(['Shopping trip · Sat 2 Jan 10:00', '']);
  });

  it('gives each section its display name, in list order, with lines in list order', () => {
    const text = shoppingListText(
      trip,
      groupsOf([recorded(milk, 2), recorded(carrots, 1), recorded(cheddar, 0.5)])
    );

    expect(text).toBe(
      [
        'Shopping trip · Sat 2 Jan 10:00',
        '',
        'Produce',
        '- Carrots, 1 kg',
        '',
        'Dairy',
        '- Cheddar, 0.5 kg',
        '- Milk, 2 l'
      ].join('\n')
    );
  });

  it('gives an unrecorded line its list quantity in the display format', () => {
    expect(shoppingListText(trip, groupsOf([recorded(milk, 1 / 3)]))).toContain('- Milk, 0.33 l');
  });

  it('gives a short line what’s left to buy', () => {
    expect(shoppingListText(trip, groupsOf([recorded(chickpeas, 4, 2)]))).toContain(
      '- Chickpeas, 2 can'
    );
  });

  it('leaves out got and extra lines, and sections with nothing left', () => {
    const text = shoppingListText(
      trip,
      groupsOf([
        recorded(milk, 2, 2),
        recorded(cheddar, 0, 1),
        recorded(carrots, 1),
        recorded(lollies, 1, 3)
      ])
    );

    expect(text).toBe(
      ['Shopping trip · Sat 2 Jan 10:00', '', 'Produce', '- Carrots, 1 kg'].join('\n')
    );
  });

  it('leaves out lines not bought on a done trip', () => {
    const text = shoppingListText(
      trip,
      groupsOf([recorded(milk, 2), recorded(chickpeas, 4, 2)], 'done')
    );

    expect(text).not.toContain('Milk');
    expect(text).toContain('- Chickpeas, 2 can');
  });

  it('leaves out lines marked not getting, got in part or not at all', () => {
    const text = shoppingListText(
      trip,
      groupsOf([
        { ...recorded(milk, 2), notGetting: true },
        { ...recorded(chickpeas, 4, 2), notGetting: true },
        recorded(carrots, 1)
      ])
    );

    expect(text).toBe(
      ['Shopping trip · Sat 2 Jan 10:00', '', 'Produce', '- Carrots, 1 kg'].join('\n')
    );
  });
});

describe('hasSomethingToBuy', () => {
  const tripId = '0190a0b0-0000-7000-8000-0000000000c1';
  const milk = ingredient('Milk', 'l', { shopSection: 'dairy' });
  const beans = ingredient('Beans', 'can');
  const lines = (milkGot: number, beansGot: number): ShoppingListLine[] => [
    { ingredientId: milk.id, listQuantity: 2, recordedQuantity: milkGot },
    { ingredientId: beans.id, listQuantity: 4, recordedQuantity: beansGot }
  ];
  const groupsOf = (list: ShoppingListLine[], status: Schemas['TripStatus'] = 'planned') =>
    shoppingListGroups(list, [milk, beans], { tripId, status });

  it('is true with an unrecorded or short line', () => {
    expect(hasSomethingToBuy(groupsOf(lines(2, 0)))).toBe(true);
    expect(hasSomethingToBuy(groupsOf(lines(2, 1)))).toBe(true);
  });

  it('is false when everything’s got, or the list is empty', () => {
    expect(hasSomethingToBuy(groupsOf(lines(2, 4)))).toBe(false);
    expect(
      hasSomethingToBuy(groupsOf([{ ingredientId: milk.id, listQuantity: 0, recordedQuantity: 1 }]))
    ).toBe(false);
    expect(hasSomethingToBuy([])).toBe(false);
  });

  it('is false on a done trip with nothing bought', () => {
    expect(hasSomethingToBuy(groupsOf(lines(0, 0), 'done'))).toBe(false);
  });

  it('is false when the only lines left are marked not getting', () => {
    const list = lines(2, 1).map((each) => ({ ...each, notGetting: true as const }));
    expect(hasSomethingToBuy(groupsOf(list))).toBe(false);
  });
});

describe('shoppingListGroups, later needs', () => {
  const tripId = '0190a0b0-0000-7000-8000-0000000000d1';
  const tuesday: Schemas['ShoppingTrip'] = {
    id: '0190a0b0-0000-7000-8000-0000000000d2',
    name: 'Top-up',
    at: '2026-12-29T10:00',
    sections: ['dairy', 'pantry'],
    status: 'planned',
    version: 1,
    ...meta
  };
  const friday: Schemas['ShoppingTrip'] = {
    ...tuesday,
    id: '0190a0b0-0000-7000-8000-0000000000d3',
    at: '2027-01-01T10:00'
  };
  const milk = ingredient('Milk', 'l', { shopSection: 'dairy' });
  const yoghurt = ingredient('Yoghurt', 'tub', { shopSection: 'dairy' });
  const butter = ingredient('Butter', 'g', { shopSection: 'dairy' });
  const beans = ingredient('Beans', 'can');
  const apples = ingredient('Apples', 'each', { shopSection: 'produce' });
  const catalogue = [milk, yoghurt, butter, beans, apples];

  const listed = (item: Schemas['Ingredient'], listQuantity: number): ShoppingListLine => ({
    ingredientId: item.id,
    listQuantity,
    recordedQuantity: 0
  });

  const later = new Map<string, LaterNeed[]>([
    [
      milk.id,
      [
        { trip: tuesday, quantity: 2 },
        { trip: friday, quantity: 3 }
      ]
    ],
    [yoghurt.id, [{ trip: friday, quantity: 1.5 }]],
    [butter.id, [{ trip: tuesday, quantity: 250 }]],
    [apples.id, [{ trip: tuesday, quantity: 6 }]]
  ]);

  const groupsOf = (
    lines: ShoppingListLine[],
    overrides: Partial<Parameters<typeof shoppingListGroups>[2]> = {}
  ) =>
    shoppingListGroups(lines, catalogue, {
      tripId,
      status: 'planned',
      later,
      sections: ['dairy', 'pantry'],
      ...overrides
    });

  const rows = (groups: ReturnType<typeof shoppingListGroups>) =>
    groups.flatMap((group) => group.lines);

  it('gives a listed line its later needs, and others none', () => {
    const groups = groupsOf([listed(milk, 1), listed(beans, 2)]);
    const byName = new Map(rows(groups).map((row) => [row.ingredient.name, row]));

    expect(byName.get('Milk')?.later.map((need) => need.trip.id)).toEqual([tuesday.id, friday.id]);
    expect(byName.get('Milk')?.state).toBe('unrecorded');
    expect(byName.get('Beans')?.later).toEqual([]);
  });

  it('adds a later-only ingredient to its section, in name order, with the later total', () => {
    const groups = groupsOf([listed(milk, 1)]);
    const dairy = groups.find((group) => group.section === 'dairy');

    expect(dairy?.lines.map((row) => [row.ingredient.name, row.state])).toEqual([
      ['Butter', 'later'],
      ['Milk', 'unrecorded'],
      ['Yoghurt', 'later']
    ]);
    const yoghurtRow = dairy?.lines[2];
    expect(yoghurtRow?.quantity).toBe('1.5 tub');
    expect(yoghurtRow?.text).toBeNull();
    expect([yoghurtRow?.left, yoghurtRow?.alreadyText]).toEqual([null, null]);
    expect(yoghurtRow?.purchases).toEqual([]);
    expect(yoghurtRow?.line).toEqual({
      ingredientId: yoghurt.id,
      listQuantity: 0,
      recordedQuantity: 0
    });
  });

  it('totals a later-only ingredient’s needs across later trips', () => {
    const groups = groupsOf([]);

    expect(rows(groups).find((row) => row.ingredient.id === milk.id)?.quantity).toBe('5 l');
  });

  it('leaves out a later-only ingredient in a section the trip doesn’t cover', () => {
    const groups = groupsOf([listed(beans, 1)]);

    expect(groups.map((group) => group.section)).toEqual(['dairy', 'pantry']);
    expect(rows(groups).some((row) => row.ingredient.id === apples.id)).toBe(false);
  });

  it('shows a section with only later rows', () => {
    expect(names(groupsOf([listed(beans, 1)]))).toEqual([
      ['dairy', ['Butter · g', 'Milk · l', 'Yoghurt · tub']],
      ['pantry', ['Beans · can']]
    ]);
  });

  it('leaves the shared text and something-to-buy unchanged', () => {
    const trip = { name: 'Shopping trip', at: '2026-12-28T10:00' };
    const lines = [listed(beans, 1)];
    const plain = shoppingListGroups(lines, catalogue, { tripId, status: 'planned' });

    expect(shoppingListText(trip, groupsOf(lines))).toBe(shoppingListText(trip, plain));
    expect(hasSomethingToBuy(groupsOf([]))).toBe(false);
  });

  it('gives a done trip no later needs and no later rows', () => {
    const groups = groupsOf([listed(milk, 1)], { status: 'done' });

    expect(rows(groups).map((row) => [row.ingredient.name, row.later])).toEqual([['Milk', []]]);
  });
});

describe('shoppingListGroups, stale uses of this trip’s stock', () => {
  const tripId = '0190a0b0-0000-7000-8000-0000000000e1';
  const lettuce = ingredient('Lettuce', 'head', { shopSection: 'produce', keepsDays: 3 });
  const beans = ingredient('Beans', 'can');
  const take = (date: string): BatchTake => ({
    at: `${date}T12:00`,
    source: { type: 'mealtime', mealtimeId: `mt-${date}`, mealId: 'lunch' },
    quantity: 1
  });
  /** Big shop, Sat 26 Dec: 6 head, good through Tue 29, for lunches Sun to Fri. */
  const batch = (dates: string[]): Batch => ({
    source: { type: 'trip', tripId, assumed: true },
    at: '2026-12-26T10:00',
    goodThrough: '2026-12-29',
    offFrom: '2026-12-30',
    quantity: 6,
    assumed: true,
    takes: dates.map(take)
  });
  const groupsWith = (
    dates: string[],
    status: Schemas['TripStatus'] = 'planned',
    ingredients = [lettuce, beans]
  ) =>
    shoppingListGroups([line(lettuce.id, 6), line(beans.id, 2)], ingredients, {
      tripId,
      status,
      at: '2026-12-26T10:00',
      batches: new Map([[lettuce.id, [batch(dates)]]])
    });
  const staleOf = (groups: ReturnType<typeof shoppingListGroups>, name: string) =>
    groups.flatMap((group) => group.lines).find((row) => row.ingredient.name === name)?.stale;

  it('says how much is for a run of days past the keep time', () => {
    const groups = groupsWith([
      '2026-12-27',
      '2026-12-28',
      '2026-12-29',
      '2026-12-30',
      '2026-12-31',
      '2027-01-01'
    ]);

    expect(staleOf(groups, 'Lettuce')).toBe('3 head is for Wed\u2060–\u2060Fri, past its 3 days');
  });

  it('names one day', () => {
    expect(staleOf(groupsWith(['2026-12-29', '2026-12-30']), 'Lettuce')).toBe(
      t('freshness.staleFor', { quantity: '1 head', days: 'Wed', past: 'past its 3 days' })
    );
  });

  it('leaves a line with no stale use unchanged', () => {
    const groups = groupsWith(['2026-12-27', '2026-12-29']);

    expect(staleOf(groups, 'Lettuce')).toBeNull();
    expect(staleOf(groups, 'Beans')).toBeNull();
  });

  it('shows none on a done trip', () => {
    expect(staleOf(groupsWith(['2026-12-31'], 'done'), 'Lettuce')).toBeNull();
  });

  it('shows none once the ingredient has no keep time', () => {
    const keeps = ingredient('Lettuce', 'head', { id: lettuce.id, shopSection: 'produce' });

    expect(staleOf(groupsWith(['2026-12-31'], 'planned', [keeps, beans]), 'Lettuce')).toBeNull();
  });
});

describe('arrangeRows', () => {
  const tripId = '0190a0b0-0000-7000-8000-0000000000e1';
  const laterTrip: Schemas['ShoppingTrip'] = {
    id: '0190a0b0-0000-7000-8000-0000000000e2',
    name: 'Top-up',
    at: '2026-12-29T10:00',
    sections: ['produce', 'dairy', 'pantry'],
    status: 'planned',
    version: 1,
    ...meta
  };
  // produce: Apples (got), Bananas (unrecorded), Carrots (extra), Dates (short)
  const apples = ingredient('Apples', 'each', { shopSection: 'produce' });
  const bananas = ingredient('Bananas', 'each', { shopSection: 'produce' });
  const carrots = ingredient('Carrots', 'kg', { shopSection: 'produce' });
  const dates = ingredient('Dates', 'g', { shopSection: 'produce' });
  // dairy: Butter (later), Milk (got)
  const butter = ingredient('Butter', 'g', { shopSection: 'dairy' });
  const milk = ingredient('Milk', 'l', { shopSection: 'dairy' });
  // pantry: Beans (got), Rice (extra)
  const beans = ingredient('Beans', 'can');
  const rice = ingredient('Rice', 'kg');
  const catalogue = [apples, bananas, carrots, dates, butter, milk, beans, rice];

  const bought = (
    item: Schemas['Ingredient'],
    listQuantity: number,
    recordedQuantity: number
  ): ShoppingListLine => ({ ingredientId: item.id, listQuantity, recordedQuantity });

  const groups = shoppingListGroups(
    [
      bought(apples, 6, 6),
      bought(bananas, 4, 0),
      bought(carrots, 0, 1),
      bought(dates, 200, 100),
      bought(milk, 2, 2),
      bought(beans, 4, 4),
      bought(rice, 0, 1)
    ],
    catalogue,
    {
      tripId,
      status: 'planned',
      later: new Map([[butter.id, [{ trip: laterTrip, quantity: 250 }]]]),
      sections: ['produce', 'dairy', 'pantry']
    }
  );

  const none: ReadonlySet<string> = new Set();
  const view = (arranged: ReturnType<typeof arrangeRows>) =>
    arranged.map((group) => [
      group.section,
      group.lines.map((row) => `${row.ingredient.name} ${row.state}`)
    ]);

  it('with To get, hides got and extra rows and keeps unrecorded, short and later ones', () => {
    expect(view(arrangeRows(groups, { showGot: false, bySection: true, keep: none }))).toEqual([
      ['produce', ['Bananas unrecorded', 'Dates short']],
      ['dairy', ['Butter later']]
    ]);
  });

  it('with To get, keeps a kept row where it was', () => {
    const keep = new Set([apples.id, beans.id]);
    expect(view(arrangeRows(groups, { showGot: false, bySection: true, keep }))).toEqual([
      ['produce', ['Apples got', 'Bananas unrecorded', 'Dates short']],
      ['dairy', ['Butter later']],
      ['pantry', ['Beans got']]
    ]);
  });

  it('drops a section left empty', () => {
    const arranged = arrangeRows(groups, { showGot: false, bySection: true, keep: none });
    expect(arranged.map((group) => group.section)).not.toContain('pantry');
  });

  it('with All, moves got and extra rows to the end of each section, in order', () => {
    expect(view(arrangeRows(groups, { showGot: true, bySection: true, keep: none }))).toEqual([
      ['produce', ['Bananas unrecorded', 'Dates short', 'Apples got', 'Carrots extra']],
      ['dairy', ['Butter later', 'Milk got']],
      ['pantry', ['Beans got', 'Rice extra']]
    ]);
  });

  it('with All, sinks kept rows too', () => {
    const keep = new Set([apples.id]);
    expect(view(arrangeRows(groups, { showGot: true, bySection: true, keep }))[0]).toEqual([
      'produce',
      ['Bananas unrecorded', 'Dates short', 'Apples got', 'Carrots extra']
    ]);
  });

  it('with A–Z, gives one group in name order, each row keeping its section', () => {
    const arranged = arrangeRows(groups, { showGot: false, bySection: false, keep: none });
    expect(view(arranged)).toEqual([[null, ['Bananas unrecorded', 'Butter later', 'Dates short']]]);
    expect(arranged[0]?.lines.map((row) => row.ingredient.shopSection)).toEqual([
      'produce',
      'dairy',
      'produce'
    ]);
  });

  it('with A–Z and All, sinks got and extra rows to the end, in name order', () => {
    expect(view(arrangeRows(groups, { showGot: true, bySection: false, keep: none }))).toEqual([
      [
        null,
        [
          'Bananas unrecorded',
          'Butter later',
          'Dates short',
          'Apples got',
          'Beans got',
          'Carrots extra',
          'Milk got',
          'Rice extra'
        ]
      ]
    ]);
  });

  it('with A–Z and To get, keeps a kept row in name order', () => {
    const keep = new Set([carrots.id]);
    expect(view(arrangeRows(groups, { showGot: false, bySection: false, keep }))).toEqual([
      [null, ['Bananas unrecorded', 'Butter later', 'Carrots extra', 'Dates short']]
    ]);
  });

  it('with All and no sinking, keeps every row in its order (a done trip)', () => {
    const done = shoppingListGroups(
      [bought(apples, 6, 6), bought(bananas, 4, 0), bought(carrots, 0, 1)],
      catalogue,
      { tripId, status: 'done' }
    );
    expect(
      view(arrangeRows(done, { showGot: true, bySection: true, keep: none, sink: false }))
    ).toEqual([['produce', ['Apples got', 'Bananas notBought', 'Carrots extra']]]);
    expect(
      view(arrangeRows(done, { showGot: true, bySection: false, keep: none, sink: false }))
    ).toEqual([[null, ['Apples got', 'Bananas notBought', 'Carrots extra']]]);
  });

  it('keeps not-bought rows with To get', () => {
    const done = shoppingListGroups([bought(bananas, 4, 0), bought(apples, 6, 6)], catalogue, {
      tripId,
      status: 'done'
    });
    expect(view(arrangeRows(done, { showGot: false, bySection: true, keep: none }))).toEqual([
      ['produce', ['Bananas notBought']]
    ]);
  });

  it('gives no groups when nothing is left', () => {
    const allGot = shoppingListGroups([bought(milk, 2, 2), bought(rice, 0, 1)], catalogue, {
      tripId,
      status: 'planned'
    });
    expect(arrangeRows(allGot, { showGot: false, bySection: true, keep: none })).toEqual([]);
    expect(arrangeRows(allGot, { showGot: false, bySection: false, keep: none })).toEqual([]);
    expect(arrangeRows([], { showGot: true, bySection: false, keep: none })).toEqual([]);
  });

  describe('with lines marked not getting', () => {
    // produce: Bananas (unrecorded), Figs (not getting), Grapes (not getting the rest)
    const figs = ingredient('Figs', 'each', { shopSection: 'produce' });
    const grapes = ingredient('Grapes', 'kg', { shopSection: 'produce' });
    const marked = shoppingListGroups(
      [
        bought(apples, 6, 6),
        bought(bananas, 4, 0),
        { ...bought(figs, 6, 0), notGetting: true },
        { ...bought(grapes, 1, 0.5), notGetting: true }
      ],
      [...catalogue, figs, grapes],
      { tripId, status: 'planned' }
    );

    it('with To get, hides them', () => {
      expect(view(arrangeRows(marked, { showGot: false, bySection: true, keep: none }))).toEqual([
        ['produce', ['Bananas unrecorded']]
      ]);
    });

    it('with To get, keeps a kept one where it was', () => {
      const keep = new Set([figs.id]);
      expect(view(arrangeRows(marked, { showGot: false, bySection: true, keep }))).toEqual([
        ['produce', ['Bananas unrecorded', 'Figs notGetting']]
      ]);
    });

    it('with All, sinks them with got rows, in order', () => {
      expect(view(arrangeRows(marked, { showGot: true, bySection: true, keep: none }))).toEqual([
        ['produce', ['Bananas unrecorded', 'Apples got', 'Figs notGetting', 'Grapes notGetting']]
      ]);
    });

    it('finds them by letter as any other line', () => {
      expect(
        view(arrangeRows(marked, { showGot: true, bySection: true, keep: none, letter: 'G' }))
      ).toEqual([['produce', ['Grapes notGetting']]]);
    });
  });
});

describe('nameInitials', () => {
  it('gives the first letter of each word, split on spaces, hyphens and slashes', () => {
    expect(nameInitials('Cherry tomatoes')).toEqual(['C', 'T']);
    expect(nameInitials('Salt-reduced stock')).toEqual(['S', 'R']);
    expect(nameInitials('Salt/pepper  mix')).toEqual(['S', 'P', 'M']);
    expect(nameInitials('  Milk ')).toEqual(['M']);
  });

  it('gives each letter once, in the order its words come', () => {
    expect(nameInitials('Cherry cheddar Bites')).toEqual(['C', 'B']);
  });

  it('upper-cases letters', () => {
    expect(nameInitials('baby spinach')).toEqual(['B', 'S']);
  });

  it('drops accents', () => {
    expect(nameInitials('Éclair')).toEqual(['E']);
    expect(nameInitials('crème fraîche')).toEqual(['C', 'F']);
    expect(nameInitials('Ångström øl')).toEqual(['A']);
  });

  it('gives nothing for a word starting with anything but a letter A–Z', () => {
    expect(nameInitials('7-up')).toEqual(['U']);
    expect(nameInitials('(Fresh) basil')).toEqual(['B']);
    expect(nameInitials('100s and 1000s')).toEqual(['A']);
    expect(nameInitials('')).toEqual([]);
    expect(nameInitials('ßeer ﬁsh')).toEqual([]);
    expect(nameInitials('日本酒')).toEqual([]);
  });
});

describe('arrangeRows, by letter', () => {
  const tripId = '0190a0b0-0000-7000-8000-0000000000e1';
  // produce: Cherry tomatoes (unrecorded), Baby carrots (got), Apples (unrecorded)
  const tomatoes = ingredient('Cherry tomatoes', 'g', { shopSection: 'produce' });
  const carrots = ingredient('Baby carrots', 'g', { shopSection: 'produce' });
  const apples = ingredient('Apples', 'each', { shopSection: 'produce' });
  // dairy: Cheddar cheese (unrecorded), Crème fraîche (got)
  const cheddar = ingredient('Cheddar cheese', 'g', { shopSection: 'dairy' });
  const creme = ingredient('Crème fraîche', 'ml', { shopSection: 'dairy' });
  // pantry: Salt-reduced stock (unrecorded)
  const stock = ingredient('Salt-reduced stock', 'l');
  const catalogue = [tomatoes, carrots, apples, cheddar, creme, stock];

  const bought = (
    item: Schemas['Ingredient'],
    listQuantity: number,
    recordedQuantity: number
  ): ShoppingListLine => ({ ingredientId: item.id, listQuantity, recordedQuantity });

  const groups = shoppingListGroups(
    [
      bought(tomatoes, 250, 0),
      bought(carrots, 500, 500),
      bought(apples, 6, 0),
      bought(cheddar, 200, 0),
      bought(creme, 300, 300),
      bought(stock, 1, 0)
    ],
    catalogue,
    { tripId, status: 'planned' }
  );

  const none: ReadonlySet<string> = new Set();
  const view = (arranged: ReturnType<typeof arrangeRows>) =>
    arranged.map((group) => [group.section, group.lines.map((row) => row.ingredient.name)]);

  it('keeps only lines with a word starting with the letter, by section', () => {
    expect(
      view(arrangeRows(groups, { showGot: true, bySection: true, keep: none, letter: 'C' }))
    ).toEqual([
      ['produce', ['Cherry tomatoes', 'Baby carrots']],
      ['dairy', ['Cheddar cheese', 'Crème fraîche']]
    ]);
  });

  it('keeps only matching lines with A–Z', () => {
    expect(
      view(arrangeRows(groups, { showGot: true, bySection: false, keep: none, letter: 'C' }))
    ).toEqual([[null, ['Cheddar cheese', 'Cherry tomatoes', 'Baby carrots', 'Crème fraîche']]]);
  });

  it('applies after To get, so got lines stay hidden', () => {
    expect(
      view(arrangeRows(groups, { showGot: false, bySection: true, keep: none, letter: 'C' }))
    ).toEqual([
      ['produce', ['Cherry tomatoes']],
      ['dairy', ['Cheddar cheese']]
    ]);
  });

  it('filters kept lines too', () => {
    const keep = new Set([carrots.id, creme.id]);
    expect(
      view(arrangeRows(groups, { showGot: false, bySection: true, keep, letter: 'B' }))
    ).toEqual([['produce', ['Baby carrots']]]);
    expect(
      view(arrangeRows(groups, { showGot: false, bySection: false, keep, letter: 'F' }))
    ).toEqual([[null, ['Crème fraîche']]]);
  });

  it('matches a word after a hyphen', () => {
    expect(
      view(arrangeRows(groups, { showGot: true, bySection: true, keep: none, letter: 'R' }))
    ).toEqual([['pantry', ['Salt-reduced stock']]]);
  });

  it('drops groups left empty, and gives [] when nothing matches', () => {
    expect(
      view(arrangeRows(groups, { showGot: true, bySection: true, keep: none, letter: 'A' }))
    ).toEqual([['produce', ['Apples']]]);
    expect(
      arrangeRows(groups, { showGot: true, bySection: true, keep: none, letter: 'Z' })
    ).toEqual([]);
  });

  it('with a null letter, filters nothing', () => {
    const plain = arrangeRows(groups, { showGot: true, bySection: true, keep: none });
    expect(
      arrangeRows(groups, { showGot: true, bySection: true, keep: none, letter: null })
    ).toEqual(plain);
  });

  describe('offeredLetters', () => {
    it('gives the sorted, unique letters of every line shown', () => {
      const all = arrangeRows(groups, { showGot: true, bySection: true, keep: none });
      expect(offeredLetters(all)).toEqual(['A', 'B', 'C', 'F', 'R', 'S', 'T']);
    });

    it('comes from the view, so got lines hidden by To get give no letters', () => {
      const toGet = arrangeRows(groups, { showGot: false, bySection: false, keep: none });
      expect(offeredLetters(toGet)).toEqual(['A', 'C', 'R', 'S', 'T']);
    });

    it('gives nothing for an empty arrangement', () => {
      expect(offeredLetters([])).toEqual([]);
    });
  });
});

describe('nameParts', () => {
  it('marks the words starting with the letter, keeping the rest as typed', () => {
    expect(nameParts('Cherry tomatoes', 'C')).toEqual([
      { text: 'Cherry', match: true },
      { text: ' tomatoes', match: false }
    ]);
    expect(nameParts('Cherry cheddar bites', 'C')).toEqual([
      { text: 'Cherry', match: true },
      { text: ' ', match: false },
      { text: 'cheddar', match: true },
      { text: ' bites', match: false }
    ]);
  });

  it('keeps hyphens, slashes and runs of spaces verbatim', () => {
    expect(nameParts('Salt-reduced stock', 'R')).toEqual([
      { text: 'Salt-', match: false },
      { text: 'reduced', match: true },
      { text: ' stock', match: false }
    ]);
    expect(nameParts(' Salt/pepper  mix ', 'M')).toEqual([
      { text: ' Salt/pepper  ', match: false },
      { text: 'mix', match: true },
      { text: ' ', match: false }
    ]);
  });

  it('matches a word by its letter with accents dropped, keeping the accents', () => {
    expect(nameParts('Crème fraîche', 'F')).toEqual([
      { text: 'Crème ', match: false },
      { text: 'fraîche', match: true }
    ]);
    expect(nameParts('Éclair', 'E')).toEqual([{ text: 'Éclair', match: true }]);
  });

  it('marks no word starting with anything but a letter A–Z', () => {
    expect(nameParts('7-up', 'U')).toEqual([
      { text: '7-', match: false },
      { text: 'up', match: true }
    ]);
    expect(nameParts('(Fresh) basil', 'F')).toEqual([{ text: '(Fresh) basil', match: false }]);
  });

  it('marks nothing without a letter, or for an empty name', () => {
    expect(nameParts('Cherry tomatoes', null)).toEqual([{ text: 'Cherry tomatoes', match: false }]);
    expect(nameParts('', 'C')).toEqual([]);
    expect(nameParts('', null)).toEqual([]);
  });

  it('joins back to the name', () => {
    const name = '  Salt-reduced / low-fat  Crème ';
    for (const letter of [null, 'S', 'R', 'L', 'F', 'C', 'Z']) {
      expect(
        nameParts(name, letter)
          .map((part) => part.text)
          .join('')
      ).toBe(name);
    }
  });
});
