import '#lib/test/dialog.js';
import type { BeforeNavigate } from '$app/navigation';
import { cleanup, render, screen, within } from '@testing-library/svelte';
import { onDestroy, tick } from 'svelte';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { t } from '#lib/i18n/en.js';
import UnsavedGuard from './UnsavedGuard.svelte';

/**
 * The navigation hooks of the guards rendered now, in the order they were
 * added, and where a guard sends the user. As in SvelteKit (3.4), every hook
 * is called, in that order, with the same navigation object.
 */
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

const origin = 'http://localhost';
const here = '/recipes/abc';
const elsewhere = '/holidays/h1/plan';
const message = 'Your changes to this thing will be lost.';

/** Something on the page the user was on when they tried to leave. */
let field: HTMLInputElement;
beforeEach(() => {
  navigation.goto.mockClear();
  field = document.createElement('input');
  field.setAttribute('aria-label', 'Name');
  document.body.append(field);
});
afterEach(() => field.remove());

const leaveDialog = () => screen.queryByRole('dialog', { name: t('unsaved.heading') });

/** Runs the guard on a navigation, as SvelteKit would, and says whether it was cancelled. */
async function navigate(
  to = elsewhere,
  {
    from = here,
    ...more
  }: { from?: string; type?: BeforeNavigate['type']; delta?: number; willUnload?: boolean } = {}
) {
  const cancel = vi.fn();
  const at = (path: string) => ({ url: new URL(path, origin), params: {}, route: { id: null } });
  const event = {
    type: 'link',
    from: at(from),
    to: at(to),
    willUnload: false,
    complete: Promise.resolve(),
    cancel,
    ...more
  } as unknown as BeforeNavigate; // Only what the guard reads.
  for (const guard of navigation.guards) guard(event);
  await tick();
  return cancel.mock.calls.length > 0;
}

/** Whether the page would ask before a tab close or reload. */
function unloadBlocked() {
  const event = new Event('beforeunload', { cancelable: true });
  window.dispatchEvent(event);
  return event.defaultPrevented;
}

function setup(unsaved = true) {
  const user = userEvent.setup();
  const rendered = render(UnsavedGuard, { unsaved, message });
  return { user, ...rendered };
}

/** Two guards at once, as for an ingredient form inside a sheet. */
function setupNested({ outer = true, inner = true } = {}) {
  const user = userEvent.setup();
  render(UnsavedGuard, { unsaved: outer, message });
  render(UnsavedGuard, { unsaved: inner, message });
  return { user };
}

const leaveDialogs = () => screen.queryAllByRole('dialog', { name: t('unsaved.heading') });

async function answer(label: string, user: ReturnType<typeof userEvent.setup>) {
  const [dialog] = leaveDialogs();
  await user.click(within(dialog as HTMLElement).getByRole('button', { name: label }));
}

describe('UnsavedGuard', () => {
  it('never asks while there’s nothing unsaved', async () => {
    setup(false);

    expect(await navigate()).toBe(false);
    expect(await navigate(elsewhere, { type: 'popstate', delta: -1 })).toBe(false);
    expect(leaveDialog()).toBeNull();
    expect(unloadBlocked()).toBe(false);
  });

  it('cancels a link while unsaved, and asks with the message', async () => {
    setup();

    expect(await navigate()).toBe(true);
    const dialog = leaveDialog();
    expect(dialog).not.toBeNull();
    expect(within(dialog as HTMLElement).getByText(message)).toBeTruthy();
  });

  it('stays on Stay, with focus back where it was, and still asks next time', async () => {
    const { user } = setup();
    field.focus();

    await navigate();
    const dialog = leaveDialog() as HTMLElement;
    await user.click(within(dialog).getByRole('button', { name: t('unsaved.stay') }));

    expect(leaveDialog()).toBeNull();
    expect(navigation.goto).not.toHaveBeenCalled();
    await vi.waitFor(() => expect(document.activeElement).toBe(field));
    expect(await navigate()).toBe(true);
  });

  it('goes on to where it was headed on Leave, without asking again', async () => {
    const { user } = setup();

    await navigate();
    const dialog = leaveDialog() as HTMLElement;
    await user.click(within(dialog).getByRole('button', { name: t('unsaved.confirm') }));

    expect(navigation.goto).toHaveBeenCalledWith(new URL(elsewhere, origin));
    expect(await navigate(elsewhere, { type: 'goto' })).toBe(false);
  });

  it('asks on Back once the history has settled, and Leave repeats the same step', async () => {
    const go = vi.spyOn(window.history, 'go').mockImplementation(() => undefined);
    const { user } = setup();

    expect(await navigate(elsewhere, { type: 'popstate', delta: -2 })).toBe(true);
    // Not until SvelteKit's step back to this entry has settled: Chromium closes a modal opened before.
    expect(leaveDialog()).toBeNull();
    window.dispatchEvent(new PopStateEvent('popstate'));
    expect(leaveDialog()).toBeNull();
    await vi.waitFor(() => expect(leaveDialog()).not.toBeNull());
    await user.click(
      within(leaveDialog() as HTMLElement).getByRole('button', { name: t('unsaved.confirm') })
    );

    expect(go).toHaveBeenCalledWith(-2);
    expect(navigation.goto).not.toHaveBeenCalled();
    expect(await navigate(elsewhere, { type: 'popstate', delta: -2 })).toBe(false);
    go.mockRestore();
  });

  it('doesn’t ask after a Back if it’s gone before the history settles', async () => {
    vi.useFakeTimers();
    try {
      const { unmount } = setup();
      await navigate(elsewhere, { type: 'popstate', delta: -1 });
      window.dispatchEvent(new PopStateEvent('popstate'));
      unmount();
      // The pending ask is cleared with the guard, so nothing throws or opens.
      vi.runAllTimers();
      expect(leaveDialog()).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });

  it('lets a navigation within the same page go', async () => {
    setup();

    expect(await navigate(`${here}?recipe=x`, { type: 'goto' })).toBe(false);
    expect(leaveDialog()).toBeNull();
  });

  it('leaves a tab close or reload to the browser’s own prompt, only while unsaved', async () => {
    const { rerender } = setup();

    expect(await navigate('https://example.com/', { willUnload: true })).toBe(false);
    expect(leaveDialog()).toBeNull();
    expect(unloadBlocked()).toBe(true);

    await rerender({ unsaved: false, message });
    expect(unloadBlocked()).toBe(false);

    await rerender({ unsaved: true, message });
    expect(unloadBlocked()).toBe(true);
  });

  it('asks for a way out that isn’t a navigation, and runs it only on Leave', async () => {
    const { user, component } = setup();
    const onleave = vi.fn();
    const { confirmLeave } = component as { confirmLeave: (then: () => void) => void };
    field.focus();

    confirmLeave(onleave);
    await tick();
    let dialog = leaveDialog() as HTMLElement;
    expect(within(dialog).getByText(message)).toBeTruthy();
    await user.click(within(dialog).getByRole('button', { name: t('unsaved.stay') }));

    expect(onleave).not.toHaveBeenCalled();
    await vi.waitFor(() => expect(document.activeElement).toBe(field));

    confirmLeave(onleave);
    await tick();
    dialog = leaveDialog() as HTMLElement;
    await user.click(within(dialog).getByRole('button', { name: t('unsaved.confirm') }));

    expect(onleave).toHaveBeenCalledOnce();
    expect(navigation.goto).not.toHaveBeenCalled();
  });

  it('lets its owner’s own exits go without asking', async () => {
    const { component } = setup();

    (component as { allowLeave(): void }).allowLeave();

    expect(await navigate()).toBe(false);
    expect(leaveDialog()).toBeNull();
  });
});

describe('UnsavedGuard, nested', () => {
  it('asks once for a link with two guards unsaved', async () => {
    setupNested();

    expect(await navigate()).toBe(true);
    expect(leaveDialogs()).toHaveLength(1);
  });

  it('goes on once on Leave, letting every guard through without asking again', async () => {
    const { user } = setupNested();

    await navigate();
    await answer(t('unsaved.confirm'), user);

    expect(navigation.goto).toHaveBeenCalledOnce();
    expect(navigation.goto).toHaveBeenCalledWith(new URL(elsewhere, origin));
    expect(await navigate(elsewhere, { type: 'goto' })).toBe(false);
    expect(leaveDialogs()).toHaveLength(0);
  });

  it('keeps both on Stay, and asks once again next time', async () => {
    const { user } = setupNested();

    await navigate();
    await answer(t('unsaved.stay'), user);

    expect(leaveDialogs()).toHaveLength(0);
    expect(navigation.goto).not.toHaveBeenCalled();
    expect(await navigate()).toBe(true);
    expect(leaveDialogs()).toHaveLength(1);
  });

  it('asks once on Back, and Leave repeats the history step once', async () => {
    const go = vi.spyOn(window.history, 'go').mockImplementation(() => undefined);
    try {
      const { user } = setupNested();

      expect(await navigate(elsewhere, { type: 'popstate', delta: -1 })).toBe(true);
      window.dispatchEvent(new PopStateEvent('popstate'));
      await vi.waitFor(() => expect(leaveDialogs()).toHaveLength(1));
      // Neither guard opens a second question a moment later.
      await new Promise((resolve) => setTimeout(resolve, 150));
      expect(leaveDialogs()).toHaveLength(1);
      await answer(t('unsaved.confirm'), user);

      expect(go).toHaveBeenCalledOnce();
      expect(go).toHaveBeenCalledWith(-1);
      expect(await navigate(elsewhere, { type: 'popstate', delta: -1 })).toBe(false);
      expect(leaveDialogs()).toHaveLength(0);
    } finally {
      go.mockRestore();
    }
  });

  it('asks with only the inner one unsaved', async () => {
    setupNested({ outer: false });

    expect(await navigate()).toBe(true);
    expect(leaveDialogs()).toHaveLength(1);
  });

  it('asks with only the outer one unsaved', async () => {
    setupNested({ inner: false });

    expect(await navigate()).toBe(true);
    expect(leaveDialogs()).toHaveLength(1);
  });

  it('lets nothing through once the page it left is gone', async () => {
    const { user } = setupNested();
    await navigate();
    await answer(t('unsaved.confirm'), user);
    // The navigation never reaches the guards (another blocked it), and the page goes.
    cleanup();

    setup();
    expect(await navigate()).toBe(true);
  });
});
