import '#lib/test/dialog.js';
import { render, screen, within } from '@testing-library/svelte';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import type { Schemas } from '#lib/api/client.js';
import { t } from '#lib/i18n/en.js';
import { PlanStore } from '#lib/stores/plan.svelte.js';
import { ingredient, loadedCatalogue, recipe } from '#lib/test/catalogue.js';
import {
  facts,
  holidayId,
  json,
  loadedHoliday,
  meta,
  type SentRequest
} from '#lib/test/holiday.js';
import StockNow from './StockNow.svelte';
import type { RemoveQuery } from './stock-change-draft.js';

const beans = ingredient('Beans', 'can', { shopSection: 'pantry' });
const milk = ingredient('Milk', 'l', { shopSection: 'dairy' });
const lettuce = ingredient('Lettuce', 'head', { shopSection: 'produce', keepsDays: 3 });
const beanStew = recipe('Bean stew', {
  servings: 1,
  lines: [{ ingredientId: beans.id, quantity: 3 }]
});
const cerealBox = ingredient('Cereal', 'box', { shopSection: 'pantry' });
const cerealKg = ingredient('Cereal', 'kg', { shopSection: 'pantry' });
const mixedCereal = recipe('Mixed cereal', {
  servings: 1,
  lines: [
    { ingredientId: cerealBox.id, quantity: 1 },
    { ingredientId: cerealKg.id, quantity: 0.5 }
  ]
});
const ann = {
  id: '0190a0b0-0000-7000-8000-0000000000a1',
  name: 'Ann',
  awayDates: [],
  dietaryNeeds: [],
  note: '',
  version: 1,
  ...meta
};
const dinner: Schemas['Meal'] = {
  id: '0190a0b0-0000-7000-8000-0000000000c1',
  name: '3 Jan Dinner',
  slot: 'dinner',
  recipeId: beanStew.id,
  mealtimes: [
    {
      id: '0190a0b0-0000-7000-8000-0000000000d1',
      at: '2027-01-03T18:30',
      attendeeIds: [ann.id],
      cookIds: [],
      helpYourself: false
    }
  ],
  version: 1,
  ...meta
};
const breakfast: Schemas['Meal'] = {
  id: '0190a0b0-0000-7000-8000-0000000000c2',
  name: '3 Jan Breakfast',
  slot: 'breakfast',
  recipeId: mixedCereal.id,
  mealtimes: [
    {
      id: '0190a0b0-0000-7000-8000-0000000000d2',
      at: '2027-01-03T08:00',
      attendeeIds: [ann.id],
      cookIds: [],
      helpYourself: false
    }
  ],
  version: 1,
  ...meta
};
const add = (
  ingredientId: string,
  quantity: number,
  id = '0190a0b0-0000-7000-8000-0000000000e1',
  at = '2026-12-26T08:00'
): Schemas['StockChange'] => ({
  id,
  kind: 'add',
  ingredientId,
  quantity,
  at,
  version: 1,
  ...meta
});

/** The server's reply to a stock change write: what was sent, stored. */
const stored = (request: SentRequest) =>
  json(200, {
    ...(request.body as object),
    id: request.path.split('/').pop(),
    version: 1,
    ...meta
  });

async function setup(
  stockChanges: Schemas['StockChange'][],
  meals: Schemas['Meal'][] = [],
  change: string | null = null,
  remove: RemoveQuery | null = null
) {
  const holiday = await loadedHoliday(facts({ attendees: [ann], meals, stockChanges }));
  const catalogue = await loadedCatalogue({
    recipes: [beanStew, mixedCereal],
    ingredients: [beans, milk, lettuce, cerealBox, cerealKg]
  });
  const now = { current: '2026-12-27T12:00' };
  const plan = new PlanStore({ holiday: holiday.store, catalogue: catalogue.store, now });
  const onchangeshown = vi.fn();
  render(StockNow, {
    store: holiday.store,
    catalogue: catalogue.store,
    plan,
    now,
    change,
    remove,
    onchangeshown
  });
  return { ...holiday, onchangeshown, user: userEvent.setup() };
}

describe('StockNow', () => {
  it('says when there’s nothing to show', async () => {
    await setup([]);

    expect(screen.getByText(t('stock.empty'))).toBeTruthy();
  });

  it('lists stock by section, each row linking to its history', async () => {
    await setup([add(beans.id, 2), add(milk.id, 1.5, '0190a0b0-0000-7000-8000-0000000000e2')]);

    const sections = screen.getAllByRole('region');
    expect(sections.map((section) => within(section).getByRole('heading').textContent)).toEqual([
      t('shopSections.dairy'),
      t('shopSections.pantry')
    ]);
    const beansLink = within(sections[1] as HTMLElement).getByRole('link');
    expect(beansLink.getAttribute('href')).toBe(`/holidays/${holidayId}/stock/${beans.id}`);
    expect(beansLink.textContent).toContain('Beans');
    expect(beansLink.textContent).toContain(t('stock.quantity', { quantity: '2', unit: 'can' }));
    expect(within(sections[0] as HTMLElement).getByRole('link').textContent).toContain(
      t('stock.quantity', { quantity: '1.5', unit: 'l' })
    );
  });

  it('shows a row’s first upcoming shortfall', async () => {
    await setup([add(beans.id, 1)], [dinner]);

    const link = screen.getByRole('link');
    expect(link.textContent).toContain(t('stock.quantity', { quantity: '1', unit: 'can' }));
    expect(link.textContent).toContain(
      t('stock.shortBy', { missing: '2', unit: 'can', day: 'Sun 3 Jan' })
    );
  });

  it('marks a row with nothing in stock as out, keeping its quantity and unit', async () => {
    await setup([], [dinner]);

    const link = screen.getByRole('link');
    expect(link.textContent).toContain(t('stock.out'));
    expect(link.textContent).toContain(t('stock.quantity', { quantity: '0', unit: 'can' }));
    expect(link.textContent).toContain(
      t('stock.shortBy', { missing: '3', unit: 'can', day: 'Sun 3 Jan' })
    );
  });

  it('puts the out pill and the shortfall together, after the quantity', async () => {
    await setup([], [dinner]);

    const link = screen.getByRole('link');
    const quantity = within(link).getByText(t('stock.quantity', { quantity: '0', unit: 'can' }));
    const out = within(link).getByText(t('stock.out'));
    const short = within(link).getByText(
      t('stock.shortBy', { missing: '3', unit: 'can', day: 'Sun 3 Jan' })
    );
    // One status line, read as quantity, then out, then short.
    expect(out.parentElement).toBe(short.parentElement);
    expect(quantity.contains(out)).toBe(false);
    expect(quantity.compareDocumentPosition(out) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(out.compareDocumentPosition(short) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('keeps same-named ingredients apart by unit when both are out', async () => {
    await setup([], [breakfast]);

    const links = screen.getAllByRole('link', { name: /^Cereal/ });
    expect(links.map((link) => link.getAttribute('href'))).toEqual([
      `/holidays/${holidayId}/stock/${cerealBox.id}`,
      `/holidays/${holidayId}/stock/${cerealKg.id}`
    ]);
    const [box, kg] = links;
    expect(box?.textContent).toContain(t('stock.quantity', { quantity: '0', unit: 'box' }));
    expect(kg?.textContent).toContain(t('stock.quantity', { quantity: '0', unit: 'kg' }));
    for (const link of links) expect(link.textContent).toContain(t('stock.out'));
  });

  it('opens Add and Remove', async () => {
    const { user } = await setup([]);

    await user.click(screen.getByRole('button', { name: t('stock.addLabel') }));
    expect(screen.getByRole('dialog', { name: t('stock.sheet.addTitle') })).toBeTruthy();
    await user.keyboard('{Escape}');

    await user.click(screen.getByRole('button', { name: t('stock.removeLabel') }));
    expect(screen.getByRole('dialog', { name: t('stock.sheet.removeTitle') })).toBeTruthy();
  });

  it('opens the change named in the query', async () => {
    const { onchangeshown } = await setup([add(beans.id, 2)], [], add(beans.id, 2).id);

    expect(screen.getByRole('dialog', { name: t('stock.sheet.editAddTitle') })).toBeTruthy();
    expect(onchangeshown).toHaveBeenCalledOnce();
  });

  it('ignores an unknown change in the query', async () => {
    const { onchangeshown } = await setup([], [], '0190a0b0-0000-7000-8000-0000000000ee');

    expect(screen.queryByRole('dialog')).toBeNull();
    expect(onchangeshown).toHaveBeenCalledOnce();
  });

  it('opens Remove prefilled from the query’s removal', async () => {
    const { onchangeshown, user, requests } = await setup([add(lettuce.id, 3)], [], null, {
      ingredientId: lettuce.id,
      quantity: 3,
      at: '2026-12-29T00:00',
      note: 'Thrown out: may have gone off'
    });

    const sheet = screen.getByRole('dialog', { name: t('stock.sheet.removeTitle') });
    expect(within(sheet).getByText('Lettuce')).toBeTruthy();
    const field = (name: string) => within(sheet).getByLabelText<HTMLInputElement>(name);
    expect(field(t('stock.sheet.quantity')).value).toBe('3');
    expect(field(t('stock.sheet.date')).value).toBe('2026-12-29');
    expect(field(t('stock.sheet.time')).value).toBe('00:00');
    expect(field(t('stock.sheet.note')).value).toBe('Thrown out: may have gone off');
    expect(onchangeshown).toHaveBeenCalledOnce();

    await user.click(within(sheet).getByRole('button', { name: t('stock.sheet.save') }));

    const write = requests.find((request) => request.method === 'PUT');
    expect(write?.body).toMatchObject({
      kind: 'remove',
      ingredientId: lettuce.id,
      quantity: 3,
      at: '2026-12-29T00:00',
      note: 'Thrown out: may have gone off'
    });
  });

  it('opens Remove at now with no quantity or note when the query gives only the ingredient', async () => {
    await setup([], [], null, { ingredientId: lettuce.id });

    const sheet = screen.getByRole('dialog', { name: t('stock.sheet.removeTitle') });
    const field = (name: string) => within(sheet).getByLabelText<HTMLInputElement>(name);
    expect(field(t('stock.sheet.quantity')).value).toBe('');
    expect(field(t('stock.sheet.date')).value).toBe('2026-12-27');
    expect(field(t('stock.sheet.time')).value).toBe('12:00');
    expect(field(t('stock.sheet.note')).value).toBe('');
  });

  it('ignores a removal of an unknown ingredient in the query, and clears it', async () => {
    const { onchangeshown } = await setup([], [], null, {
      ingredientId: '0190a0b0-0000-7000-8000-0000000000ee',
      quantity: 1
    });

    expect(screen.queryByRole('dialog')).toBeNull();
    expect(onchangeshown).toHaveBeenCalledOnce();
  });

  it('leaves a not getting change out, and ignores it in the query', async () => {
    const mark: Schemas['StockChange'] = {
      id: '0190a0b0-0000-7000-8000-000000000a01',
      kind: 'notGetting',
      tripId: '0190a0b0-0000-7000-8000-0000000000f1',
      ingredientId: milk.id,
      version: 1,
      ...meta
    };
    const { onchangeshown } = await setup([mark], [], mark.id);

    expect(screen.getByText(t('stock.empty'))).toBeTruthy();
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(onchangeshown).toHaveBeenCalledOnce();
  });

  it('ignores a purchase in the query, and clears it', async () => {
    const bought: Schemas['StockChange'] = {
      id: '0190a0b0-0000-7000-8000-0000000000e3',
      kind: 'purchase',
      tripId: '0190a0b0-0000-7000-8000-0000000000f1',
      ingredientId: beans.id,
      quantity: 2,
      version: 1,
      ...meta
    };
    const { onchangeshown } = await setup([add(beans.id, 2), bought], [], bought.id);

    expect(screen.queryByRole('dialog')).toBeNull();
    expect(onchangeshown).toHaveBeenCalledOnce();
  });

  describe('freshness', () => {
    const fresh = add(lettuce.id, 2, '0190a0b0-0000-7000-8000-0000000000e4');
    // Good through Sat 26 Dec, so it may be off from today.
    const stale = add(lettuce.id, 1, '0190a0b0-0000-7000-8000-0000000000e5', '2026-12-23T08:00');
    const lettuceLink = () => screen.getByRole('link', { name: /^Lettuce/ });
    const throwOut = () =>
      screen.queryByRole('button', { name: t('stock.throwOutLabel', { ingredient: 'Lettuce' }) });

    it('gives one batch one line, with no pill or Throw out', async () => {
      await setup([fresh]);

      expect(lettuceLink().textContent).toContain(t('stock.goodThrough', { day: 'Tue 29 Dec' }));
      expect(lettuceLink().textContent).not.toContain(
        t('stock.mayBeOff', { quantity: '2', unit: 'head' })
      );
      expect(throwOut()).toBeNull();
    });

    it('splits stock with two dates into parts, with a May be off pill', async () => {
      await setup([fresh, stale]);

      const link = lettuceLink();
      const parts = [
        t('stock.partOff', { quantity: '1', unit: 'head' }),
        t('stock.partGood', { quantity: '2', unit: 'head', day: 'Tue 29 Dec' })
      ].join(t('stock.partSeparator'));
      expect(parts).toBe('1 head may be off · 2 head good through Tue 29 Dec');
      expect(link.textContent).toContain(parts);
      const pill = within(link).getByText(t('stock.mayBeOff', { quantity: '1', unit: 'head' }));
      expect(pill.textContent).toBe('May be off: 1 head');
      expect(link.textContent).toContain(t('stock.quantity', { quantity: '3', unit: 'head' }));
    });

    it('opens Remove from Throw out, prefilled with the stale stock, now and a note', async () => {
      const { user, requests } = await setup([fresh, stale]);

      await user.click(throwOut() as HTMLElement);

      const sheet = screen.getByRole('dialog', { name: t('stock.sheet.removeTitle') });
      expect(within(sheet).getByText('Lettuce')).toBeTruthy();
      const field = (name: string) => within(sheet).getByLabelText<HTMLInputElement>(name);
      expect(field(t('stock.sheet.quantity')).value).toBe('1');
      expect(field(t('stock.sheet.date')).value).toBe('2026-12-27');
      expect(field(t('stock.sheet.time')).value).toBe('12:00');
      expect(field(t('stock.sheet.note')).value).toBe(t('stock.throwOutNote'));

      await user.click(within(sheet).getByRole('button', { name: t('stock.sheet.save') }));

      const write = requests.find((request) => request.method === 'PUT');
      expect(write?.body).toMatchObject({
        kind: 'remove',
        ingredientId: lettuce.id,
        quantity: 1,
        at: '2026-12-27T12:00',
        note: 'Thrown out: may have gone off'
      });
    });

    it('keeps each part in its own element, so it wraps as a whole', async () => {
      await setup([fresh, stale]);

      const link = lettuceLink();
      const off = within(link).getByText(t('stock.partOff', { quantity: '1', unit: 'head' }));
      const good = within(link).getByText(
        t('stock.partGood', { quantity: '2', unit: 'head', day: 'Tue 29 Dec' })
      );
      expect(off).not.toBe(good);
      expect(off.classList.contains('part')).toBe(true);
      expect(good.classList.contains('part')).toBe(true);
      expect(off.parentElement).toBe(good.parentElement);
    });

    it('puts Throw out after the row’s link, outside it and the line with the balance', async () => {
      await setup([fresh, stale]);

      const button = throwOut() as HTMLElement;
      const link = lettuceLink();
      expect(link.contains(button)).toBe(false);
      expect(button.closest('li')).toBe(link.closest('li'));
      expect(link.compareDocumentPosition(button) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    });

    it('focuses the row’s link once a throw-out is saved and the button has gone', async () => {
      const { user, reply } = await setup([fresh, stale]);
      reply('PUT', stored);

      await user.click(throwOut() as HTMLElement);
      const sheet = screen.getByRole('dialog', { name: t('stock.sheet.removeTitle') });
      await user.click(within(sheet).getByRole('button', { name: t('stock.sheet.save') }));

      await vi.waitFor(() => expect(throwOut()).toBeNull());
      await vi.waitFor(() => expect(document.activeElement).toBe(lettuceLink()));
    });

    it('focuses the Stock heading when a throw-out empties the row', async () => {
      const { user, reply } = await setup([stale]);
      reply('PUT', stored);

      await user.click(throwOut() as HTMLElement);
      const sheet = screen.getByRole('dialog', { name: t('stock.sheet.removeTitle') });
      await user.click(within(sheet).getByRole('button', { name: t('stock.sheet.save') }));

      await vi.waitFor(() => expect(screen.queryByRole('link', { name: /^Lettuce/ })).toBeNull());
      await vi.waitFor(() =>
        expect(document.activeElement).toBe(
          screen.getByRole('heading', { level: 1, name: t('stock.heading') })
        )
      );
    });

    it('gives focus back to Throw out when the sheet is cancelled', async () => {
      const { user } = await setup([fresh, stale]);

      await user.click(throwOut() as HTMLElement);
      await user.keyboard('{Escape}');

      await vi.waitFor(() => expect(document.activeElement).toBe(throwOut()));
    });

    it('leaves an ingredient with no keep time as it was', async () => {
      await setup([add(beans.id, 2, '0190a0b0-0000-7000-8000-0000000000e6', '2026-12-20T08:00')]);

      const link = screen.getByRole('link', { name: /^Beans/ });
      expect(link.textContent).not.toMatch(/good through|may be off/i);
      expect(screen.queryByRole('button', { name: /^Throw out/ })).toBeNull();
    });
  });
});
