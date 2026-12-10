import '#lib/test/dialog.js';
import type { BeforeNavigate } from '$app/navigation';
import { render, screen, within } from '@testing-library/svelte';
import userEvent from '@testing-library/user-event';
import { onDestroy, tick } from 'svelte';
import { describe, expect, it, vi } from 'vitest';
import type { Schemas } from '#lib/api/client.js';
import { t } from '#lib/i18n/en.js';
import { SHOP_SECTIONS } from '#lib/model/sections.js';
import { stored, uuidV7 } from '#lib/test/catalogue.js';
import {
  apiError,
  facts,
  holidayId,
  loadedHoliday,
  meta,
  type SentRequest
} from '#lib/test/holiday.js';
import type { TripSheetRequest } from './trip-draft.js';
import TripSheet from './TripSheet.svelte';

/** The navigation hooks of the leave guards rendered now. */
const navigation = vi.hoisted(() => ({
  guards: new Set<(navigation: BeforeNavigate) => void>()
}));
vi.mock('$app/navigation', () => ({
  beforeNavigate: (guard: (navigation: BeforeNavigate) => void) => {
    navigation.guards.add(guard);
    onDestroy(() => navigation.guards.delete(guard));
  },
  goto: vi.fn(() => Promise.resolve())
}));

/** Follows a link, as SvelteKit would, and says whether a guard cancelled it. */
async function navigate() {
  const cancel = vi.fn();
  const at = (path: string) => ({
    url: new URL(path, 'http://localhost'),
    params: {},
    route: { id: null }
  });
  for (const guard of navigation.guards)
    guard({
      type: 'link',
      from: at('/holidays/h1/trips'),
      to: at('/holidays/h1/plan'),
      willUnload: false,
      complete: Promise.resolve(),
      cancel
    } as unknown as BeforeNavigate); // Only what the guard reads.
  await tick();
  return cancel.mock.calls.length > 0;
}

const leaveDialog = () => screen.queryByRole('dialog', { name: t('unsaved.heading') });

const now = '2026-12-26T09:41';

const trip = (overrides: Partial<Schemas['ShoppingTrip']> = {}): Schemas['ShoppingTrip'] => ({
  id: '0190a0b0-0000-7000-8000-0000000000f1',
  name: 'Big shop',
  at: '2026-12-27T10:00',
  sections: ['bakery', 'dairy'],
  status: 'planned',
  version: 3,
  ...meta,
  ...overrides
});

async function setup(
  request: TripSheetRequest | null,
  trips: Schemas['ShoppingTrip'][] = [],
  stockChanges: Schemas['StockChange'][] = []
) {
  const holiday = await loadedHoliday(facts({ trips, stockChanges }));
  const opener = document.createElement('button');
  opener.textContent = 'Opener';
  document.body.append(opener);
  opener.focus();
  const view = render(TripSheet, { request, store: holiday.store, now: { current: now } });
  const user = userEvent.setup();
  const writes = () => holiday.requests.filter((r) => r.method !== 'GET');
  return { ...holiday, view, user, opener, writes };
}

const field = (name: string) => screen.getByLabelText<HTMLInputElement>(name);
const sectionBox = (section: (typeof SHOP_SECTIONS)[number]) =>
  screen.getByRole<HTMLInputElement>('checkbox', { name: t(`shopSections.${section}`) });
const ticked = () => SHOP_SECTIONS.filter((section) => sectionBox(section).checked);
const save = () => screen.getByRole('button', { name: t('trips.sheet.save') });

describe('TripSheet', () => {
  it('is closed without a request', async () => {
    await setup(null);

    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('opens a new trip at the next whole hour, with every section ticked', async () => {
    await setup({ mode: 'new' });

    expect(screen.getByRole('dialog', { name: t('trips.sheet.addTitle') })).toBeTruthy();
    expect(field(t('trips.sheet.name')).value).toBe('Shopping trip');
    expect(field(t('trips.sheet.date')).value).toBe('2026-12-26');
    expect(field(t('trips.sheet.time')).value).toBe('10:00');
    expect(ticked()).toEqual([...SHOP_SECTIONS]);
    expect(screen.getAllByRole('checkbox').map((box) => box.getAttribute('value'))).toEqual([
      ...SHOP_SECTIONS
    ]);
    await expect.poll(() => document.activeElement).toBe(field(t('trips.sheet.name')));
  });

  it('opens at the time it was asked for', async () => {
    await setup({ mode: 'new', at: '2027-01-01T16:30' });

    expect(field(t('trips.sheet.date')).value).toBe('2027-01-01');
    expect(field(t('trips.sheet.time')).value).toBe('16:30');
  });

  it('creates a planned trip through mutate() and closes', async () => {
    const { user, reply, writes, opener } = await setup({ mode: 'new' });
    reply('PUT', stored);

    await user.clear(field(t('trips.sheet.name')));
    await user.type(field(t('trips.sheet.name')), 'Big shop');
    await user.click(save());

    expect(screen.queryByRole('dialog')).toBeNull();
    expect(document.activeElement).toBe(opener);
    await expect.poll(writes).toHaveLength(1);
    const [put] = writes();
    expect(put?.method).toBe('PUT');
    expect(put?.path).toMatch(new RegExp(`^/holidays/${holidayId}/trips/`));
    expect(put?.path.split('/').at(-1)).toMatch(uuidV7);
    expect(put?.body).toEqual({
      name: 'Big shop',
      at: '2026-12-26T10:00',
      sections: [...SHOP_SECTIONS],
      status: 'planned',
      version: 0
    });
  });

  it('ticks none, then one section, and sends just that', async () => {
    const { user, reply, writes } = await setup({ mode: 'new' });
    reply('PUT', stored);

    await user.click(screen.getByRole('button', { name: t('trips.sheet.noneLabel') }));
    expect(ticked()).toEqual([]);
    await user.click(save());
    expect(screen.getByRole('dialog')).toBeTruthy();
    expect(screen.getByText(t('trips.sheet.errors.sectionsRequired'))).toBeTruthy();
    expect(writes()).toEqual([]);

    await user.click(sectionBox('dairy'));
    await user.click(save());

    await expect.poll(writes).toHaveLength(1);
    expect(writes()[0]?.body).toMatchObject({ sections: ['dairy'] });
  });

  it('ticks every section with All', async () => {
    const { user } = await setup({ mode: 'edit', tripId: trip().id }, [trip()]);

    expect(ticked()).toEqual(['bakery', 'dairy']);
    await user.click(screen.getByRole('button', { name: t('trips.sheet.allLabel') }));

    expect(ticked()).toEqual([...SHOP_SECTIONS]);
  });

  it('names All and None starting with what they show (WCAG 2.5.3, Label in Name)', async () => {
    await setup({ mode: 'new' });

    for (const name of [t('trips.sheet.allLabel'), t('trips.sheet.noneLabel')]) {
      const button = screen.getByRole('button', { name });
      expect(name.startsWith(button.textContent.trim())).toBe(true);
    }
  });

  it('doesn’t save without a name', async () => {
    const { user, writes } = await setup({ mode: 'new' });

    await user.clear(field(t('trips.sheet.name')));
    await user.click(save());

    expect(screen.getByRole('dialog')).toBeTruthy();
    expect(screen.getByText(t('trips.sheet.errors.nameRequired'))).toBeTruthy();
    expect(field(t('trips.sheet.name')).getAttribute('aria-invalid')).toBe('true');
    expect(document.activeElement).toBe(field(t('trips.sheet.name')));
    expect(writes()).toEqual([]);
  });

  it('closes on Escape and gives focus back to the opener', async () => {
    const { user, opener } = await setup({ mode: 'new' });
    await expect.poll(() => document.activeElement).toBe(field(t('trips.sheet.name')));

    await user.keyboard('{Escape}');

    expect(screen.queryByRole('dialog')).toBeNull();
    expect(document.activeElement).toBe(opener);
  });

  it('edits a trip, sending the version it was opened at, in SHOP_SECTIONS order', async () => {
    const { user, reply, writes } = await setup({ mode: 'edit', tripId: trip().id }, [
      trip({ id: '0190a0b0-0000-7000-8000-0000000000f0', name: 'Other' }),
      trip()
    ]);
    reply('PUT', stored);

    expect(screen.getByRole('dialog', { name: t('trips.sheet.editTitle') })).toBeTruthy();
    expect(field(t('trips.sheet.name')).value).toBe('Big shop');
    expect(field(t('trips.sheet.date')).value).toBe('2026-12-27');
    expect(field(t('trips.sheet.time')).value).toBe('10:00');

    await user.click(sectionBox('produce'));
    await user.click(save());

    await expect.poll(writes).toHaveLength(1);
    expect(writes()[0]).toEqual({
      method: 'PUT',
      path: `/holidays/${holidayId}/trips/${trip().id}`,
      body: {
        name: 'Big shop',
        at: '2026-12-27T10:00',
        sections: ['produce', 'bakery', 'dairy'],
        status: 'planned',
        version: 3
      }
    });
  });

  it('keeps a done trip done when editing it', async () => {
    const done = trip({ status: 'done' });
    const { user, reply, writes } = await setup({ mode: 'edit', tripId: done.id }, [done]);
    reply('PUT', stored);

    await user.clear(field(t('trips.sheet.name')));
    await user.type(field(t('trips.sheet.name')), 'Huge shop');
    await user.click(save());

    await expect.poll(writes).toHaveLength(1);
    expect(writes()[0]?.body).toMatchObject({ name: 'Huge shop', status: 'done', version: 3 });
  });

  it('names the trip in a conflict’s toast', async () => {
    const { user, reply, toasts } = await setup({ mode: 'edit', tripId: trip().id }, [trip()]);
    reply('PUT', apiError(409, 'version-conflict', 'x', trip({ name: 'Bigger shop', version: 4 })));

    await user.clear(field(t('trips.sheet.name')));
    await user.type(field(t('trips.sheet.name')), 'Huge shop');
    await user.click(save());

    await expect
      .poll(() => toasts.items[0]?.message)
      .toBe(t('mutate.conflict', { item: 'Huge shop' }));
  });

  it('confirms before deleting a trip', async () => {
    const { user, reply, writes } = await setup({ mode: 'edit', tripId: trip().id }, [trip()]);
    reply('DELETE', new Response(null, { status: 204 }));
    const deleteButton = () =>
      within(screen.getByRole('dialog', { name: t('trips.sheet.editTitle') })).getByRole('button', {
        name: t('trips.sheet.delete')
      });

    await user.click(deleteButton());
    const confirm = screen.getByRole('dialog', { name: 'Delete Big shop?' });
    await user.click(within(confirm).getByRole('button', { name: t('confirm.cancel') }));
    expect(writes()).toEqual([]);
    expect(screen.getByRole('dialog', { name: t('trips.sheet.editTitle') })).toBeTruthy();

    await user.click(deleteButton());
    await user.click(screen.getByRole('button', { name: t('trips.sheet.deleteConfirm') }));

    expect(screen.queryByRole('dialog')).toBeNull();
    await expect.poll(writes).toHaveLength(1);
    expect(writes()[0]).toMatchObject({
      method: 'DELETE',
      path: `/holidays/${holidayId}/trips/${trip().id}`
    });
  });

  describe('the delete confirm counts the trip’s purchases', () => {
    const purchase = (n: number, tripId = trip().id): Schemas['StockChange'] => ({
      id: `0190a0b0-0000-7000-8000-0000000000e${n}`,
      kind: 'purchase',
      tripId,
      ingredientId: '0190a0b0-0000-7000-8000-0000000000d1',
      quantity: 1,
      version: 1,
      ...meta
    });
    const manual: Schemas['StockChange'] = {
      id: '0190a0b0-0000-7000-8000-0000000000e9',
      kind: 'add',
      ingredientId: '0190a0b0-0000-7000-8000-0000000000d1',
      quantity: 1,
      at: '2026-12-26T09:00',
      version: 1,
      ...meta
    };
    const otherTrip = '0190a0b0-0000-7000-8000-0000000000f9';

    async function confirmFor(stockChanges: Schemas['StockChange'][]) {
      const { user } = await setup({ mode: 'edit', tripId: trip().id }, [trip()], stockChanges);
      await user.click(screen.getByRole('button', { name: t('trips.sheet.delete') }));
      return screen.getByRole('dialog', { name: 'Delete Big shop?' });
    }

    it('says nothing of purchases with none on this trip', async () => {
      const confirm = await confirmFor([manual, purchase(1, otherTrip)]);

      expect(within(confirm).getByText(t('trips.sheet.deleteMessage'))).toBeTruthy();
    });

    it('counts 1 recorded purchase', async () => {
      const confirm = await confirmFor([manual, purchase(1), purchase(2, otherTrip)]);

      expect(
        within(confirm).getByText(/Its 1 recorded purchase will stop counting\./)
      ).toBeTruthy();
    });

    it('counts 3 recorded purchases', async () => {
      const confirm = await confirmFor([purchase(1), purchase(2), purchase(3)]);

      expect(
        within(confirm).getByText(/Its 3 recorded purchases will stop counting\./)
      ).toBeTruthy();
    });
  });

  it('stays closed for a trip that doesn’t exist', async () => {
    await setup({ mode: 'edit', tripId: '0190a0b0-0000-7000-8000-0000000000ee' });

    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('has no Delete when adding', async () => {
    await setup({ mode: 'new' });

    expect(screen.queryByRole('button', { name: t('trips.sheet.delete') })).toBeNull();
  });

  it('saves an edit reopened while its create is in flight, with no conflict', async () => {
    const { view, user, reply, writes, store, toasts } = await setup({ mode: 'new' });
    let respond: (response: Response) => void = () => undefined;
    reply('PUT', new Promise<Response>((resolve) => (respond = resolve)), stored);
    await user.click(save());
    await expect.poll(writes).toHaveLength(1);
    const id = store.facts?.trips[0]?.id ?? '';

    await view.rerender({ request: { mode: 'edit', tripId: id } });
    await user.clear(field(t('trips.sheet.name')));
    await user.type(field(t('trips.sheet.name')), 'Big shop');
    await user.click(save());
    const [created] = writes();
    respond(stored(created as SentRequest));
    await expect.poll(writes).toHaveLength(2);

    expect(writes()[1]?.body).toMatchObject({ name: 'Big shop', version: 1 });
    await expect
      .poll(() => store.facts?.trips.find((item) => item.id === id))
      .toMatchObject({ name: 'Big shop', version: 2 });
    expect(toasts.items).toEqual([]);
  });

  describe('with unsaved edits', () => {
    const editTrip = { mode: 'edit', tripId: trip().id } as const;

    it('asks before a link after an edit', async () => {
      const { user } = await setup(editTrip, [trip()]);

      await user.type(field(t('trips.sheet.name')), '!');

      expect(await navigate()).toBe(true);
      const dialog = leaveDialog() as HTMLElement;
      expect(dialog).not.toBeNull();
      expect(within(dialog).getByText(t('trips.sheet.leaveMessage'))).toBeTruthy();
    });

    it('doesn’t ask before a link with no edit', async () => {
      await setup(editTrip, [trip()]);

      expect(await navigate()).toBe(false);
      expect(leaveDialog()).toBeNull();
    });

    it('doesn’t ask once an edit is undone', async () => {
      const { user } = await setup(editTrip, [trip()]);

      await user.click(sectionBox('produce'));
      await user.click(sectionBox('produce'));
      // A space added and taken off; trailing spaces aren't sent either.
      await user.type(field(t('trips.sheet.name')), ' ');

      expect(await navigate()).toBe(false);
    });

    it('doesn’t ask for a new trip’s defaults alone, or None then All', async () => {
      const { user } = await setup({ mode: 'new' });

      expect(await navigate()).toBe(false);
      await user.click(screen.getByRole('button', { name: t('trips.sheet.noneLabel') }));
      await user.click(screen.getByRole('button', { name: t('trips.sheet.allLabel') }));
      expect(await navigate()).toBe(false);
      await user.click(sectionBox('dairy'));
      expect(await navigate()).toBe(true);
    });

    it('closes on Escape after an edit without asking', async () => {
      const { user } = await setup(editTrip, [trip()]);
      await user.type(field(t('trips.sheet.name')), '!');

      await user.keyboard('{Escape}');

      expect(leaveDialog()).toBeNull();
      expect(screen.queryByRole('dialog')).toBeNull();
      expect(await navigate()).toBe(false);
    });

    it('closes on Cancel after an edit without asking', async () => {
      const { user } = await setup(editTrip, [trip()]);
      await user.type(field(t('trips.sheet.name')), '!');

      await user.click(screen.getByRole('button', { name: t('trips.sheet.cancel') }));

      expect(leaveDialog()).toBeNull();
      expect(screen.queryByRole('dialog')).toBeNull();
      expect(await navigate()).toBe(false);
    });

    it('doesn’t ask before a link after Save', async () => {
      const { user, reply } = await setup(editTrip, [trip()]);
      reply('PUT', stored);
      await user.type(field(t('trips.sheet.name')), '!');

      await user.click(save());

      expect(screen.queryByRole('dialog')).toBeNull();
      expect(await navigate()).toBe(false);
    });
  });
});
