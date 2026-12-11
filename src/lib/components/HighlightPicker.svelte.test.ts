import { fireEvent, render, screen, within } from '@testing-library/svelte';
import userEvent from '@testing-library/user-event';
import { flushSync } from 'svelte';
import { describe, expect, it } from 'vitest';
import type { Schemas } from '#lib/api/client.js';
import { t } from '#lib/i18n/en.js';
import { meta } from '#lib/test/holiday.js';
import { Highlight, highlightContext, personTarget } from './highlight.svelte.js';
import HighlightPicker from './HighlightPicker.svelte';

const NAMES = ['Alice Smith', 'Bob Jones', 'Cat Brown'];
const people: Schemas['Attendee'][] = NAMES.map((name, n) => ({
  id: `0190a0b0-0000-7000-8000-0000000000c${n}`,
  name,
  awayDates: [],
  dietaryNeeds: [],
  note: '',
  version: 1,
  ...meta
}));
const alice = people[0] as Schemas['Attendee'];
const bob = people[1] as Schemas['Attendee'];

function setup(attendees: Schemas['Attendee'][] = people, highlight = new Highlight()) {
  const { container } = render(HighlightPicker, {
    props: { attendees },
    context: highlightContext(highlight)
  });
  return { highlight, container };
}

const group = () => screen.getByRole('group', { name: t('plan.highlight.label') });
const button = (name: string) => within(group()).getByRole('button', { name });
const pressed = () =>
  within(group())
    .getAllByRole('button')
    .filter((b) => b.getAttribute('aria-pressed') === 'true')
    .map((b) => b.getAttribute('title'));
const status = (name: string) => t('plan.highlight.status', { name });
const clear = () => screen.queryByRole('button', { name: t('plan.highlight.clear') });

describe('HighlightPicker', () => {
  it('is a group labelled by its visible text, with a button per attendee in order', () => {
    setup();

    expect(screen.getByText('Highlight person')).not.toBeNull();
    const buttons = within(group()).getAllByRole('button');
    expect(buttons.map((b) => b.getAttribute('title'))).toEqual(NAMES);
    for (const [n, b] of buttons.entries()) {
      expect(within(group()).getByRole('button', { name: NAMES[n] })).toBe(b);
      expect(b.getAttribute('type')).toBe('button');
      expect(b.getAttribute('aria-pressed')).toBe('false');
      // The icon inside is decorative, so the name isn't read twice.
      expect(within(b).queryByRole('img')).toBeNull();
    }
  });

  it('colours each icon by the attendee’s place in holiday order', () => {
    setup();

    const icon = button('Cat Brown').querySelector('.icon');
    expect(icon?.classList).toContain('person-3');
  });

  it('selects an attendee when pressed, and clears them when pressed again', async () => {
    const user = userEvent.setup();
    const { highlight } = setup();

    await user.click(button('Alice Smith'));
    expect(highlight.selected).toEqual(personTarget(alice.id));
    expect(pressed()).toEqual(['Alice Smith']);

    await user.click(button('Alice Smith'));
    expect(highlight.selected).toBeNull();
    expect(pressed()).toEqual([]);
  });

  it('switches to another attendee when they’re pressed', async () => {
    const user = userEvent.setup();
    const { highlight } = setup();

    await user.click(button('Alice Smith'));
    await user.click(button('Bob Jones'));
    expect(highlight.selected).toEqual(personTarget(bob.id));
    expect(pressed()).toEqual(['Bob Jones']);
  });

  it('shows who’s highlighted, and a Clear button, only while someone is selected', async () => {
    const user = userEvent.setup();
    const { highlight } = setup();

    expect(screen.queryByText(status('Alice Smith'))).toBeNull();
    expect(clear()).toBeNull();

    await user.click(button('Alice Smith'));
    expect(screen.getByText(status('Alice Smith'))).not.toBeNull();
    expect(screen.getByText('Highlighting Alice Smith')).not.toBeNull();

    await user.click(clear() ?? document.body);
    expect(highlight.selected).toBeNull();
    expect(pressed()).toEqual([]);
    expect(screen.queryByText(status('Alice Smith'))).toBeNull();
    expect(clear()).toBeNull();
  });

  it('announces who’s highlighted in a polite live region', async () => {
    const user = userEvent.setup();
    setup();

    await user.click(button('Bob Jones'));
    const live = screen.getByText(status('Bob Jones')).closest('[aria-live]');
    expect(live?.getAttribute('aria-live')).toBe('polite');
  });

  it('works with Enter and Space from the keyboard', async () => {
    const user = userEvent.setup();
    const { highlight } = setup();

    await user.tab();
    expect(document.activeElement).toBe(button('Alice Smith'));
    await user.keyboard('{Enter}');
    expect(highlight.selected).toEqual(personTarget(alice.id));

    await user.tab();
    expect(document.activeElement).toBe(button('Bob Jones'));
    await user.keyboard(' ');
    expect(highlight.selected).toEqual(personTarget(bob.id));

    await user.keyboard(' ');
    expect(highlight.selected).toBeNull();
  });

  it('moves focus to the cleared attendee’s button, as Clear goes away', async () => {
    const user = userEvent.setup();
    const { highlight } = setup();

    await user.tab();
    await user.tab();
    expect(document.activeElement).toBe(button('Bob Jones'));
    await user.keyboard('{Enter}');
    expect(highlight.selected).toEqual(personTarget(bob.id));

    await user.tab();
    await user.tab();
    expect(document.activeElement).toBe(clear());
    await user.keyboard('{Enter}');

    expect(highlight.selected).toBeNull();
    expect(clear()).toBeNull();
    expect(document.activeElement).toBe(button('Bob Jones'));
  });

  it('ends the hover of a clicked icon, so deselecting shows at once', async () => {
    const user = userEvent.setup();
    const { highlight } = setup();

    await user.click(button('Alice Smith'));
    const aliceIcon = button('Alice Smith').querySelector<HTMLElement>('.icon');
    if (!aliceIcon) throw new Error('no icon');
    await fireEvent.pointerEnter(aliceIcon, { pointerType: 'mouse' });
    expect(highlight.shown).toEqual(personTarget(alice.id));

    await fireEvent.click(button('Alice Smith'));
    expect(highlight.selected).toBeNull();
    expect(highlight.shown).toBeNull();
    expect(button('Alice Smith').getAttribute('aria-pressed')).toBe('false');

    // A later leave is harmless, and the next enter hovers again.
    await fireEvent.pointerLeave(aliceIcon, { pointerType: 'mouse' });
    expect(highlight.shown).toBeNull();
    await fireEvent.pointerEnter(aliceIcon, { pointerType: 'mouse' });
    expect(highlight.shown).toEqual(personTarget(alice.id));
  });

  it('keeps another attendee’s hover when a button is clicked', async () => {
    const { highlight } = setup();

    highlight.hover(personTarget(bob.id));
    await fireEvent.click(button('Alice Smith'));
    expect(highlight.selected).toEqual(personTarget(alice.id));
    expect(highlight.hovered).toEqual(personTarget(bob.id));
  });

  it('keeps the pressed button when another attendee’s icon is hovered', async () => {
    const user = userEvent.setup();
    const { highlight } = setup();

    await user.click(button('Alice Smith'));
    const bobIcon = button('Bob Jones').querySelector<HTMLElement>('.icon');
    if (!bobIcon) throw new Error('no icon');
    await fireEvent.pointerEnter(bobIcon, { pointerType: 'mouse' });

    expect(highlight.shown).toEqual(personTarget(bob.id));
    expect(pressed()).toEqual(['Alice Smith']);
    expect(screen.getByText(status('Alice Smith'))).not.toBeNull();
  });

  it('follows a selection made elsewhere', () => {
    const { highlight } = setup();

    highlight.select(personTarget(bob.id));
    flushSync();
    expect(pressed()).toEqual(['Bob Jones']);
  });

  it.each([0, 1])('renders nothing with %i attendees', (count) => {
    const { container } = setup(people.slice(0, count));

    expect(screen.queryByRole('group')).toBeNull();
    expect(screen.queryByRole('button')).toBeNull();
    expect(container.textContent?.trim()).toBe('');
  });

  it('renders nothing outside a highlight', () => {
    const { container } = render(HighlightPicker, { props: { attendees: people } });

    expect(screen.queryByRole('group')).toBeNull();
    expect(container.textContent?.trim()).toBe('');
  });
});
