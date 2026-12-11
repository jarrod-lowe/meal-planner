import { fireEvent, render, screen, within } from '@testing-library/svelte';
import userEvent from '@testing-library/user-event';
import { flushSync } from 'svelte';
import { describe, expect, it } from 'vitest';
import type { Schemas } from '#lib/api/client.js';
import { t } from '#lib/i18n/en.js';
import { meta } from '#lib/test/holiday.js';
import {
  cookTarget,
  Highlight,
  HELP_YOURSELF,
  highlightContext,
  NO_COOK,
  personTarget
} from './highlight.svelte.js';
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
    // The status names what's shown; Clear stays for the selection.
    expect(screen.getByText(status('Bob Jones'))).not.toBeNull();
    expect(screen.queryByText(status('Alice Smith'))).toBeNull();
    expect(clear()).not.toBeNull();

    await fireEvent.pointerLeave(bobIcon, { pointerType: 'mouse' });
    expect(screen.getByText(status('Alice Smith'))).not.toBeNull();
  });

  it('names a hovered attendee with nothing selected, without a Clear', () => {
    const { highlight } = setup();
    const live = () => document.querySelector('[aria-live="polite"]')?.textContent?.trim();

    // As when the mouse is over their icon in a chip.
    highlight.hover(personTarget(bob.id));
    flushSync();
    expect(live()).toBe('Highlighting Bob Jones');
    expect(clear()).toBeNull();
    expect(pressed()).toEqual([]);

    highlight.unhover();
    flushSync();
    expect(live()).toBe('');
    // The live region stays in the DOM.
    expect(document.querySelectorAll('[aria-live="polite"]')).toHaveLength(1);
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

describe('HighlightPicker’s Highlight cook group', () => {
  const cat = people[2] as Schemas['Attendee'];
  const HELP = t('plan.highlight.helpYourself');

  function setupCooks(
    cookIds: readonly string[],
    helpYourself: boolean,
    attendees: Schemas['Attendee'][] = people,
    highlight = new Highlight()
  ) {
    const { container } = render(HighlightPicker, {
      props: { attendees, cookIds: new Set(cookIds), helpYourself },
      context: highlightContext(highlight)
    });
    return { highlight, container };
  }

  const cooks = () => screen.getByRole('group', { name: t('plan.highlight.cookLabel') });
  const cookButton = (name: string) => within(cooks()).getByRole('button', { name });
  const pressedIn = (scope: HTMLElement) =>
    within(scope)
      .getAllByRole('button')
      .filter((b) => b.getAttribute('aria-pressed') === 'true')
      .map((b) => b.getAttribute('title'));

  it('is a group labelled by its visible text, with help yourself first, then the cooks in holiday order', () => {
    // Given out of order, and Bob doesn't cook.
    setupCooks([cat.id, alice.id], true);

    expect(screen.getByText('Highlight cook')).not.toBeNull();
    const buttons = within(cooks()).getAllByRole('button');
    expect(buttons.map((b) => b.getAttribute('title'))).toEqual([
      'Help yourself',
      'Alice Smith',
      'Cat Brown'
    ]);
    expect(buttons.map((b) => b.getAttribute('aria-label'))).toEqual([
      'Help yourself',
      'Alice Smith',
      'Cat Brown'
    ]);
    for (const b of buttons) {
      expect(b.getAttribute('type')).toBe('button');
      expect(b.getAttribute('aria-pressed')).toBe('false');
      expect(within(b).queryByRole('img')).toBeNull();
    }
    // Colours follow holiday order, not the cooks' order.
    expect(cookButton('Cat Brown').querySelector('.icon')?.classList).toContain('person-3');
    // The person group is still there, whole.
    expect(within(group()).getAllByRole('button')).toHaveLength(3);
  });

  it('has no help yourself button without a help yourself mealtime', () => {
    setupCooks([bob.id], false);

    expect(
      within(cooks())
        .getAllByRole('button')
        .map((b) => b.getAttribute('title'))
    ).toEqual(['Bob Jones']);
    expect(within(cooks()).queryByRole('button', { name: HELP })).toBeNull();
  });

  it('has only help yourself without cooks', () => {
    setupCooks([], true);

    expect(
      within(cooks())
        .getAllByRole('button')
        .map((b) => b.getAttribute('title'))
    ).toEqual(['Help yourself']);
  });

  it('isn’t shown with neither cooks nor help yourself', () => {
    setupCooks([], false);

    expect(screen.queryByRole('group', { name: t('plan.highlight.cookLabel') })).toBeNull();
    expect(screen.queryByText('Highlight cook')).toBeNull();
    expect(group()).not.toBeNull();
  });

  it('shows with one attendee, without the person group', () => {
    setupCooks([alice.id], false, [alice]);

    expect(
      within(cooks())
        .getAllByRole('button')
        .map((b) => b.getAttribute('title'))
    ).toEqual(['Alice Smith']);
    expect(screen.queryByRole('group', { name: t('plan.highlight.label') })).toBeNull();
  });

  it('selects a cook when pressed, and clears them when pressed again', async () => {
    const user = userEvent.setup();
    const { highlight } = setupCooks([alice.id, bob.id], true);

    await user.click(cookButton('Bob Jones'));
    expect(highlight.selected).toEqual(cookTarget(bob.id));
    expect(pressedIn(cooks())).toEqual(['Bob Jones']);
    expect(pressedIn(group())).toEqual([]);

    await user.click(cookButton('Bob Jones'));
    expect(highlight.selected).toBeNull();
    expect(pressedIn(cooks())).toEqual([]);
  });

  it('selects help yourself when pressed, and clears it when pressed again', async () => {
    const user = userEvent.setup();
    const { highlight } = setupCooks([alice.id], true);

    await user.click(cookButton(HELP));
    expect(highlight.selected).toEqual(HELP_YOURSELF);
    expect(pressedIn(cooks())).toEqual(['Help yourself']);

    await user.click(cookButton(HELP));
    expect(highlight.selected).toBeNull();
    expect(pressedIn(cooks())).toEqual([]);
  });

  it('replaces a selected person with a cook, and the reverse', async () => {
    const user = userEvent.setup();
    const { highlight } = setupCooks([alice.id], true);

    await user.click(button('Alice Smith'));
    expect(pressedIn(group())).toEqual(['Alice Smith']);

    await user.click(cookButton('Alice Smith'));
    expect(highlight.selected).toEqual(cookTarget(alice.id));
    expect(button('Alice Smith').getAttribute('aria-pressed')).toBe('false');
    expect(pressedIn(cooks())).toEqual(['Alice Smith']);

    await user.click(button('Bob Jones'));
    expect(highlight.selected).toEqual(personTarget(bob.id));
    expect(cookButton('Alice Smith').getAttribute('aria-pressed')).toBe('false');
  });

  it('rings only the selected cook-group button, not the same attendee’s person button', async () => {
    const user = userEvent.setup();
    setupCooks([alice.id], true);

    await user.click(cookButton('Alice Smith'));
    expect(cookButton('Alice Smith').querySelector('.highlighted')).not.toBeNull();
    expect(button('Alice Smith').querySelector('.highlighted')).toBeNull();

    await user.click(cookButton(HELP));
    expect(cookButton(HELP).querySelector('.highlighted')).not.toBeNull();
    expect(cookButton('Alice Smith').querySelector('.highlighted')).toBeNull();

    await user.click(button('Alice Smith'));
    expect(button('Alice Smith').querySelector('.highlighted')).not.toBeNull();
    expect(cookButton('Alice Smith').querySelector('.highlighted')).toBeNull();
    expect(cookButton(HELP).querySelector('.highlighted')).toBeNull();
  });

  it('words the status for each kind of target', async () => {
    const user = userEvent.setup();
    setupCooks([alice.id], true);
    const live = () => document.querySelector('[aria-live="polite"]')?.textContent?.trim();

    await user.click(button('Alice Smith'));
    expect(live()).toBe('Highlighting Alice Smith');

    await user.click(cookButton('Alice Smith'));
    expect(live()).toBe(t('plan.highlight.cookStatus', { name: 'Alice Smith' }));
    expect(live()).toBe('Highlighting Alice Smith’s cooking');

    await user.click(cookButton(HELP));
    expect(live()).toBe(t('plan.highlight.helpYourselfStatus'));
    expect(live()).toBe('Highlighting help yourself');
    // One status and one Clear for both groups.
    expect(document.querySelectorAll('[aria-live]')).toHaveLength(1);
    expect(screen.getAllByRole('button', { name: t('plan.highlight.clear') })).toHaveLength(1);
  });

  it.each([
    ['a cook', 'Bob Jones'],
    ['help yourself', 'Help yourself']
  ])('moves focus to the cleared button for %s, as Clear goes away', async (_, name) => {
    const user = userEvent.setup();
    const { highlight } = setupCooks([bob.id], true);

    await user.click(cookButton(name));
    await user.click(clear() ?? document.body);

    expect(highlight.selected).toBeNull();
    expect(clear()).toBeNull();
    expect(document.activeElement).toBe(cookButton(name));
  });

  it('works with Enter and Space from the keyboard', async () => {
    const user = userEvent.setup();
    const { highlight } = setupCooks([alice.id], true, [alice]);

    await user.tab();
    expect(document.activeElement).toBe(cookButton(HELP));
    await user.keyboard('{Enter}');
    expect(highlight.selected).toEqual(HELP_YOURSELF);

    await user.tab();
    expect(document.activeElement).toBe(cookButton('Alice Smith'));
    await user.keyboard(' ');
    expect(highlight.selected).toEqual(cookTarget(alice.id));

    await user.keyboard(' ');
    expect(highlight.selected).toBeNull();
  });

  it('previews a cook target, not a person, while a mouse is over a cook button', async () => {
    const { highlight } = setupCooks([alice.id], true);
    const icon = cookButton('Alice Smith').querySelector<HTMLElement>('.icon');
    if (!icon) throw new Error('no icon');

    // Entering the button, then its icon, as a mouse does.
    await fireEvent.pointerEnter(cookButton('Alice Smith'), { pointerType: 'mouse' });
    await fireEvent.pointerEnter(icon, { pointerType: 'mouse' });
    expect(highlight.shown).toEqual(cookTarget(alice.id));
    expect(highlight.selected).toBeNull();

    await fireEvent.pointerLeave(icon, { pointerType: 'mouse' });
    await fireEvent.pointerLeave(cookButton('Alice Smith'), { pointerType: 'mouse' });
    expect(highlight.shown).toBeNull();

    await fireEvent.pointerEnter(cookButton(HELP), { pointerType: 'mouse' });
    expect(highlight.shown).toEqual(HELP_YOURSELF);
    await fireEvent.pointerLeave(cookButton(HELP), { pointerType: 'mouse' });
    expect(highlight.shown).toBeNull();

    // Touch does nothing.
    await fireEvent.pointerEnter(cookButton(HELP), { pointerType: 'touch' });
    expect(highlight.shown).toBeNull();
  });

  it('names the hovered cook-group target in the status, and the selection again after', async () => {
    const user = userEvent.setup();
    setupCooks([alice.id, bob.id], true);
    const live = () => document.querySelector('[aria-live="polite"]')?.textContent?.trim();

    await user.click(cookButton('Alice Smith'));
    expect(live()).toBe('Highlighting Alice Smith’s cooking');

    await fireEvent.pointerEnter(cookButton('Bob Jones'), { pointerType: 'mouse' });
    expect(live()).toBe('Highlighting Bob Jones’s cooking');
    expect(pressedIn(cooks())).toEqual(['Alice Smith']);
    expect(clear()).not.toBeNull();
    await fireEvent.pointerLeave(cookButton('Bob Jones'), { pointerType: 'mouse' });
    expect(live()).toBe('Highlighting Alice Smith’s cooking');

    await fireEvent.pointerEnter(cookButton(HELP), { pointerType: 'mouse' });
    expect(live()).toBe('Highlighting help yourself');
    await fireEvent.pointerLeave(cookButton(HELP), { pointerType: 'mouse' });
    expect(live()).toBe('Highlighting Alice Smith’s cooking');
  });

  it('names a hovered help yourself with nothing selected, without a Clear', async () => {
    setupCooks([alice.id], true);
    const live = () => document.querySelector('[aria-live="polite"]')?.textContent?.trim();

    await fireEvent.pointerEnter(cookButton(HELP), { pointerType: 'mouse' });
    expect(live()).toBe('Highlighting help yourself');
    expect(clear()).toBeNull();
    await fireEvent.pointerLeave(cookButton(HELP), { pointerType: 'mouse' });
    expect(live()).toBe('');
  });

  it('ends the hover of a clicked cook button, so deselecting shows at once', async () => {
    const user = userEvent.setup();
    const { highlight } = setupCooks([alice.id], true);

    await user.click(cookButton('Alice Smith'));
    await fireEvent.pointerEnter(cookButton('Alice Smith'), { pointerType: 'mouse' });
    expect(highlight.shown).toEqual(cookTarget(alice.id));

    await fireEvent.click(cookButton('Alice Smith'));
    expect(highlight.selected).toBeNull();
    expect(highlight.shown).toBeNull();
  });

  it('ends a help yourself hover when its button goes away', async () => {
    const highlight = new Highlight();
    const { rerender } = render(HighlightPicker, {
      props: { attendees: people, cookIds: new Set<string>(), helpYourself: true },
      context: highlightContext(highlight)
    });
    await fireEvent.pointerEnter(cookButton(HELP), { pointerType: 'mouse' });
    expect(highlight.shown).toEqual(HELP_YOURSELF);

    await rerender({ attendees: people, cookIds: new Set<string>(), helpYourself: false });
    expect(highlight.shown).toBeNull();
  });
});

describe('HighlightPicker’s No cook button', () => {
  const HELP = t('plan.highlight.helpYourself');
  const NONE = t('plan.highlight.noCook');

  function setupNoCook(
    props: { cookIds?: readonly string[]; helpYourself?: boolean; noCook?: boolean },
    attendees: Schemas['Attendee'][] = people,
    highlight = new Highlight()
  ) {
    const { container } = render(HighlightPicker, {
      props: {
        attendees,
        cookIds: new Set(props.cookIds ?? []),
        helpYourself: props.helpYourself ?? false,
        noCook: props.noCook ?? false
      },
      context: highlightContext(highlight)
    });
    return { highlight, container };
  }

  const cooks = () => screen.getByRole('group', { name: t('plan.highlight.cookLabel') });
  const cookButton = (name: string) => within(cooks()).getByRole('button', { name });
  const live = () => document.querySelector('[aria-live="polite"]')?.textContent?.trim();

  it('sits after help yourself and before the cooks, named and titled No cook', () => {
    setupNoCook({ cookIds: [alice.id], helpYourself: true, noCook: true });

    const buttons = within(cooks()).getAllByRole('button');
    expect(buttons.map((b) => b.getAttribute('title'))).toEqual([
      'Help yourself',
      'No cook',
      'Alice Smith'
    ]);
    const none = cookButton('No cook');
    expect(none.getAttribute('aria-label')).toBe('No cook');
    expect(none.getAttribute('type')).toBe('button');
    expect(none.getAttribute('aria-pressed')).toBe('false');
    expect(none.querySelector('svg')).not.toBeNull();
    expect(within(none).queryByRole('img')).toBeNull();
  });

  it('has no No cook button without noCook', () => {
    setupNoCook({ cookIds: [alice.id], helpYourself: true });

    expect(within(cooks()).queryByRole('button', { name: NONE })).toBeNull();
  });

  it('shows the group with only noCook', () => {
    setupNoCook({ noCook: true });

    expect(
      within(cooks())
        .getAllByRole('button')
        .map((b) => b.getAttribute('title'))
    ).toEqual(['No cook']);
  });

  it('selects No cook when pressed, and clears it when pressed again', async () => {
    const user = userEvent.setup();
    const { highlight } = setupNoCook({ cookIds: [alice.id], noCook: true });

    await user.click(cookButton(NONE));
    expect(highlight.selected).toEqual(NO_COOK);
    expect(cookButton(NONE).getAttribute('aria-pressed')).toBe('true');
    expect(cookButton(NONE).querySelector('.highlighted')).not.toBeNull();

    await user.click(cookButton(NONE));
    expect(highlight.selected).toBeNull();
    expect(cookButton(NONE).getAttribute('aria-pressed')).toBe('false');
    expect(cookButton(NONE).querySelector('.highlighted')).toBeNull();
  });

  it('is replaced by a person or a cook, and replaces them', async () => {
    const user = userEvent.setup();
    const { highlight } = setupNoCook({ cookIds: [alice.id], noCook: true });

    await user.click(cookButton(NONE));
    await user.click(button('Bob Jones'));
    expect(highlight.selected).toEqual(personTarget(bob.id));
    expect(cookButton(NONE).getAttribute('aria-pressed')).toBe('false');

    await user.click(cookButton(NONE));
    expect(highlight.selected).toEqual(NO_COOK);
    expect(button('Bob Jones').getAttribute('aria-pressed')).toBe('false');

    await user.click(cookButton('Alice Smith'));
    expect(highlight.selected).toEqual(cookTarget(alice.id));
    expect(cookButton(NONE).getAttribute('aria-pressed')).toBe('false');
  });

  it('words the status', async () => {
    const user = userEvent.setup();
    setupNoCook({ noCook: true });

    await user.click(cookButton(NONE));
    expect(live()).toBe(t('plan.highlight.noCookStatus'));
    expect(live()).toBe('Highlighting mealtimes with no cook');
    expect(clear()).not.toBeNull();
  });

  it('moves focus to the No cook button, as Clear goes away', async () => {
    const user = userEvent.setup();
    const { highlight } = setupNoCook({ cookIds: [bob.id], noCook: true });

    await user.click(cookButton(NONE));
    await user.click(clear() ?? document.body);

    expect(highlight.selected).toBeNull();
    expect(clear()).toBeNull();
    expect(document.activeElement).toBe(cookButton(NONE));
  });

  it('previews No cook while a mouse is over it, and the selection again after', async () => {
    const user = userEvent.setup();
    const { highlight } = setupNoCook({ cookIds: [alice.id], noCook: true });

    await user.click(cookButton('Alice Smith'));
    await fireEvent.pointerEnter(cookButton(NONE), { pointerType: 'mouse' });
    expect(highlight.shown).toEqual(NO_COOK);
    expect(live()).toBe('Highlighting mealtimes with no cook');
    expect(cookButton(NONE).getAttribute('aria-pressed')).toBe('false');

    await fireEvent.pointerLeave(cookButton(NONE), { pointerType: 'mouse' });
    expect(highlight.shown).toEqual(cookTarget(alice.id));
    expect(live()).toBe('Highlighting Alice Smith’s cooking');

    // Touch does nothing.
    await fireEvent.pointerEnter(cookButton(NONE), { pointerType: 'touch' });
    expect(highlight.shown).toEqual(cookTarget(alice.id));
  });

  it('works with Enter and Space from the keyboard', async () => {
    const user = userEvent.setup();
    const { highlight } = setupNoCook({ helpYourself: true, noCook: true }, [alice]);

    await user.tab();
    expect(document.activeElement).toBe(cookButton(HELP));
    await user.tab();
    expect(document.activeElement).toBe(cookButton(NONE));
    await user.keyboard('{Enter}');
    expect(highlight.selected).toEqual(NO_COOK);
    await user.keyboard(' ');
    expect(highlight.selected).toBeNull();
  });

  it('ends a No cook hover when its button goes away', async () => {
    const highlight = new Highlight();
    const { rerender } = render(HighlightPicker, {
      props: { attendees: people, noCook: true },
      context: highlightContext(highlight)
    });
    await fireEvent.pointerEnter(cookButton(NONE), { pointerType: 'mouse' });
    expect(highlight.shown).toEqual(NO_COOK);

    await rerender({ attendees: people, noCook: false });
    expect(highlight.shown).toBeNull();
  });
});
