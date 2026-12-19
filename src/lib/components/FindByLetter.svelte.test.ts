import '#lib/test/dialog.js';
import { render, screen, within } from '@testing-library/svelte';
import userEvent from '@testing-library/user-event';
import { tick } from 'svelte';
import { describe, expect, it, vi } from 'vitest';
import { t } from '#lib/i18n/en.js';
import FindByLetter from './FindByLetter.svelte';

const letters = ['A', 'B', 'C', 'D', 'E'];

function setup(current: string | null = null, offered: readonly string[] = letters) {
  const onPick = vi.fn();
  const showModal = vi.spyOn(HTMLDialogElement.prototype, 'showModal');
  const view = render(FindByLetter, { letters: offered, current, onPick });
  const tab = screen.getByRole('button', { name: t('findByLetter.tabName') });
  return { view, onPick, showModal, tab, user: userEvent.setup() };
}

const column = () => screen.queryByRole('dialog', { name: t('findByLetter.dialog') });
const letter = (name: string) => within(column() as HTMLElement).getByRole('button', { name });

/**
 * jsdom has no layout: places the letter buttons in a grid of `rows` rows,
 * flowing down columns, as the browser would.
 */
function layOut(rows: number) {
  const buttons = within(column() as HTMLElement).getAllByRole('button');
  buttons.forEach((button, index) => {
    const left = Math.floor(index / rows) * 44;
    const top = (index % rows) * 44;
    vi.spyOn(button, 'getBoundingClientRect').mockReturnValue(
      DOMRect.fromRect({ x: left, y: top, width: 44, height: 44 })
    );
  });
}

describe('FindByLetter', () => {
  it('has a tab: a button named "A–Z: find by letter", showing A–Z, closed', () => {
    const { tab } = setup();

    expect(tab.tagName).toBe('BUTTON');
    expect(tab.textContent?.trim()).toBe(t('findByLetter.tab'));
    // Its name starts with the text it shows (WCAG 2.5.3, label in name).
    expect(tab.getAttribute('aria-label')).toBe('A–Z: find by letter');
    expect(tab.getAttribute('aria-label')?.startsWith(tab.textContent?.trim() ?? '-')).toBe(true);
    expect(tab.getAttribute('aria-expanded')).toBe('false');
    expect(tab.getAttribute('aria-haspopup')).toBe('dialog');
    expect(column()).toBeNull();
  });

  it('opens a modal column of toggle buttons for the letters, focusing the first', async () => {
    const { tab, user, showModal } = setup();

    await user.click(tab);

    expect(showModal).toHaveBeenCalledOnce();
    expect(tab.getAttribute('aria-expanded')).toBe('true');
    const group = within(column() as HTMLElement).getByRole('group', {
      name: t('findByLetter.letters')
    });
    const buttons = within(group).getAllByRole('button');
    expect(buttons.map((button) => button.textContent?.trim())).toEqual(letters);
    for (const button of buttons) expect(button.getAttribute('aria-pressed')).toBe('false');
    expect(document.activeElement).toBe(letter('A'));
  });

  it('marks and focuses the current letter', async () => {
    const { tab, user } = setup('C');

    await user.click(tab);

    expect(letter('C').getAttribute('aria-pressed')).toBe('true');
    expect(letter('A').getAttribute('aria-pressed')).toBe('false');
    expect(document.activeElement).toBe(letter('C'));
  });

  it('focuses the first letter when the current one isn’t offered', async () => {
    const { tab, user } = setup('Z');

    await user.click(tab);

    expect(document.activeElement).toBe(letter('A'));
  });

  it('keeps one letter in the tab order: the focused one', async () => {
    const { tab, user } = setup('B');

    await user.click(tab);
    await user.keyboard('{ArrowDown}');

    const tabbable = within(column() as HTMLElement)
      .getAllByRole('button')
      .filter((button) => button.tabIndex === 0);
    expect(tabbable).toEqual([letter('C')]);
  });

  it('moves up and down within a column with the arrow keys', async () => {
    const { tab, user } = setup();
    await user.click(tab);
    layOut(3);

    await user.keyboard('{ArrowDown}');
    expect(document.activeElement).toBe(letter('B'));
    await user.keyboard('{ArrowDown}');
    expect(document.activeElement).toBe(letter('C'));
    // C is the foot of the first column.
    await user.keyboard('{ArrowDown}');
    expect(document.activeElement).toBe(letter('C'));
    await user.keyboard('{ArrowUp}{ArrowUp}{ArrowUp}');
    expect(document.activeElement).toBe(letter('A'));
  });

  it('moves across columns with left and right', async () => {
    const { tab, user } = setup('B');
    await user.click(tab);
    layOut(3);

    // A B C | D E: right from B is E, beside it.
    await user.keyboard('{ArrowRight}');
    expect(document.activeElement).toBe(letter('E'));
    await user.keyboard('{ArrowRight}');
    expect(document.activeElement).toBe(letter('E'));
    await user.keyboard('{ArrowLeft}');
    expect(document.activeElement).toBe(letter('B'));
    await user.keyboard('{ArrowLeft}');
    expect(document.activeElement).toBe(letter('B'));
  });

  it('moves right to the foot of a shorter column', async () => {
    const { tab, user } = setup('C');
    await user.click(tab);
    layOut(3);

    // Nothing beside C: E is the nearest in the next column.
    await user.keyboard('{ArrowRight}');
    expect(document.activeElement).toBe(letter('E'));
  });

  it('goes to the first and last letters with Home and End', async () => {
    const { tab, user } = setup('C');
    await user.click(tab);

    await user.keyboard('{End}');
    expect(document.activeElement).toBe(letter('E'));
    await user.keyboard('{Home}');
    expect(document.activeElement).toBe(letter('A'));
  });

  it('picks a letter, closes, and gives focus back to the tab', async () => {
    const { tab, user, onPick } = setup();
    await user.click(tab);

    await user.click(letter('D'));

    expect(onPick).toHaveBeenCalledExactlyOnceWith('D');
    expect(column()).toBeNull();
    expect(tab.getAttribute('aria-expanded')).toBe('false');
    expect(document.activeElement).toBe(tab);
  });

  it('picks with Enter and Space from the keyboard', async () => {
    const { tab, user, onPick } = setup();
    tab.focus();

    await user.keyboard('{Enter}');
    await user.keyboard('{ArrowDown}{Enter}');
    expect(onPick).toHaveBeenLastCalledWith('B');
    expect(document.activeElement).toBe(tab);

    await user.keyboard(' ');
    expect(column()).not.toBeNull();
    await user.keyboard('{ArrowDown}{ArrowDown} ');
    expect(onPick).toHaveBeenLastCalledWith('C');
    expect(column()).toBeNull();
  });

  it('clears the filter when the current letter is picked', async () => {
    const { tab, user, onPick } = setup('C');
    await user.click(tab);

    await user.click(letter('C'));

    expect(onPick).toHaveBeenCalledExactlyOnceWith(null);
    expect(column()).toBeNull();
  });

  it('closes on Escape without picking, giving focus back to the tab', async () => {
    const { tab, user, onPick } = setup();
    await user.click(tab);

    await user.keyboard('{Escape}');

    expect(column()).toBeNull();
    expect(onPick).not.toHaveBeenCalled();
    expect(tab.getAttribute('aria-expanded')).toBe('false');
    expect(document.activeElement).toBe(tab);
  });

  it('closes on a tap on the dimmed page around it', async () => {
    const { tab, user, onPick } = setup();
    await user.click(tab);

    // A tap on the backdrop reaches the dialog itself.
    await user.click(column() as HTMLElement);

    expect(column()).toBeNull();
    expect(onPick).not.toHaveBeenCalled();
    expect(document.activeElement).toBe(tab);
  });

  it('stays open on a tap between the letters', async () => {
    const { tab, user } = setup();
    await user.click(tab);

    await user.click(within(column() as HTMLElement).getByRole('group'));

    expect(column()).not.toBeNull();
  });

  it('follows new letters and a new current letter', async () => {
    const { view, tab, user } = setup('A');

    await view.rerender({ letters: ['B', 'F'], current: 'F' });
    await user.click(tab);

    const buttons = within(column() as HTMLElement).getAllByRole('button');
    expect(buttons.map((button) => button.textContent?.trim())).toEqual(['B', 'F']);
    expect(document.activeElement).toBe(letter('F'));
  });

  it('lets its owner focus the tab', async () => {
    const { view, tab } = setup();
    const component = view.component as unknown as { focusTab(): void };

    component.focusTab();
    await tick();

    expect(document.activeElement).toBe(tab);
  });
});
