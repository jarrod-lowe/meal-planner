import { render, screen } from '@testing-library/svelte';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { t } from '#lib/i18n/en.js';
import type { NavigatorLike } from './share-list.js';
import ShareListButton from './ShareListButton.svelte';

const TEXT = 'Big shop · Sat 2 Jan 10:00\n\nPantry\n- Beans, 3 can';
const TRIP = 'Big shop, Sat 2 Jan 10:00';

function clipboardNav(writeText = vi.fn<(text: string) => Promise<void>>(async () => {})) {
  return { nav: { clipboard: { writeText } } satisfies NavigatorLike, writeText };
}

function shareNav(
  share = vi.fn<(data: { text: string; title?: string }) => Promise<void>>(async () => {})
) {
  return {
    nav: { share, clipboard: { writeText: vi.fn(async () => {}) } } satisfies NavigatorLike,
    share
  };
}

function setup(props: {
  nav: NavigatorLike;
  variant?: 'text' | 'icon';
  announce?: (message: string) => void;
  fakeTimers?: boolean;
}) {
  const { fakeTimers, ...rest } = props;
  const user = userEvent.setup(
    fakeTimers ? { advanceTimers: vi.advanceTimersByTime.bind(vi) } : {}
  );
  const text = vi.fn(() => TEXT);
  const result = render(ShareListButton, { text, trip: TRIP, ...rest });
  return { user, text, ...result };
}

const liveRegion = (container: HTMLElement) =>
  container.querySelector<HTMLElement>('[aria-live="polite"]');

afterEach(() => {
  vi.useRealTimers();
});

describe('ShareListButton', () => {
  it('is labelled Copy list where the browser has no share sheet', () => {
    setup({ nav: clipboardNav().nav });

    expect(screen.getByRole('button', { name: t('shopping.copyList') })).toBeTruthy();
  });

  it('is labelled Share list where the browser can share', () => {
    setup({ nav: shareNav().nav });

    expect(screen.getByRole('button', { name: t('shopping.shareList') })).toBeTruthy();
  });

  it('names the trip on the icon-only variant', () => {
    setup({ nav: shareNav().nav, variant: 'icon' });

    const button = screen.getByRole('button', {
      name: t('shopping.shareListLabel', { trip: TRIP })
    });
    expect(button.textContent?.trim()).toBe('');
    expect(button.querySelector('svg')?.getAttribute('aria-hidden')).toBe('true');
  });

  it('names the trip with Copy list on the icon variant without a share sheet', () => {
    setup({ nav: clipboardNav().nav, variant: 'icon' });

    expect(
      screen.getByRole('button', { name: t('shopping.copyListLabel', { trip: TRIP }) })
    ).toBeTruthy();
  });

  it('copies the text and announces List copied in its own live region', async () => {
    const { nav, writeText } = clipboardNav();
    const { user, container } = setup({ nav });

    await user.click(screen.getByRole('button', { name: t('shopping.copyList') }));

    expect(writeText).toHaveBeenCalledWith(TEXT);
    const region = liveRegion(container);
    expect(region?.textContent?.trim()).toBe(t('shopping.listCopied'));
  });

  it('announces List copied with the trip on the icon variant', async () => {
    const { nav } = clipboardNav();
    const { user, container } = setup({ nav, variant: 'icon' });

    await user.click(screen.getByRole('button'));

    expect(liveRegion(container)?.textContent?.trim()).toBe(
      t('shopping.listCopiedTrip', { trip: TRIP })
    );
  });

  it('uses the announce prop instead of its own live region', async () => {
    const announce = vi.fn();
    const { user, container } = setup({ nav: clipboardNav().nav, announce });

    await user.click(screen.getByRole('button'));

    expect(announce).toHaveBeenCalledWith(t('shopping.listCopied'));
    expect(liveRegion(container)).toBeNull();
  });

  it('announces and shows a failure when the clipboard refuses', async () => {
    const { nav } = clipboardNav(vi.fn(async () => Promise.reject(new Error('denied'))));
    const { user, container } = setup({ nav });

    await user.click(screen.getByRole('button'));

    expect(liveRegion(container)?.textContent?.trim()).toBe(t('shopping.copyFailed'));
    const visible = [...container.querySelectorAll('.error')];
    expect(visible.map((el) => el.textContent?.trim())).toEqual([t('shopping.copyFailed')]);
    expect(screen.queryByText(t('shopping.tick'))).toBeNull();
  });

  it('announces a failure through the announce prop too', async () => {
    const announce = vi.fn();
    const { nav } = clipboardNav(vi.fn(async () => Promise.reject(new Error('denied'))));
    const { user } = setup({ nav, announce });

    await user.click(screen.getByRole('button'));

    expect(announce).toHaveBeenCalledWith(t('shopping.copyFailed'));
    expect(screen.getByText(t('shopping.copyFailed'))).toBeTruthy();
  });

  it('announces nothing when the share sheet is dismissed', async () => {
    const abort = Object.assign(new Error('dismissed'), { name: 'AbortError' });
    const { nav } = shareNav(vi.fn(async () => Promise.reject(abort)));
    const announce = vi.fn();
    const { user } = setup({ nav, announce });

    await user.click(screen.getByRole('button'));

    expect(announce).not.toHaveBeenCalled();
    expect(screen.queryByText(t('shopping.tick'))).toBeNull();
    expect(screen.queryByText(t('shopping.copyFailed'))).toBeNull();
  });

  it('shares the text and announces nothing', async () => {
    const { nav, share } = shareNav();
    const { user, container } = setup({ nav });

    await user.click(screen.getByRole('button'));

    expect(share).toHaveBeenCalledWith(expect.objectContaining({ text: TEXT }));
    expect(liveRegion(container)?.textContent?.trim()).toBe('');
  });

  it('shows a tick for about two seconds after copying', async () => {
    vi.useFakeTimers();
    const { user } = setup({ nav: clipboardNav().nav, fakeTimers: true });

    await user.click(screen.getByRole('button'));

    expect(screen.getByText(t('shopping.tick')).getAttribute('aria-hidden')).toBe('true');
    await vi.advanceTimersByTimeAsync(1900);
    expect(screen.queryByText(t('shopping.tick'))).toBeTruthy();
    await vi.advanceTimersByTimeAsync(200);
    expect(screen.queryByText(t('shopping.tick'))).toBeNull();
  });

  it('shows a tick in place of the icon after sharing', async () => {
    vi.useFakeTimers();
    const { user } = setup({ nav: shareNav().nav, variant: 'icon', fakeTimers: true });
    const button = screen.getByRole('button');

    await user.click(button);

    expect(button.textContent?.trim()).toBe(t('shopping.tick'));
    expect(button.querySelector('svg')).toBeNull();
    await vi.advanceTimersByTimeAsync(2100);
    expect(button.querySelector('svg')).toBeTruthy();
  });

  it('shows the copy icon before the label on the text variant', () => {
    setup({ nav: clipboardNav().nav });
    const button = screen.getByRole('button', { name: t('shopping.copyList') });

    const svg = button.querySelector('svg');
    expect(svg?.getAttribute('aria-hidden')).toBe('true');
    expect(svg?.getAttribute('data-icon')).toBe('copy');
    expect(button.firstElementChild).toBe(svg);
    expect(button.textContent?.trim()).toBe(t('shopping.copyList'));
  });

  it('shows the share icon before the label on the text variant where the browser can share', () => {
    setup({ nav: shareNav().nav });
    const button = screen.getByRole('button', { name: t('shopping.shareList') });

    const svg = button.querySelector('svg');
    expect(svg?.getAttribute('aria-hidden')).toBe('true');
    expect(svg?.getAttribute('data-icon')).toBe('share');
    expect(button.firstElementChild).toBe(svg);
  });

  it('shows a tick in place of the icon on the text variant after copying', async () => {
    vi.useFakeTimers();
    const { user } = setup({ nav: clipboardNav().nav, fakeTimers: true });
    const button = screen.getByRole('button', { name: t('shopping.copyList') });

    await user.click(button);

    expect(button.querySelector('svg')).toBeNull();
    expect(button.firstElementChild?.textContent).toBe(t('shopping.tick'));
    expect(screen.getByRole('button', { name: t('shopping.copyList') })).toBe(button);
    await vi.advanceTimersByTimeAsync(2100);
    expect(button.querySelector('svg')?.getAttribute('data-icon')).toBe('copy');
    expect(screen.queryByText(t('shopping.tick'))).toBeNull();
  });

  it('shows a tick in place of the share icon on the text variant after sharing', async () => {
    vi.useFakeTimers();
    const { user } = setup({ nav: shareNav().nav, fakeTimers: true });
    const button = screen.getByRole('button', { name: t('shopping.shareList') });

    await user.click(button);

    expect(button.querySelector('svg')).toBeNull();
    expect(screen.getByRole('button', { name: t('shopping.shareList') })).toBe(button);
    await vi.advanceTimersByTimeAsync(2100);
    expect(button.querySelector('svg')?.getAttribute('data-icon')).toBe('share');
  });

  it('builds the text only when pressed', async () => {
    const { user, text } = setup({ nav: clipboardNav().nav });
    expect(text).not.toHaveBeenCalled();

    await user.click(screen.getByRole('button'));

    expect(text).toHaveBeenCalledOnce();
  });

  it('works from the keyboard', async () => {
    const { nav, writeText } = clipboardNav();
    const { user } = setup({ nav });

    await user.tab();
    expect(document.activeElement).toBe(screen.getByRole('button'));
    await user.keyboard('{Enter}');
    expect(writeText).toHaveBeenCalledTimes(1);
    await user.keyboard(' ');
    expect(writeText).toHaveBeenCalledTimes(2);
  });

  it('clears a shown failure on the next successful copy', async () => {
    const writeText = vi
      .fn<(text: string) => Promise<void>>(async () => {})
      .mockRejectedValueOnce(new Error('denied'));
    const { user } = setup({ nav: clipboardNav(writeText).nav, announce: vi.fn() });
    const button = screen.getByRole('button');

    await user.click(button);
    expect(screen.getByText(t('shopping.copyFailed'))).toBeTruthy();
    await user.click(button);

    expect(screen.queryByText(t('shopping.copyFailed'))).toBeNull();
  });
});
