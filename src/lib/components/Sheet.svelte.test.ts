import '#lib/test/dialog.js';
import { render, screen } from '@testing-library/svelte';
import userEvent from '@testing-library/user-event';
import { createRawSnippet } from 'svelte';
import { describe, expect, it, vi } from 'vitest';
import Sheet from './Sheet.svelte';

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
