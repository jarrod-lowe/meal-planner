import { render, screen, within } from '@testing-library/svelte';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { t } from '#lib/i18n/en.js';
import type { Mealtime } from '#lib/model/mealtimes.js';
import type { IconNote } from './diet-notes.js';
import WhoIsEating from './WhoIsEating.svelte';

const [ann, bob, cat] = ['Ann', 'Bob', 'Cat'].map((name, n) => ({ id: `p${String(n)}`, name }));
const attendees = [ann, bob, cat].filter((a) => a !== undefined);
const everyone = attendees.map((a) => a.id);

function setup(mealtimes: Mealtime[]) {
  const onchange = vi.fn<(next: Mealtime[]) => void>();
  render(WhoIsEating, { attendees, mealtimes, onchange });
  /** The last mealtimes handed back, as names per day. */
  const eating = () =>
    (onchange.mock.lastCall?.[0] ?? mealtimes).map((mealtime) =>
      attendees.filter((a) => mealtime.attendeeIds.includes(a.id)).map((a) => a.name)
    );
  return { onchange, eating, user: userEvent.setup() };
}

const days = (...attendeeIds: string[][]): Mealtime[] =>
  attendeeIds.map((ids, n) => ({
    id: `m${String(n + 1)}`,
    at: `2027-01-0${String(n + 1)}T12:30`,
    attendeeIds: ids,
    cookIds: [],
    helpYourself: false
  }));

const box = (name: string) => screen.getByRole<HTMLInputElement>('checkbox', { name });
const toggle = (name: string) => screen.getByRole('button', { name });

describe('WhoIsEating', () => {
  it('shows a row per day and a column per attendee, with named checkboxes', () => {
    setup(days(everyone, [ann?.id ?? '']));

    const table = screen.getByRole('table', { name: t('meal.grid.caption') });
    const rows = within(table).getAllByRole('row');
    expect(rows).toHaveLength(3);
    expect(
      within(rows[0] as HTMLElement)
        .getAllByRole('columnheader')
        .map((th) => th.textContent?.replace(/\s+/gu, ' ').trim())
    ).toEqual([t('meal.grid.day'), 'A Ann Every day', 'B Bob Every day', 'C Cat Every day']);
    expect(within(rows[1] as HTMLElement).getByRole('rowheader').textContent).toContain(
      'Fri 1 Jan'
    );
    expect(box('Ann, Fri 1 Jan').checked).toBe(true);
    expect(box('Bob, Sat 2 Jan').checked).toBe(false);
  });

  it('shows each attendee’s initials icon above their name, hidden from screen readers', () => {
    const withInitials = attendees.map((a) => (a.name === 'Bob' ? { ...a, initials: 'bz' } : a));
    render(WhoIsEating, { attendees: withInitials, mealtimes: days(everyone, everyone) });

    const headers = screen.getAllByRole('columnheader').slice(1);
    expect(
      headers.map((th) => {
        const icon = th.querySelector('[aria-hidden="true"]');
        return [icon?.textContent?.trim(), icon?.className.match(/person-\d/u)?.[0]];
      })
    ).toEqual([
      ['A', 'person-1'],
      ['BZ', 'person-2'],
      ['C', 'person-3']
    ]);
    for (const th of headers) {
      expect(th.querySelector('[role="img"], [title], [aria-label]:not(button)')).toBeNull();
    }
    // The cells and toggles keep their names.
    expect(box('Bob, Sat 2 Jan').checked).toBe(true);
    expect(toggle(t('meal.grid.everyDayLabel', { name: 'Bob' }))).toBeTruthy();
    expect(screen.getAllByRole('checkbox').map((cell) => cell.getAttribute('aria-label'))).toEqual(
      ['Fri 1 Jan', 'Sat 2 Jan'].flatMap((day) =>
        ['Ann', 'Bob', 'Cat'].map((name) => t('meal.grid.cell', { name, day }))
      )
    );
  });

  it('ticks and unticks one cell', async () => {
    const { user, eating } = setup(days(everyone, everyone));

    await user.click(box('Bob, Sat 2 Jan'));
    expect(eating()).toEqual([
      ['Ann', 'Bob', 'Cat'],
      ['Ann', 'Cat']
    ]);
    await user.click(box('Bob, Sat 2 Jan'));
    expect(eating()).toEqual([
      ['Ann', 'Bob', 'Cat'],
      ['Ann', 'Bob', 'Cat']
    ]);
  });

  it('takes someone off every day with the column toggle, and back', async () => {
    const { user, eating } = setup(days(everyone, everyone, everyone));
    const column = toggle(t('meal.grid.everyDayLabel', { name: 'Bob' }));
    expect(column.getAttribute('aria-pressed')).toBe('true');

    await user.click(column);
    expect(eating()).toEqual([
      ['Ann', 'Cat'],
      ['Ann', 'Cat'],
      ['Ann', 'Cat']
    ]);
    expect(column.getAttribute('aria-pressed')).toBe('false');

    await user.click(column);
    expect(eating().every((day) => day.includes('Bob'))).toBe(true);
    expect(column.getAttribute('aria-pressed')).toBe('true');
  });

  it('ticks everyone on a day with the row toggle, or clears it when all are ticked', async () => {
    const { user, eating } = setup(days(everyone, [cat?.id ?? '']));
    const row = toggle(t('meal.grid.everyoneLabel', { day: 'Sat 2 Jan' }));
    expect(row.getAttribute('aria-pressed')).toBe('false');
    expect(
      toggle(t('meal.grid.everyoneLabel', { day: 'Fri 1 Jan' })).getAttribute('aria-pressed')
    ).toBe('true');

    await user.click(row);
    expect(eating()[1]).toEqual(['Ann', 'Bob', 'Cat']);
    expect(row.getAttribute('aria-pressed')).toBe('true');

    await user.click(row);
    expect(eating()).toEqual([['Ann', 'Bob', 'Cat'], []]);
    expect(row.getAttribute('aria-pressed')).toBe('false');
  });

  it('presses a column toggle only when that person eats on every day', async () => {
    const { user } = setup(days(everyone, [ann?.id ?? '', cat?.id ?? '']));
    const column = toggle(t('meal.grid.everyDayLabel', { name: 'Bob' }));
    expect(column.getAttribute('aria-pressed')).toBe('false');

    await user.click(box('Bob, Sat 2 Jan'));
    expect(column.getAttribute('aria-pressed')).toBe('true');
  });

  it('works from the keyboard', async () => {
    const { user, eating } = setup(days(everyone, everyone));

    box('Ann, Fri 1 Jan').focus();
    await user.tab();
    expect(document.activeElement).toBe(box('Bob, Fri 1 Jan'));
    await user.keyboard(' ');
    expect(eating()[0]).toEqual(['Ann', 'Cat']);

    toggle(t('meal.grid.everyDayLabel', { name: 'Cat' })).focus();
    await user.keyboard('{Enter}');
    expect(eating()).toEqual([['Ann'], ['Ann', 'Bob']]);
  });

  describe('diet notes', () => {
    const annNotes: IconNote[] = [
      { suitability: 'adaptable', text: 'Ann (vegetarian): Lasagne is adaptable, see notes' },
      { suitability: 'unsuitable', text: 'Ann (lactose intolerant): Lasagne doesn’t suit' }
    ];
    const catNotes: IconNote[] = [
      { suitability: 'adaptable', text: 'Cat (vegetarian): Lasagne is adaptable, see notes' }
    ];
    const notes = new Map([
      [ann?.id ?? '', annNotes],
      [cat?.id ?? '', catNotes]
    ]);
    const header = (name: string) => {
      const th = screen
        .getAllByRole('columnheader')
        .find((cell) => cell.querySelector('.name')?.firstChild?.textContent === name);
      if (!th) throw new Error(`no header for ${name}`);
      return th;
    };
    const badge = (th: HTMLElement) =>
      th.querySelector('.diet-badge')?.getAttribute('data-suitability');
    const hidden = (th: HTMLElement) => th.querySelector('.visually-hidden')?.textContent?.trim();

    it('badges the header icon of an attendee with notes and adds their notes after the name', () => {
      render(WhoIsEating, { attendees, mealtimes: days(everyone, everyone), notes });

      expect(badge(header('Ann'))).toBe('unsuitable');
      expect(badge(header('Cat'))).toBe('adaptable');
      // The badge is inside the decorative icon, hidden from screen readers.
      expect(header('Ann').querySelector('[aria-hidden="true"] .diet-badge')).not.toBeNull();
      expect(hidden(header('Ann'))).toBe(
        t('dietNotes.afterName', {
          notes:
            'Ann (vegetarian): Lasagne is adaptable, see notes; Ann (lactose intolerant): Lasagne doesn’t suit'
        }).trim()
      );
      // A screen reader hears the name, then the notes, then the toggle.
      expect(header('Cat').textContent?.replace(/\s+/gu, ' ').trim()).toBe(
        'C Cat. Cat (vegetarian): Lasagne is adaptable, see notes Every day'
      );
      // The visible name doesn't change.
      expect(header('Ann').querySelector('.name')?.firstChild?.textContent).toBe('Ann');
    });

    it('gives an attendee without notes no badge and no hidden text', () => {
      render(WhoIsEating, { attendees, mealtimes: days(everyone, everyone), notes });

      expect(badge(header('Bob'))).toBeUndefined();
      expect(hidden(header('Bob'))).toBeUndefined();
      expect(header('Bob').textContent?.replace(/\s+/gu, ' ').trim()).toBe('B Bob Every day');
    });

    it('keeps the day rows, cells and toggles as they were', async () => {
      const onchange = vi.fn<(next: Mealtime[]) => void>();
      render(WhoIsEating, { attendees, mealtimes: days(everyone, everyone), notes, onchange });
      const user = userEvent.setup();

      for (const row of screen.getAllByRole('rowheader')) {
        expect(row.querySelector('.diet-badge, .visually-hidden')).toBeNull();
      }
      expect(document.querySelectorAll('td .diet-badge')).toHaveLength(0);
      expect(box('Ann, Fri 1 Jan').checked).toBe(true);
      const column = toggle(t('meal.grid.everyDayLabel', { name: 'Ann' }));
      await user.click(column);
      expect(column.getAttribute('aria-pressed')).toBe('false');
      expect(onchange.mock.lastCall?.[0].map((m) => m.attendeeIds)).toEqual([
        [bob?.id, cat?.id],
        [bob?.id, cat?.id]
      ]);
    });
  });
});

describe('WhoIsEating, for cooks', () => {
  const cooking = (
    ids: string[][],
    help: boolean[] = ids.map(() => false),
    eaters: string[] = everyone
  ): Mealtime[] =>
    days(...ids.map(() => eaters)).map((mealtime, n) => ({
      ...mealtime,
      cookIds: ids[n] ?? [],
      helpYourself: help[n] ?? false
    }));

  function cooks(mealtimes: Mealtime[]) {
    const onchange = vi.fn<(next: Mealtime[]) => void>();
    render(WhoIsEating, { attendees, mealtimes, field: 'cookIds', onchange });
    const last = () => onchange.mock.lastCall?.[0] ?? mealtimes;
    /** Who's cooking each day, by name, with "Help yourself" first when set. */
    const cookingOn = () =>
      last().map((mealtime) => [
        ...(mealtime.helpYourself ? [t('meal.helpYourself')] : []),
        ...attendees.filter((a) => mealtime.cookIds.includes(a.id)).map((a) => a.name)
      ]);
    return { onchange, last, cookingOn, user: userEvent.setup() };
  }

  const cookCell = (name: string, day: string) => box(t('meal.cookGrid.cell', { name, day }));
  const helpCell = (day: string) => box(t('meal.cookGrid.helpYourself', { day }));

  it('is captioned for cooks, with Help yourself as the first column', () => {
    cooks(cooking([[], []]));

    const table = screen.getByRole('table', { name: t('meal.cookGrid.caption') });
    const headers = within(table)
      .getAllByRole('columnheader')
      .map((th) => th.textContent?.replace(/\s+/gu, ' ').trim());
    expect(headers).toEqual([
      t('meal.grid.day'),
      `${t('meal.helpYourself')} ${t('meal.grid.everyDay')}`,
      'A Ann Every day',
      'B Bob Every day',
      'C Cat Every day'
    ]);
    const row = within(table).getAllByRole('row')[1] as HTMLElement;
    expect(
      within(row)
        .getAllByRole('checkbox')
        .map((cell) => cell.getAttribute('aria-label'))
    ).toEqual([
      t('meal.cookGrid.helpYourself', { day: 'Fri 1 Jan' }),
      ...['Ann', 'Bob', 'Cat'].map((name) => t('meal.cookGrid.cell', { name, day: 'Fri 1 Jan' }))
    ]);
  });

  it('gives Help yourself a decorative icon that isn’t initials', () => {
    cooks(cooking([[]]));

    const th = screen.getAllByRole('columnheader')[1] as HTMLElement;
    const icon = th.querySelector('.help-yourself-icon');
    expect(icon?.getAttribute('aria-hidden')).toBe('true');
    expect(icon?.textContent?.trim()).toBe('');
    expect(icon?.querySelector('svg')).not.toBeNull();
    expect(th.querySelector('[role="img"], [title]')).toBeNull();
  });

  it('sets one day’s cook, leaving the eaters and Help yourself alone', async () => {
    const { user, last, cookingOn } = cooks(cooking([[], []], [true, false]));

    await user.click(cookCell('Bob', 'Sat 2 Jan'));

    expect(cookingOn()).toEqual([[t('meal.helpYourself')], ['Bob']]);
    expect(last().map((m) => m.attendeeIds)).toEqual([everyone, everyone]);
  });

  it('sets Help yourself per day, leaving the cooks alone', async () => {
    const { user, cookingOn } = cooks(cooking([[ann?.id ?? ''], []]));

    await user.click(helpCell('Fri 1 Jan'));
    expect(cookingOn()).toEqual([[t('meal.helpYourself'), 'Ann'], []]);
    await user.click(helpCell('Fri 1 Jan'));
    expect(cookingOn()).toEqual([['Ann'], []]);
  });

  it('sets a cook on every day with the column toggle, and back', async () => {
    const { user, cookingOn } = cooks(cooking([[], [cat?.id ?? '']]));
    const column = toggle(t('meal.cookGrid.everyDayLabel', { name: 'Cat' }));
    expect(column.getAttribute('aria-pressed')).toBe('false');

    await user.click(column);
    expect(cookingOn()).toEqual([['Cat'], ['Cat']]);
    expect(column.getAttribute('aria-pressed')).toBe('true');
    await user.click(column);
    expect(cookingOn()).toEqual([[], []]);
  });

  it('sets Help yourself on every day with its column toggle, and back', async () => {
    const { user, cookingOn } = cooks(cooking([[bob?.id ?? ''], []], [false, true]));
    const column = toggle(t('meal.cookGrid.helpYourselfEveryDay'));
    expect(column.getAttribute('aria-pressed')).toBe('false');

    await user.click(column);
    expect(cookingOn()).toEqual([[t('meal.helpYourself'), 'Bob'], [t('meal.helpYourself')]]);
    expect(column.getAttribute('aria-pressed')).toBe('true');
    await user.click(column);
    expect(cookingOn()).toEqual([['Bob'], []]);
  });

  it('has no per-day row toggle, unlike the eaters’ grid', () => {
    cooks(cooking([[], []]));

    for (const day of ['Fri 1 Jan', 'Sat 2 Jan']) {
      expect(screen.getByRole('rowheader', { name: day })).toBeTruthy();
    }
    expect(within(screen.getByRole('table')).getAllByRole('rowheader')).toHaveLength(2);
    for (const row of screen.getAllByRole('rowheader')) {
      expect(within(row).queryByRole('button')).toBeNull();
    }
  });

  it('keeps the eaters’ per-day row toggle', () => {
    setup(days(everyone, everyone));

    for (const day of ['Fri 1 Jan', 'Sat 2 Jan']) {
      const row = screen.getByRole('rowheader', { name: new RegExp(`^${day}`, 'u') });
      expect(
        within(row).getByRole('button', { name: t('meal.grid.everyoneLabel', { day }) })
      ).toBeTruthy();
    }
  });

  it('works from the keyboard', async () => {
    const { user, cookingOn } = cooks(cooking([[], []]));

    helpCell('Fri 1 Jan').focus();
    await user.keyboard(' ');
    await user.tab();
    expect(document.activeElement).toBe(cookCell('Ann', 'Fri 1 Jan'));
    await user.keyboard(' ');
    expect(cookingOn()).toEqual([[t('meal.helpYourself'), 'Ann'], []]);

    toggle(t('meal.cookGrid.everyDayLabel', { name: 'Bob' })).focus();
    await user.keyboard('{Enter}');
    expect(cookingOn()).toEqual([[t('meal.helpYourself'), 'Ann', 'Bob'], ['Bob']]);
  });

  it('keeps the eaters’ grid without a Help yourself column', () => {
    setup(days(everyone));

    expect(screen.queryByRole('checkbox', { name: /Help yourself/u })).toBeNull();
    expect(screen.getByRole('table', { name: t('meal.grid.caption') })).toBeTruthy();
  });
});
