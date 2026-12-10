import '#lib/test/dialog.js';
import type { BeforeNavigate } from '$app/navigation';
import { render, screen, within } from '@testing-library/svelte';
import userEvent from '@testing-library/user-event';
import { createRawSnippet, onDestroy, tick } from 'svelte';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { t } from '#lib/i18n/en.js';
import Sheet from './Sheet.svelte';
import UnsavedGuard from './UnsavedGuard.svelte';

/** The navigation hooks of the guards rendered now, and where a guard sends the user. */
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

const body = createRawSnippet(() => ({
  render: () => '<div><input aria-label="Inside" /></div>'
}));

function setup(open: boolean) {
  const opener = document.createElement('button');
  opener.textContent = 'Opener';
  document.body.append(opener);
  opener.focus();
  const showModal = vi.spyOn(HTMLDialogElement.prototype, 'showModal');
  const onclose = vi.fn();
  const view = render(Sheet, { open, title: 'Add a thing', onclose, children: body });
  return { view, opener, showModal, onclose, user: userEvent.setup() };
}

describe('Sheet', () => {
  it('is closed and empty while not open', () => {
    const { showModal } = setup(false);

    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.queryByLabelText('Inside')).toBeNull();
    expect(showModal).not.toHaveBeenCalled();
  });

  it('opens as a modal, named by its title heading', () => {
    const { showModal } = setup(true);

    expect(showModal).toHaveBeenCalledOnce();
    const dialog = screen.getByRole('dialog', { name: 'Add a thing' });
    expect(screen.getByRole('heading', { level: 2, name: 'Add a thing' })).toBeTruthy();
    expect(dialog.contains(screen.getByLabelText('Inside'))).toBe(true);
  });

  it('closes on Escape, tells its owner, and gives focus back to the opener', async () => {
    const { user, opener, onclose } = setup(true);
    screen.getByLabelText('Inside').focus();

    await user.keyboard('{Escape}');

    expect(screen.queryByRole('dialog')).toBeNull();
    expect(onclose).toHaveBeenCalledOnce();
    expect(document.activeElement).toBe(opener);
  });

  it('leaves an Escape that something inside has used', async () => {
    const { user, onclose } = setup(true);
    const inside = screen.getByLabelText('Inside');
    inside.addEventListener('keydown', (event) => event.preventDefault());
    inside.focus();

    await user.keyboard('{Escape}');

    expect(screen.getByRole('dialog')).toBeTruthy();
    expect(onclose).not.toHaveBeenCalled();
  });

  it('closes when its owner closes it, giving focus back', async () => {
    const { view, opener, onclose } = setup(true);
    screen.getByLabelText('Inside').focus();

    await view.rerender({ open: false });

    expect(screen.queryByRole('dialog')).toBeNull();
    expect(onclose).toHaveBeenCalledOnce();
    expect(document.activeElement).toBe(opener);
  });

  it('leaves focus where it has moved on to before the close event comes', async () => {
    // A browser fires `close` a task after `close()`, by which time a quick
    // Tab may have moved on from the opener it gave focus back to.
    const close = vi.spyOn(HTMLDialogElement.prototype, 'close').mockImplementation(function (
      this: HTMLDialogElement
    ) {
      this.open = false;
    });
    const { view, opener, onclose } = setup(true);
    const dialog = screen.getByRole('dialog');
    const next = document.createElement('a');
    next.href = '#next';
    document.body.append(next);

    await view.rerender({ open: false });
    opener.focus();
    next.focus();
    dialog.dispatchEvent(new Event('close'));

    expect(onclose).toHaveBeenCalledOnce();
    expect(document.activeElement).toBe(next);
    close.mockRestore();
    next.remove();
  });

  it('follows a new title', async () => {
    const { view } = setup(true);

    await view.rerender({ title: 'Edit a thing' });

    expect(screen.getByRole('dialog', { name: 'Edit a thing' })).toBeTruthy();
  });
});

describe('Sheet with unsaved edits', () => {
  const message = 'Your changes to this thing will be lost.';
  const leaveDialog = () => screen.queryByRole('dialog', { name: t('unsaved.heading') });

  function setupUnsaved(unsaved = true) {
    const opener = document.createElement('button');
    opener.textContent = 'Opener';
    document.body.append(opener);
    opener.focus();
    const onclose = vi.fn();
    const view = render(Sheet, {
      open: true,
      title: 'Add a thing',
      unsaved,
      unsavedMessage: message,
      onclose,
      children: body
    });
    const sheet = screen.getByRole('dialog', { name: 'Add a thing' });
    return { view, opener, onclose, sheet, user: userEvent.setup() };
  }

  /** The browser's close watcher: Android's Back gesture, with no Escape before it. */
  function back(dialog: HTMLElement) {
    const event = new Event('cancel', { cancelable: true });
    dialog.dispatchEvent(event);
    return event;
  }

  it('closes on Escape at once, without asking', async () => {
    const { user, onclose } = setupUnsaved();
    screen.getByLabelText('Inside').focus();

    await user.keyboard('{Escape}');

    expect(leaveDialog()).toBeNull();
    expect(screen.queryByRole('dialog', { name: 'Add a thing' })).toBeNull();
    expect(onclose).toHaveBeenCalledOnce();
  });

  it('leaves the cancel that follows its Escape alone', async () => {
    const { user, sheet, onclose } = setupUnsaved();
    const inside = screen.getByLabelText('Inside');
    inside.addEventListener('keydown', (event) => event.preventDefault());
    inside.focus();

    // A picker used the Escape; some browsers still send the dialog a cancel.
    await user.keyboard('{Escape}');
    const cancel = back(sheet);

    expect(cancel.defaultPrevented).toBe(true);
    expect(leaveDialog()).toBeNull();
    expect(screen.getByRole('dialog', { name: 'Add a thing' })).toBeTruthy();
    expect(onclose).not.toHaveBeenCalled();
  });

  it('asks on Back, and Stay keeps it open with focus back', async () => {
    const { user, sheet, onclose } = setupUnsaved();
    const inside = screen.getByLabelText('Inside');
    inside.focus();

    const cancel = back(sheet);
    await tick();

    expect(cancel.defaultPrevented).toBe(true);
    const dialog = leaveDialog() as HTMLElement;
    expect(dialog).not.toBeNull();
    expect(within(dialog).getByText(message)).toBeTruthy();
    await user.click(within(dialog).getByRole('button', { name: t('unsaved.stay') }));

    expect(leaveDialog()).toBeNull();
    expect(screen.getByRole('dialog', { name: 'Add a thing' })).toBeTruthy();
    expect(onclose).not.toHaveBeenCalled();
    await vi.waitFor(() => expect(document.activeElement).toBe(inside));
  });

  it('closes on Back after Leave, telling its owner', async () => {
    const { user, sheet, onclose, opener } = setupUnsaved();
    screen.getByLabelText('Inside').focus();

    back(sheet);
    await tick();
    await user.click(
      within(leaveDialog() as HTMLElement).getByRole('button', { name: t('unsaved.confirm') })
    );

    expect(leaveDialog()).toBeNull();
    expect(screen.queryByRole('dialog', { name: 'Add a thing' })).toBeNull();
    expect(onclose).toHaveBeenCalledOnce();
    expect(navigation.goto).not.toHaveBeenCalled();
    await vi.waitFor(() => expect(document.activeElement).toBe(opener));
  });

  it('closes on Back while nothing is unsaved', async () => {
    const { sheet, onclose } = setupUnsaved(false);

    back(sheet);
    await tick();

    expect(leaveDialog()).toBeNull();
    expect(screen.queryByRole('dialog', { name: 'Add a thing' })).toBeNull();
    expect(onclose).toHaveBeenCalledOnce();
  });

  it('closes on Back, unsaved edits elsewhere on the page aside', async () => {
    // A guard that isn't inside the sheet: an inline form behind it, say.
    render(UnsavedGuard, { unsaved: true, message: 'Elsewhere' });
    const { sheet, onclose } = setupUnsaved(false);

    back(sheet);
    await tick();

    expect(leaveDialog()).toBeNull();
    expect(screen.queryByRole('dialog', { name: 'Add a thing' })).toBeNull();
    expect(onclose).toHaveBeenCalledOnce();
  });

  it('keeps an Escape in its question from closing the sheet', async () => {
    const { user, sheet, onclose } = setupUnsaved();

    back(sheet);
    await tick();
    const dialog = leaveDialog() as HTMLElement;
    within(dialog)
      .getByRole('button', { name: t('unsaved.stay') })
      .focus();
    await user.keyboard('{Escape}');

    expect(screen.getByRole('dialog', { name: 'Add a thing' })).toBeTruthy();
    expect(onclose).not.toHaveBeenCalled();
  });

  it('asks before a link while unsaved', async () => {
    setupUnsaved();

    expect(await navigate()).toBe(true);
    expect(leaveDialog()).not.toBeNull();
  });

  it('doesn’t ask before a link while nothing is unsaved', async () => {
    setupUnsaved(false);

    expect(await navigate()).toBe(false);
  });

  it('doesn’t ask before a link once closed', async () => {
    const { view, onclose } = setupUnsaved();

    await view.rerender({ open: false });

    expect(onclose).toHaveBeenCalledOnce();
    expect(await navigate()).toBe(false);
    expect(leaveDialog()).toBeNull();
  });
});
