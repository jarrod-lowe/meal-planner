import { render, screen, within } from '@testing-library/svelte';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { t } from '#lib/i18n/en.js';
import type { Mealtime } from '#lib/model/mealtimes.js';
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
    attendeeIds: ids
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
});
