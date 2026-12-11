import '#lib/test/dialog.js';
import type { BeforeNavigate } from '$app/navigation';
import { render, screen, within } from '@testing-library/svelte';
import userEvent from '@testing-library/user-event';
import { onDestroy, tick } from 'svelte';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Schemas } from '#lib/api/client.js';
import { t } from '#lib/i18n/en.js';
import { loadedCatalogue, recipe } from '#lib/test/catalogue.js';
import { apiError, facts, holidayId, json, loadedHoliday, meta } from '#lib/test/holiday.js';
import AttendeeList from './AttendeeList.svelte';

/** The navigation hooks of the leave guards rendered now, and where a guard sends the user. */
const navigation = vi.hoisted(() => ({
  guards: new Set<(navigation: BeforeNavigate) => void>(),
  goto: vi.fn(() => Promise.resolve())
}));
vi.mock('$app/navigation', () => ({
  beforeNavigate: (guard: (navigation: BeforeNavigate) => void) => {
    navigation.guards.add(guard);
    onDestroy(() => navigation.guards.delete(guard));
  },
  goto: navigation.goto
}));
beforeEach(() => {
  navigation.goto.mockClear();
});

/** Follows a link to another page, as SvelteKit would, and says whether a guard cancelled it. */
async function navigate() {
  const cancel = vi.fn();
  const at = (pathname: string) => ({
    url: new URL(pathname, 'http://localhost'),
    params: {},
    route: { id: null }
  });
  for (const guard of navigation.guards)
    guard({
      type: 'link',
      from: at(`/holidays/${holidayId}/people`),
      to: at(`/holidays/${holidayId}/plan`),
      willUnload: false,
      complete: Promise.resolve(),
      cancel
    } as unknown as BeforeNavigate); // Only what the guard reads.
  await tick();
  return cancel.mock.calls.length > 0;
}
const leaveDialog = () => screen.queryByRole('dialog', { name: t('unsaved.heading') });

const annId = '0190a0b0-0000-7000-8000-0000000000a1';
const ann: Schemas['Attendee'] = {
  id: annId,
  name: 'Ann',
  awayDates: [],
  dietaryNeeds: [],
  note: '',
  version: 2,
  ...meta
};
const path = (id: string) => `/holidays/${holidayId}/attendees/${id}`;
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

async function setup(attendees = [ann], meals: Schemas['Meal'][] = []) {
  const env = await loadedHoliday(facts({ attendees, meals }));
  render(AttendeeList, { store: env.store });
  return { ...env, user: userEvent.setup() };
}

const list = () => screen.getByRole('list', { name: t('people.attendees.heading') });

describe('AttendeeList', () => {
  it('lists the attendees', async () => {
    await setup();

    expect(within(list()).getByText('Ann')).toBeTruthy();
  });

  it('shows an empty state', async () => {
    await setup([]);

    expect(screen.getByText(t('people.attendees.empty'))).toBeTruthy();
  });

  it('adds an attendee with a new UUIDv7, and clears the field', async () => {
    const { user, reply, requests } = await setup([]);
    reply('PUT', (request) =>
      json(200, {
        id: request.path.split('/').at(-1),
        name: 'Bob',
        awayDates: [],
        dietaryNeeds: [],
        note: '',
        version: 1,
        ...meta
      })
    );
    const field = screen.getByLabelText(t('people.attendees.newName'));

    await user.type(field, '  Bob ');
    await user.click(screen.getByRole('button', { name: t('people.attendees.add') }));

    expect(requests).toHaveLength(1);
    const [request] = requests;
    expect(request?.method).toBe('PUT');
    const id = request?.path.split('/').at(-1) ?? '';
    expect(id).toMatch(uuid);
    expect(request?.body).toEqual({
      name: 'Bob',
      awayDates: [],
      dietaryNeeds: [],
      note: '',
      version: 0
    });
    expect(within(list()).getByText('Bob')).toBeTruthy();
    expect((field as HTMLInputElement).value).toBe('');
  });

  it('won’t add an empty name, and says why', async () => {
    const { user, requests } = await setup([]);

    await user.click(screen.getByRole('button', { name: t('people.attendees.add') }));

    const field = screen.getByLabelText(t('people.attendees.newName'));
    expect(field.getAttribute('aria-invalid')).toBe('true');
    const errorId = field.getAttribute('aria-describedby') ?? '';
    expect(document.getElementById(errorId)?.textContent).toBe(t('people.nameRequired'));
    expect(requests).toHaveLength(0);
  });

  it('labels the edit button Edit, naming the attendee', async () => {
    await setup();
    const button = screen.getByRole('button', { name: 'Edit Ann' });
    expect(button.textContent?.trim()).toBe('Edit');
  });

  it('renames inline with Enter, sending the version it read', async () => {
    const { user, reply, requests } = await setup();
    reply(`PUT ${path(annId)}`, json(200, { ...ann, name: 'Annie', version: 3 }));

    await user.click(
      screen.getByRole('button', { name: t('people.attendees.editLabel', { name: 'Ann' }) })
    );
    const field = screen.getByLabelText(t('people.attendees.renameField', { name: 'Ann' }));
    expect(document.activeElement).toBe(field);
    await user.clear(field);
    await user.type(field, 'Annie{Enter}');

    expect(requests).toEqual([
      {
        method: 'PUT',
        path: path(annId),
        body: { name: 'Annie', awayDates: [], dietaryNeeds: [], note: '', version: 2 }
      }
    ]);
    expect(within(list()).getByText('Annie')).toBeTruthy();
    expect(document.activeElement).toBe(
      screen.getByRole('button', { name: t('people.attendees.editLabel', { name: 'Annie' }) })
    );
  });

  it('keeps the away dates and dietary needs when renaming', async () => {
    const awayDates = [{ from: '2026-12-28', to: '2026-12-29' }];
    const dietaryNeeds: Schemas['DietaryNeed'][] = ['vegetarian'];
    const { user, reply, requests } = await setup([{ ...ann, awayDates, dietaryNeeds }]);
    reply(
      `PUT ${path(annId)}`,
      json(200, { ...ann, awayDates, dietaryNeeds, name: 'Annie', version: 3 })
    );

    await user.click(
      screen.getByRole('button', { name: t('people.attendees.editLabel', { name: 'Ann' }) })
    );
    const field = screen.getByLabelText(t('people.attendees.renameField', { name: 'Ann' }));
    await user.clear(field);
    await user.type(field, 'Annie{Enter}');

    expect(requests[0]?.body).toEqual({
      name: 'Annie',
      awayDates,
      dietaryNeeds,
      note: '',
      version: 2
    });
  });

  it('cancels a rename with Escape', async () => {
    const { user, requests } = await setup();

    await user.click(
      screen.getByRole('button', { name: t('people.attendees.editLabel', { name: 'Ann' }) })
    );
    await user.type(
      screen.getByLabelText(t('people.attendees.renameField', { name: 'Ann' })),
      'xyz{Escape}'
    );

    expect(requests).toHaveLength(0);
    expect(within(list()).getByText('Ann')).toBeTruthy();
    expect(document.activeElement).toBe(
      screen.getByRole('button', { name: t('people.attendees.editLabel', { name: 'Ann' }) })
    );
  });

  it('cancels a rename with the Cancel button', async () => {
    const { user, requests } = await setup();

    await user.click(
      screen.getByRole('button', { name: t('people.attendees.editLabel', { name: 'Ann' }) })
    );
    await user.click(screen.getByRole('button', { name: t('people.attendees.cancel') }));

    expect(requests).toHaveLength(0);
    expect(screen.queryByLabelText(t('people.attendees.renameField', { name: 'Ann' }))).toBeNull();
  });

  it('deletes after confirming', async () => {
    const { user, reply, requests } = await setup();
    reply(`DELETE ${path(annId)}`, new Response(null, { status: 204 }));

    await user.click(
      screen.getByRole('button', { name: t('people.attendees.deleteLabel', { name: 'Ann' }) })
    );
    const dialog = screen.getByRole('dialog', {
      name: t('people.attendees.deleteHeading', { name: 'Ann' })
    });
    await user.click(
      within(dialog).getByRole('button', { name: t('people.attendees.deleteConfirm') })
    );

    expect(requests).toEqual([{ method: 'DELETE', path: path(annId), body: undefined }]);
    expect(screen.queryByText('Ann')).toBeNull();
  });

  it('keeps the attendee when the delete is cancelled', async () => {
    const { user, requests } = await setup();

    await user.click(
      screen.getByRole('button', { name: t('people.attendees.deleteLabel', { name: 'Ann' }) })
    );
    await user.click(screen.getByRole('button', { name: t('confirm.cancel') }));

    expect(requests).toHaveLength(0);
    expect(within(list()).getByText('Ann')).toBeTruthy();
  });

  it('shows the other person’s version after a conflicting rename', async () => {
    const { user, reply, toasts } = await setup();
    reply(
      `PUT ${path(annId)}`,
      apiError(409, 'version-conflict', 'conflict', { ...ann, name: 'Anna', version: 3 })
    );

    await user.click(
      screen.getByRole('button', { name: t('people.attendees.editLabel', { name: 'Ann' }) })
    );
    const field = screen.getByLabelText(t('people.attendees.renameField', { name: 'Ann' }));
    await user.clear(field);
    await user.type(field, 'Annie{Enter}');

    expect(within(list()).getByText('Anna')).toBeTruthy();
    expect(toasts.items[0]?.action?.label).toBe(t('mutate.refreshHoliday'));
  });
});

describe('AttendeeList, deleting someone who eats meals', () => {
  const bob = {
    id: '0190a0b0-0000-7000-8000-0000000000a2',
    name: 'Bob',
    awayDates: [],
    dietaryNeeds: [],
    note: '',
    version: 1,
    ...meta
  };
  const meal = (n: number, name: string, eaters: string[][]): Schemas['Meal'] => ({
    id: `0190a0b0-0000-7000-8000-0000000000c${n}`,
    name,
    slot: 'dinner',
    recipeId: null,
    mealtimes: eaters.map((attendeeIds, day) => ({
      id: `0190a0b0-0000-7000-8000-000000000${n}d${day}`,
      at: `2027-01-0${day + 1}T18:30`,
      attendeeIds,
      cookIds: [],
      helpYourself: false
    })),
    version: n + 1,
    ...meta
  });
  const feast = meal(1, 'Feast', [[annId, bob.id]]);
  const picnic = meal(2, 'Picnic', [[bob.id], [annId]]);
  const supper = meal(3, 'Supper', [[bob.id]]);
  const mealPath = (id: string) => `/holidays/${holidayId}/meals/${id}`;
  const echo = (request: { path: string; body: unknown }) => {
    const body = request.body as Schemas['MealInput'];
    return json(200, {
      ...body,
      id: request.path.split('/').at(-1),
      version: (body.version ?? 0) + 1,
      ...meta
    });
  };

  async function askToDelete() {
    const env = await setup([ann, bob], [feast, picnic, supper]);
    await env.user.click(
      screen.getByRole('button', { name: t('people.attendees.deleteLabel', { name: 'Ann' }) })
    );
    const dialog = screen.getByRole('dialog', {
      name: t('people.attendees.deleteHeading', { name: 'Ann' })
    });
    const confirm = () =>
      env.user.click(
        within(dialog).getByRole('button', { name: t('people.attendees.deleteConfirm') })
      );
    return { ...env, dialog, confirm };
  }

  it('lists the meals they’re eating before deleting', async () => {
    const { dialog } = await askToDelete();

    expect(
      within(dialog).getByText(t('people.attendees.deleteMealsMessage', { name: 'Ann' }))
    ).toBeTruthy();
    const meals = within(within(dialog).getByRole('list')).getAllByRole('listitem');
    expect(meals.map((item) => item.textContent?.trim())).toEqual(['Feast', 'Picnic']);
  });

  it('takes them off each meal with one PUT per meal, then deletes them', async () => {
    const { reply, requests, confirm, store } = await askToDelete();
    reply('PUT', echo, echo);
    reply(`DELETE ${path(annId)}`, new Response(null, { status: 204 }));

    await confirm();

    await vi.waitFor(() => expect(requests).toHaveLength(3));
    expect(requests.map((request) => `${request.method} ${request.path}`)).toEqual([
      `PUT ${mealPath(feast.id)}`,
      `PUT ${mealPath(picnic.id)}`,
      `DELETE ${path(annId)}`
    ]);
    expect(requests[0]?.body).toEqual({
      name: 'Feast',
      slot: 'dinner',
      recipeId: null,
      mealtimes: [{ ...feast.mealtimes[0], attendeeIds: [bob.id] }],
      version: feast.version
    });
    expect((requests[1]?.body as Schemas['MealInput']).mealtimes).toEqual([
      picnic.mealtimes[0],
      { ...picnic.mealtimes[1], attendeeIds: [] }
    ]);
    expect(requests[1]?.body).toMatchObject({ version: picnic.version });
    await vi.waitFor(() => expect(within(list()).queryByText('Ann')).toBeNull());
    expect(store.facts?.meals.map((m) => m.mealtimes.flatMap((mt) => mt.attendeeIds))).toEqual([
      [bob.id],
      [bob.id],
      [bob.id]
    ]);
  });

  it('stops before the delete when a meal can’t be saved', async () => {
    const { reply, requests, confirm } = await askToDelete();
    reply('PUT', echo, apiError(409, 'version-conflict', 'x', { ...picnic, version: 9 }));

    await confirm();

    expect(
      await screen.findByText(
        t('people.attendees.deleteMealsFailed', { name: 'Ann', meal: 'Picnic' })
      )
    ).toBeTruthy();
    expect(requests.map((request) => request.method)).toEqual(['PUT', 'PUT']);
    expect(within(list()).getByText('Ann')).toBeTruthy();
  });

  it('deletes someone who eats no meals at once, as before', async () => {
    const { user, reply, requests } = await setup([ann, bob], [supper]);
    reply(`DELETE ${path(annId)}`, new Response(null, { status: 204 }));

    await user.click(
      screen.getByRole('button', { name: t('people.attendees.deleteLabel', { name: 'Ann' }) })
    );
    const dialog = screen.getByRole('dialog', {
      name: t('people.attendees.deleteHeading', { name: 'Ann' })
    });
    expect(within(dialog).queryByRole('list')).toBeNull();
    await user.click(
      within(dialog).getByRole('button', { name: t('people.attendees.deleteConfirm') })
    );

    expect(requests).toEqual([{ method: 'DELETE', path: path(annId), body: undefined }]);
  });
});

describe('AttendeeList, deleting someone who eats nameless meals', () => {
  const pancakes = recipe('Pancakes');
  const nameless = (n: number, recipeId: string | null, days: number[]): Schemas['Meal'] => ({
    id: `0190a0b0-0000-7000-8000-0000000000c${n}`,
    name: '',
    slot: 'breakfast',
    recipeId,
    mealtimes: days.map((day) => ({
      id: `0190a0b0-0000-7000-8000-000000000${n}d${day}`,
      at: `2027-01-0${day}T08:00`,
      attendeeIds: [annId],
      cookIds: [],
      helpYourself: false
    })),
    version: 1,
    ...meta
  });
  const series = nameless(1, pancakes.id, [2, 3, 5]);
  const toast = nameless(2, null, [4]);

  async function askToDelete() {
    const env = await loadedHoliday(facts({ attendees: [ann], meals: [series, toast] }));
    const catalogue = await loadedCatalogue({ recipes: [pancakes] });
    render(AttendeeList, { store: env.store, catalogue: catalogue.store });
    const user = userEvent.setup();
    await user.click(
      screen.getByRole('button', { name: t('people.attendees.deleteLabel', { name: 'Ann' }) })
    );
    const dialog = screen.getByRole('dialog', {
      name: t('people.attendees.deleteHeading', { name: 'Ann' })
    });
    return { ...env, user, dialog };
  }

  it('lists each nameless meal by its recipe or slot, with its slot and days', async () => {
    const { dialog } = await askToDelete();

    const meals = within(within(dialog).getByRole('list')).getAllByRole('listitem');
    expect(meals.map((item) => item.textContent?.trim())).toEqual([
      'Pancakes · Breakfast, 2–5 Jan',
      'Breakfast, Mon 4 Jan'
    ]);
  });

  it('names the nameless meal that couldn’t be saved', async () => {
    const { reply, user, dialog } = await askToDelete();
    reply('PUT', apiError(409, 'version-conflict', 'x', { ...series, version: 9 }));

    await user.click(
      within(dialog).getByRole('button', { name: t('people.attendees.deleteConfirm') })
    );

    expect(
      await screen.findByText(
        t('people.attendees.deleteMealsFailed', {
          name: 'Ann',
          meal: 'Pancakes · Breakfast, 2–5 Jan'
        })
      )
    ).toBeTruthy();
  });
});

describe('AttendeeList, away dates', () => {
  const away = (name: string) =>
    screen.getByRole('list', { name: t('people.attendees.away.list', { name }) });
  const addButton = (name: string) =>
    screen.getByRole('button', { name: t('people.attendees.away.addLabel', { name }) });

  it('lists an attendee’s away dates', async () => {
    await setup([{ ...ann, awayDates: [{ from: '2026-12-28', to: '2026-12-30' }] }]);

    expect(
      within(away('Ann')).getByText(t('people.attendees.away.range', { dates: '28–30 Dec' }))
    ).toBeTruthy();
  });

  it('shows no list without away dates', async () => {
    await setup();

    expect(
      screen.queryByRole('list', { name: t('people.attendees.away.list', { name: 'Ann' }) })
    ).toBeNull();
  });

  it('adds away dates in date order, sending the version it read', async () => {
    const awayDates = [{ from: '2027-01-01', to: '2027-01-02' }];
    const { user, reply, requests } = await setup([{ ...ann, awayDates }]);
    const sent = [
      { from: '2026-12-28', to: '2026-12-29' },
      { from: '2027-01-01', to: '2027-01-02' }
    ];
    reply(`PUT ${path(annId)}`, json(200, { ...ann, awayDates: sent, version: 3 }));

    await user.click(addButton('Ann'));
    const group = screen.getByRole('group', {
      name: t('people.attendees.away.legend', { name: 'Ann' })
    });
    const from = within(group).getByLabelText(t('people.attendees.away.from'));
    expect(document.activeElement).toBe(from);
    await user.type(from, '2026-12-28');
    const to = within(group).getByLabelText(t('people.attendees.away.to'));
    await user.clear(to);
    await user.type(to, '2026-12-29');
    await user.click(within(group).getByRole('button', { name: t('people.attendees.away.save') }));

    expect(requests).toEqual([
      {
        method: 'PUT',
        path: path(annId),
        body: { name: 'Ann', awayDates: sent, dietaryNeeds: [], note: '', version: 2 }
      }
    ]);
    expect(
      within(away('Ann'))
        .getAllByRole('listitem')
        .map((item) => item.textContent?.trim())
    ).toEqual([expect.stringContaining('28–29 Dec'), expect.stringContaining('1–2 Jan')]);
    expect(document.activeElement).toBe(addButton('Ann'));
  });

  it('fills the to date from the from date', async () => {
    const { user } = await setup();

    await user.click(addButton('Ann'));
    await user.type(screen.getByLabelText(t('people.attendees.away.from')), '2026-12-28');

    expect(screen.getByLabelText<HTMLInputElement>(t('people.attendees.away.to')).value).toBe(
      '2026-12-28'
    );
  });

  it('won’t add a to date before the from date, and says why', async () => {
    const { user, requests } = await setup();

    await user.click(addButton('Ann'));
    await user.type(screen.getByLabelText(t('people.attendees.away.from')), '2026-12-28');
    const to = screen.getByLabelText(t('people.attendees.away.to'));
    await user.clear(to);
    await user.type(to, '2026-12-27');
    await user.click(screen.getByRole('button', { name: t('people.attendees.away.save') }));

    expect(to.getAttribute('aria-invalid')).toBe('true');
    expect(document.getElementById(to.getAttribute('aria-describedby') ?? '')?.textContent).toBe(
      t('people.attendees.away.toBeforeFrom')
    );
    expect(requests).toHaveLength(0);
  });

  it('won’t add without dates', async () => {
    const { user, requests } = await setup();

    await user.click(addButton('Ann'));
    await user.click(screen.getByRole('button', { name: t('people.attendees.away.save') }));

    const from = screen.getByLabelText(t('people.attendees.away.from'));
    expect(from.getAttribute('aria-invalid')).toBe('true');
    expect(document.activeElement).toBe(from);
    expect(requests).toHaveLength(0);
  });

  it('cancels with Escape, back on the add button', async () => {
    const { user, requests } = await setup();

    await user.click(addButton('Ann'));
    await user.type(screen.getByLabelText(t('people.attendees.away.from')), '2026-12-28{Escape}');

    expect(screen.queryByLabelText(t('people.attendees.away.from'))).toBeNull();
    expect(document.activeElement).toBe(addButton('Ann'));
    expect(requests).toHaveLength(0);
  });

  it('removes away dates, keeping the dietary needs', async () => {
    const awayDates = [
      { from: '2026-12-28', to: '2026-12-28' },
      { from: '2027-01-01', to: '2027-01-02' }
    ];
    const dietaryNeeds: Schemas['DietaryNeed'][] = ['lactose-intolerant'];
    const { user, reply, requests } = await setup([{ ...ann, awayDates, dietaryNeeds }]);
    reply(
      `PUT ${path(annId)}`,
      json(200, { ...ann, awayDates: awayDates.slice(1), dietaryNeeds, version: 3 })
    );

    await user.click(
      screen.getByRole('button', {
        name: t('people.attendees.away.removeLabel', { name: 'Ann', dates: '28 Dec' })
      })
    );

    expect(requests).toEqual([
      {
        method: 'PUT',
        path: path(annId),
        body: { name: 'Ann', awayDates: awayDates.slice(1), dietaryNeeds, note: '', version: 2 }
      }
    ]);
    expect(within(away('Ann')).getAllByRole('listitem')).toHaveLength(1);
    expect(document.activeElement).toBe(addButton('Ann'));
  });
});

describe('AttendeeList, repeated away dates', () => {
  it('lists a range stored twice without breaking, and removing takes both', async () => {
    const range = { from: '2026-12-28', to: '2026-12-28' };
    const { user, reply, requests } = await setup([{ ...ann, awayDates: [range, range] }]);
    reply(
      `PUT ${path(annId)}`,
      json(200, { ...ann, awayDates: [], dietaryNeeds: [], note: '', version: 3 })
    );

    const away = screen.getByRole('list', {
      name: t('people.attendees.away.list', { name: 'Ann' })
    });
    expect(within(away).getAllByRole('listitem')).toHaveLength(2);

    const [remove] = within(away).getAllByRole('button', {
      name: t('people.attendees.away.removeLabel', { name: 'Ann', dates: '28 Dec' })
    });
    if (remove) await user.click(remove);
    expect(requests[0]?.body).toEqual({
      name: 'Ann',
      awayDates: [],
      dietaryNeeds: [],
      note: '',
      version: 2
    });
  });
});

describe('AttendeeList, dietary needs', () => {
  const needs = (name: string) =>
    screen.getByRole('group', { name: t('people.attendees.diet.legend', { name }) });

  it('has a checkbox per need, ticked for the attendee’s needs', async () => {
    await setup([{ ...ann, dietaryNeeds: ['lactose-intolerant'] }]);

    const boxes = within(needs('Ann')).getAllByRole<HTMLInputElement>('checkbox');
    expect(boxes.map((box) => [box.labels?.[0]?.textContent?.trim(), box.checked])).toEqual([
      [t('dietaryNeeds.vegetarian'), false],
      [t('dietaryNeeds.lactose-intolerant'), true]
    ]);
  });

  it('ticks a need, keeping the away dates and sending the version it read', async () => {
    const awayDates = [{ from: '2026-12-28', to: '2026-12-30' }];
    const { user, reply, requests } = await setup([
      { ...ann, awayDates, dietaryNeeds: ['lactose-intolerant'] }
    ]);
    const sent: Schemas['DietaryNeed'][] = ['vegetarian', 'lactose-intolerant'];
    reply(`PUT ${path(annId)}`, json(200, { ...ann, awayDates, dietaryNeeds: sent, version: 3 }));

    await user.click(
      within(needs('Ann')).getByRole('checkbox', { name: t('dietaryNeeds.vegetarian') })
    );

    expect(requests).toEqual([
      {
        method: 'PUT',
        path: path(annId),
        body: { name: 'Ann', awayDates, dietaryNeeds: sent, note: '', version: 2 }
      }
    ]);
    expect(
      within(needs('Ann')).getByRole<HTMLInputElement>('checkbox', {
        name: t('dietaryNeeds.vegetarian')
      }).checked
    ).toBe(true);
  });

  it('unticks a need', async () => {
    const { user, reply, requests } = await setup([
      { ...ann, dietaryNeeds: ['vegetarian', 'lactose-intolerant'] }
    ]);
    reply(
      `PUT ${path(annId)}`,
      json(200, { ...ann, dietaryNeeds: ['lactose-intolerant'], version: 3 })
    );

    await user.click(
      within(needs('Ann')).getByRole('checkbox', { name: t('dietaryNeeds.vegetarian') })
    );

    expect(requests[0]?.body).toEqual({
      name: 'Ann',
      awayDates: [],
      dietaryNeeds: ['lactose-intolerant'],
      note: '',
      version: 2
    });
  });

  it('shows the needs only as their ticked checkboxes, with no summary line', async () => {
    await setup([
      {
        ...ann,
        awayDates: [{ from: '2026-12-28', to: '2026-12-30' }],
        dietaryNeeds: ['lactose-intolerant', 'vegetarian']
      }
    ]);

    expect(within(list()).getAllByText(t('dietaryNeeds.vegetarian'))).toHaveLength(1);
    expect(within(list()).getAllByText(t('dietaryNeeds.lactose-intolerant'))).toHaveLength(1);
    expect(within(list()).queryByText(/·/)).toBeNull();
    expect(
      within(list()).getAllByText(t('people.attendees.away.range', { dates: '28–30 Dec' }))
    ).toHaveLength(1);
  });
});

describe('AttendeeList, initials', () => {
  const renameButton = (name: string) =>
    screen.getByRole('button', { name: t('people.attendees.editLabel', { name }) });
  const initialsField = () =>
    screen.getByLabelText<HTMLInputElement>(t('people.attendees.initialsField'));

  it('shows each attendee’s icon, named with their full name', async () => {
    await setup([{ ...ann, name: 'Ann Lee' }]);

    const icon = within(list()).getByRole('img', { name: 'Ann Lee' });
    expect(icon.textContent?.trim()).toBe('AL');
  });

  it('shows the automatic initials as the placeholder, and custom ones as the value', async () => {
    const { user } = await setup([{ ...ann, name: 'Ann Lee', initials: 'an' }]);

    await user.click(renameButton('Ann Lee'));

    expect(initialsField().placeholder).toBe('AL');
    expect(initialsField().value).toBe('an');
    const name = screen.getByLabelText(t('people.attendees.renameField', { name: 'Ann Lee' }));
    await user.clear(name);
    await user.type(name, 'Bea Ng');
    expect(initialsField().placeholder).toBe('BN');
  });

  it('saves the initials typed', async () => {
    const { user, reply, requests } = await setup();
    reply(`PUT ${path(annId)}`, json(200, { ...ann, initials: 'jl', version: 3 }));

    await user.click(renameButton('Ann'));
    await user.type(initialsField(), ' jl {Enter}');

    expect(requests).toEqual([
      {
        method: 'PUT',
        path: path(annId),
        body: { name: 'Ann', initials: 'jl', awayDates: [], dietaryNeeds: [], note: '', version: 2 }
      }
    ]);
    expect(within(list()).getByRole('img', { name: 'Ann' }).textContent?.trim()).toBe('JL');
  });

  it('sends no initials when the field is blank', async () => {
    const { user, reply, requests } = await setup([{ ...ann, initials: 'an' }]);
    reply(`PUT ${path(annId)}`, json(200, { ...ann, version: 3 }));

    await user.click(renameButton('Ann'));
    await user.clear(initialsField());
    await user.type(initialsField(), '{Enter}');

    expect(requests).toHaveLength(1);
    expect(requests[0]?.body).not.toHaveProperty('initials');
  });

  it('keeps cleared initials cleared when a dietary need changes before the save finishes', async () => {
    const { user, reply, requests } = await setup([{ ...ann, name: 'Ann Lee', initials: 'an' }]);
    let answer: (response: Response) => void = () => undefined;
    reply(
      `PUT ${path(annId)}`,
      new Promise<Response>((resolve) => (answer = resolve)),
      json(200, { ...ann, name: 'Ann Lee', dietaryNeeds: ['vegetarian'], version: 4 })
    );

    await user.click(renameButton('Ann Lee'));
    await user.clear(initialsField());
    await user.type(initialsField(), '{Enter}');
    await user.click(screen.getByRole('checkbox', { name: t('dietaryNeeds.vegetarian') }));
    answer(json(200, { ...ann, name: 'Ann Lee', version: 3 }));

    await vi.waitFor(() => expect(requests).toHaveLength(2));
    expect(requests[1]?.body).toEqual({
      name: 'Ann Lee',
      awayDates: [],
      dietaryNeeds: ['vegetarian'],
      note: '',
      version: 3
    });
    await vi.waitFor(() =>
      expect(within(list()).getByRole('img', { name: 'Ann Lee' }).textContent?.trim()).toBe('AL')
    );
  });

  it('won’t save invalid initials, and says why', async () => {
    const { user, requests } = await setup();

    await user.click(renameButton('Ann'));
    await user.type(initialsField(), 'J.{Enter}');

    const field = initialsField();
    expect(field.getAttribute('aria-invalid')).toBe('true');
    expect(document.getElementById(field.getAttribute('aria-describedby') ?? '')?.textContent).toBe(
      t('people.initialsInvalid')
    );
    expect(requests).toHaveLength(0);
  });

  it('keeps the initials when renaming', async () => {
    const { user, reply, requests } = await setup([{ ...ann, initials: 'an' }]);
    reply(`PUT ${path(annId)}`, json(200, { ...ann, initials: 'an', name: 'Annie', version: 3 }));

    await user.click(renameButton('Ann'));
    const field = screen.getByLabelText(t('people.attendees.renameField', { name: 'Ann' }));
    await user.clear(field);
    await user.type(field, 'Annie{Enter}');

    expect(requests[0]?.body).toEqual({
      name: 'Annie',
      initials: 'an',
      awayDates: [],
      dietaryNeeds: [],
      note: '',
      version: 2
    });
  });

  it('keeps the initials when a dietary need changes', async () => {
    const { user, reply, requests } = await setup([{ ...ann, initials: 'an' }]);
    reply(
      `PUT ${path(annId)}`,
      json(200, { ...ann, initials: 'an', dietaryNeeds: ['vegetarian'], version: 3 })
    );

    await user.click(screen.getByRole('checkbox', { name: t('dietaryNeeds.vegetarian') }));

    expect(requests[0]?.body).toEqual({
      name: 'Ann',
      initials: 'an',
      awayDates: [],
      dietaryNeeds: ['vegetarian'],
      note: '',
      version: 2
    });
  });

  it('keeps the initials when away dates change', async () => {
    const awayDates = [{ from: '2026-12-28', to: '2026-12-28' }];
    const { user, reply, requests } = await setup([{ ...ann, initials: 'an', awayDates }]);
    reply(`PUT ${path(annId)}`, json(200, { ...ann, initials: 'an', version: 3 }));

    await user.click(
      screen.getByRole('button', {
        name: t('people.attendees.away.removeLabel', { name: 'Ann', dates: '28 Dec' })
      })
    );

    expect(requests[0]?.body).toEqual({
      name: 'Ann',
      initials: 'an',
      awayDates: [],
      dietaryNeeds: [],
      note: '',
      version: 2
    });
  });
});

describe('AttendeeList, a save the server rejects', () => {
  const renameButton = (name: string) =>
    screen.getByRole('button', { name: t('people.attendees.editLabel', { name }) });
  const nameField = (name: string) =>
    screen.getByLabelText<HTMLInputElement>(t('people.attendees.renameField', { name }));
  const initialsField = () =>
    screen.getByLabelText<HTMLInputElement>(t('people.attendees.initialsField'));

  it('shows the error, keeps the form open with what was typed, and not the new initials', async () => {
    const { user, reply, toasts } = await setup();
    // API Gateway's request validator answers like this.
    reply(`PUT ${path(annId)}`, json(400, { message: 'Invalid request body' }));

    await user.click(renameButton('Ann'));
    await user.clear(nameField('Ann'));
    await user.type(nameField('Ann'), 'Annie');
    await user.type(initialsField(), 'jl{Enter}');

    expect(toasts.items).toHaveLength(1);
    expect(toasts.items[0]?.kind).toBe('error');
    expect(toasts.items[0]?.message).toContain('Invalid request body');
    expect(await screen.findByRole('alert')).toHaveProperty(
      'textContent',
      t('people.attendees.saveFailed', { name: 'Ann' })
    );
    expect(nameField('Ann').value).toBe('Annie');
    expect(initialsField().value).toBe('jl');
    expect(within(list()).queryByText('JL')).toBeNull();

    await user.click(screen.getByRole('button', { name: t('people.attendees.cancel') }));
    expect(within(list()).getByRole('img', { name: 'Ann' }).textContent?.trim()).toBe('A');
    expect(within(list()).queryByText('JL')).toBeNull();
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('closes the form after a conflict, showing the other person’s version', async () => {
    const { user, reply } = await setup();
    reply(
      `PUT ${path(annId)}`,
      apiError(409, 'version-conflict', 'conflict', { ...ann, name: 'Anna', version: 3 })
    );

    await user.click(renameButton('Ann'));
    await user.type(initialsField(), 'jl{Enter}');

    expect(within(list()).getByText('Anna')).toBeTruthy();
    expect(screen.queryByLabelText(t('people.attendees.initialsField'))).toBeNull();
  });
});

describe('AttendeeList, person note', () => {
  const renameButton = (name: string) =>
    screen.getByRole('button', { name: t('people.attendees.editLabel', { name }) });
  const noteField = () =>
    screen.getByLabelText<HTMLTextAreaElement>(t('people.attendees.noteField'));

  it('shows a stored note under the name, with its line breaks', async () => {
    await setup([{ ...ann, note: 'Hates mushrooms.\nLoves pickles.' }]);

    const note = within(list()).getByText(/Hates mushrooms\./);
    expect(note.textContent).toBe('Hates mushrooms.Loves pickles.');
    expect(note.querySelector('br')).not.toBeNull();
    expect(note.closest('.note')).not.toBeNull();
  });

  it('formats a stored note’s markdown, with display-only tick-boxes', async () => {
    await setup([
      { ...ann, note: 'Likes:\n\n- *crisp* toast\n- [x] packed lunch\n- [ ] brought a hat' }
    ]);

    const note = list().querySelector<HTMLElement>('.note');
    expect(note).not.toBeNull();
    const inNote = within(note as HTMLElement);
    expect(inNote.getByRole('list')).toBeTruthy();
    expect(inNote.getAllByRole('listitem')).toHaveLength(3);
    expect(inNote.getByText('crisp').tagName).toBe('EM');
    const packed = inNote.getByRole<HTMLInputElement>('checkbox', { name: 'packed lunch' });
    const hat = inNote.getByRole<HTMLInputElement>('checkbox', { name: 'brought a hat' });
    expect(packed.disabled).toBe(true);
    expect(packed.checked).toBe(true);
    expect(hat.disabled).toBe(true);
    expect(hat.checked).toBe(false);
  });

  it('shows HTML in a stored note as text', async () => {
    await setup([{ ...ann, note: 'Hi <img src=x onerror=alert(1)>' }]);

    const note = list().querySelector<HTMLElement>('.note');
    expect(note?.querySelector('img')).toBeNull();
    expect(note?.textContent).toContain('<img src=x onerror=alert(1)>');
  });

  it('describes the note text box with the markdown help', async () => {
    const { user } = await setup([{ ...ann, note: 'Early riser' }]);

    await user.click(renameButton('Ann'));

    const ids = (noteField().getAttribute('aria-describedby') ?? '').split(' ');
    expect(ids.map((id) => document.getElementById(id)?.textContent?.trim())).toContain(
      t('notes.markdownHelp')
    );
  });

  it('shows nothing for an empty note', async () => {
    await setup();

    expect(list().querySelector('.note')).toBeNull();
  });

  it('has a labelled multi-line text box, with no native length limit, and the stored note', async () => {
    const { user } = await setup([{ ...ann, note: 'Early riser' }]);

    await user.click(renameButton('Ann'));

    const field = noteField();
    expect(field.tagName).toBe('TEXTAREA');
    expect(field.hasAttribute('maxlength')).toBe(false);
    expect(field.value).toBe('Early riser');
  });

  it('saves a note of 500 characters counted as the API does, emoji included', async () => {
    const note = '🍄'.repeat(500);
    const { user, reply, requests } = await setup();
    reply(`PUT ${path(annId)}`, json(200, { ...ann, note, version: 3 }));

    await user.click(renameButton('Ann'));
    await user.click(noteField());
    await user.paste(`  ${note}  `);
    await user.click(screen.getByRole('button', { name: t('people.attendees.save') }));

    expect(requests).toHaveLength(1);
    expect(requests[0]?.body).toMatchObject({ note });
  });

  it('won’t save a note over 500 characters, and says why until it’s fixed', async () => {
    const { user, reply, requests } = await setup();
    reply(`PUT ${path(annId)}`, json(200, { ...ann, note: 'a'.repeat(500), version: 3 }));

    await user.click(renameButton('Ann'));
    await user.click(noteField());
    await user.paste('a'.repeat(501));
    await user.click(screen.getByRole('button', { name: t('people.attendees.save') }));

    const field = noteField();
    expect(field.getAttribute('aria-invalid')).toBe('true');
    const described = () =>
      (field.getAttribute('aria-describedby') ?? '')
        .split(' ')
        .map((id) => document.getElementById(id)?.textContent?.trim());
    expect(described()).toEqual([t('notes.markdownHelp'), t('people.attendees.noteTooLong')]);
    expect(requests).toHaveLength(0);

    await user.type(field, '{Backspace}');
    expect(field.hasAttribute('aria-invalid')).toBe(false);
    expect(described()).toEqual([t('notes.markdownHelp')]);
    await user.click(screen.getByRole('button', { name: t('people.attendees.save') }));

    expect(requests).toHaveLength(1);
    expect(requests[0]?.body).toMatchObject({ note: 'a'.repeat(500) });
    expect(screen.queryByText(t('people.attendees.noteTooLong'))).toBeNull();
  });

  it('saves the trimmed note with the other fields', async () => {
    const dietaryNeeds: Schemas['DietaryNeed'][] = ['vegetarian'];
    const { user, reply, requests } = await setup([{ ...ann, initials: 'an', dietaryNeeds }]);
    reply(
      `PUT ${path(annId)}`,
      json(200, { ...ann, initials: 'an', dietaryNeeds, note: 'No onions', version: 3 })
    );

    await user.click(renameButton('Ann'));
    await user.type(noteField(), '  No onions  ');
    await user.click(screen.getByRole('button', { name: t('people.attendees.save') }));

    expect(requests).toEqual([
      {
        method: 'PUT',
        path: path(annId),
        body: {
          name: 'Ann',
          initials: 'an',
          awayDates: [],
          dietaryNeeds,
          note: 'No onions',
          version: 2
        }
      }
    ]);
    expect(within(list()).getByText('No onions')).toBeTruthy();
  });

  it('sends an empty note when cleared', async () => {
    const { user, reply, requests } = await setup([{ ...ann, note: 'No onions' }]);
    reply(`PUT ${path(annId)}`, json(200, { ...ann, version: 3 }));

    await user.click(renameButton('Ann'));
    await user.clear(noteField());
    await user.type(noteField(), '   ');
    await user.click(screen.getByRole('button', { name: t('people.attendees.save') }));

    expect(requests).toHaveLength(1);
    expect(requests[0]?.body).toEqual({
      name: 'Ann',
      awayDates: [],
      dietaryNeeds: [],
      note: '',
      version: 2
    });
    expect(list().querySelector('.note')).toBeNull();
  });

  it('keeps the note when renaming', async () => {
    const { user, reply, requests } = await setup([{ ...ann, note: 'No onions' }]);
    reply(
      `PUT ${path(annId)}`,
      json(200, { ...ann, note: 'No onions', name: 'Annie', version: 3 })
    );

    await user.click(renameButton('Ann'));
    const field = screen.getByLabelText(t('people.attendees.renameField', { name: 'Ann' }));
    await user.clear(field);
    await user.type(field, 'Annie{Enter}');

    expect(requests[0]?.body).toEqual({
      name: 'Annie',
      awayDates: [],
      dietaryNeeds: [],
      note: 'No onions',
      version: 2
    });
  });

  it('keeps the note when a dietary need changes', async () => {
    const { user, reply, requests } = await setup([{ ...ann, note: 'No onions' }]);
    reply(
      `PUT ${path(annId)}`,
      json(200, { ...ann, note: 'No onions', dietaryNeeds: ['vegetarian'], version: 3 })
    );

    await user.click(screen.getByRole('checkbox', { name: t('dietaryNeeds.vegetarian') }));

    expect(requests[0]?.body).toMatchObject({ note: 'No onions' });
  });

  it('writes a multi-line note from the keyboard, Enter adding a line', async () => {
    const { user, reply, requests } = await setup();
    reply(`PUT ${path(annId)}`, json(200, { ...ann, note: 'One\nTwo', version: 3 }));

    renameButton('Ann').focus();
    await user.keyboard('{Enter}');
    await user.tab(); // initials
    await user.tab(); // note
    expect(document.activeElement).toBe(noteField());
    await user.keyboard('One{Enter}Two');
    expect(requests).toHaveLength(0);
    await user.tab(); // Save
    expect(document.activeElement).toBe(
      screen.getByRole('button', { name: t('people.attendees.save') })
    );
    await user.keyboard('{Enter}');

    expect(requests[0]?.body).toMatchObject({ note: 'One\nTwo' });
    expect(document.activeElement).toBe(renameButton('Ann'));
  });

  it('cancels with Escape from the note', async () => {
    const { user, requests } = await setup();

    await user.click(renameButton('Ann'));
    await user.type(noteField(), 'Draft{Escape}');

    expect(requests).toHaveLength(0);
    expect(screen.queryByLabelText(t('people.attendees.noteField'))).toBeNull();
    expect(document.activeElement).toBe(renameButton('Ann'));
  });

  it('keeps the typed note in the form when the save fails', async () => {
    const { user, reply } = await setup();
    reply(`PUT ${path(annId)}`, json(400, { message: 'Invalid request body' }));

    await user.click(renameButton('Ann'));
    await user.type(noteField(), 'No onions');
    await user.click(screen.getByRole('button', { name: t('people.attendees.save') }));

    expect(await screen.findByRole('alert')).toBeTruthy();
    expect(noteField().value).toBe('No onions');
  });
});

describe('AttendeeList, leaving an edit form with unsaved changes', () => {
  const editButton = () =>
    screen.getByRole('button', { name: t('people.attendees.editLabel', { name: 'Ann' }) });
  const nameField = () =>
    screen.getByLabelText<HTMLInputElement>(t('people.attendees.renameField', { name: 'Ann' }));
  const initialsField = () =>
    screen.getByLabelText<HTMLInputElement>(t('people.attendees.initialsField'));
  const noteField = () =>
    screen.getByLabelText<HTMLTextAreaElement>(t('people.attendees.noteField'));

  it('asks before a link takes an edited name away', async () => {
    const { user } = await setup();

    await user.click(editButton());
    await user.type(nameField(), 'ie');

    expect(await navigate()).toBe(true);
    const dialog = leaveDialog();
    expect(dialog).toBeTruthy();
    expect(dialog?.textContent).toContain(t('people.attendees.leaveMessage', { name: 'Ann' }));
  });

  it('asks for edited initials or an edited note too', async () => {
    const { user } = await setup();

    await user.click(editButton());
    await user.type(initialsField(), 'AX');
    expect(await navigate()).toBe(true);

    await user.click(screen.getByRole('button', { name: t('unsaved.stay') }));
    await user.clear(initialsField());
    await user.type(noteField(), 'No onions');
    expect(await navigate()).toBe(true);
  });

  it('doesn’t ask with the form open but unchanged, or changed back', async () => {
    const { user } = await setup();

    await user.click(editButton());
    expect(await navigate()).toBe(false);

    await user.type(nameField(), 'ie');
    await user.type(nameField(), '{Backspace}{Backspace}');
    await user.type(noteField(), ' ');
    expect(await navigate()).toBe(false);
    expect(leaveDialog()).toBeNull();
  });

  it('closes with Escape or Cancel without asking, and then doesn’t ask', async () => {
    const { user, requests } = await setup();

    await user.click(editButton());
    await user.type(nameField(), 'ie{Escape}');
    expect(leaveDialog()).toBeNull();
    expect(await navigate()).toBe(false);

    await user.click(editButton());
    await user.type(nameField(), 'ie');
    await user.click(screen.getByRole('button', { name: t('people.attendees.cancel') }));
    expect(leaveDialog()).toBeNull();
    expect(await navigate()).toBe(false);
    expect(requests).toHaveLength(0);
  });

  it('doesn’t ask after a save', async () => {
    const { user, reply } = await setup();
    reply(`PUT ${path(annId)}`, json(200, { ...ann, name: 'Annie', version: 3 }));

    await user.click(editButton());
    await user.type(nameField(), 'ie{Enter}');

    expect(await navigate()).toBe(false);
  });
});

describe('AttendeeList, leaving the away dates form with unsaved changes', () => {
  const addButton = () =>
    screen.getByRole('button', { name: t('people.attendees.away.addLabel', { name: 'Ann' }) });
  const fromField = () => screen.getByLabelText(t('people.attendees.away.from'));
  const toField = () => screen.getByLabelText(t('people.attendees.away.to'));

  it('asks before a link takes the dates typed away', async () => {
    const { user } = await setup();

    await user.click(addButton());
    await user.type(fromField(), '2026-12-28');

    expect(await navigate()).toBe(true);
    expect(leaveDialog()?.textContent).toContain(
      t('people.attendees.away.leaveMessage', { name: 'Ann' })
    );
  });

  it('doesn’t ask with the form open but empty, or emptied again', async () => {
    const { user } = await setup();

    await user.click(addButton());
    expect(await navigate()).toBe(false);

    await user.type(fromField(), '2026-12-28');
    await user.clear(fromField());
    await user.clear(toField());
    expect(await navigate()).toBe(false);
  });

  it('closes with Escape or Cancel without asking, and then doesn’t ask', async () => {
    const { user } = await setup();

    await user.click(addButton());
    await user.type(fromField(), '2026-12-28{Escape}');
    expect(leaveDialog()).toBeNull();
    expect(await navigate()).toBe(false);

    await user.click(addButton());
    await user.type(fromField(), '2026-12-28');
    await user.click(screen.getByRole('button', { name: t('people.attendees.away.cancel') }));
    expect(leaveDialog()).toBeNull();
    expect(await navigate()).toBe(false);
  });

  it('doesn’t ask after a save', async () => {
    const { user, reply } = await setup();
    const awayDates = [{ from: '2026-12-28', to: '2026-12-28' }];
    reply(`PUT ${path(annId)}`, json(200, { ...ann, awayDates, version: 3 }));

    await user.click(addButton());
    await user.type(fromField(), '2026-12-28');
    await user.click(screen.getByRole('button', { name: t('people.attendees.away.save') }));

    expect(await navigate()).toBe(false);
  });
});
