import { describe, expect, it, vi } from 'vitest';
import { canShare, shareOrCopy, type NavigatorLike } from './share-list.js';

const abortError = () => new DOMException('Share cancelled', 'AbortError');

describe('canShare', () => {
  it('is true when the navigator can share', () => {
    expect(canShare({ share: vi.fn() })).toBe(true);
  });

  it('is false when the navigator has no share', () => {
    expect(canShare({ clipboard: { writeText: vi.fn() } })).toBe(false);
  });

  it('is false with no navigator', () => {
    expect(canShare(undefined)).toBe(false);
  });
});

describe('shareOrCopy', () => {
  it('shares the text when share exists', async () => {
    const nav = {
      share: vi.fn().mockResolvedValue(undefined),
      clipboard: { writeText: vi.fn() }
    } satisfies NavigatorLike;
    await expect(shareOrCopy('list', nav)).resolves.toBe('shared');
    expect(nav.share).toHaveBeenCalledWith({ text: 'list' });
    expect(nav.clipboard.writeText).not.toHaveBeenCalled();
  });

  it('passes the title when given', async () => {
    const nav = { share: vi.fn().mockResolvedValue(undefined) } satisfies NavigatorLike;
    await expect(shareOrCopy('list', nav, 'Trip')).resolves.toBe('shared');
    expect(nav.share).toHaveBeenCalledWith({ text: 'list', title: 'Trip' });
  });

  it('is cancelled when the share sheet is dismissed', async () => {
    const nav = {
      share: vi.fn().mockRejectedValue(abortError()),
      clipboard: { writeText: vi.fn() }
    } satisfies NavigatorLike;
    await expect(shareOrCopy('list', nav)).resolves.toBe('cancelled');
    expect(nav.clipboard.writeText).not.toHaveBeenCalled();
  });

  it('falls back to the clipboard on another share error', async () => {
    const nav = {
      share: vi.fn().mockRejectedValue(new DOMException('No', 'NotAllowedError')),
      clipboard: { writeText: vi.fn().mockResolvedValue(undefined) }
    } satisfies NavigatorLike;
    await expect(shareOrCopy('list', nav)).resolves.toBe('copied');
    expect(nav.clipboard.writeText).toHaveBeenCalledWith('list');
  });

  it('fails when sharing and the clipboard both fail', async () => {
    const nav = {
      share: vi.fn().mockRejectedValue(new Error('boom')),
      clipboard: { writeText: vi.fn().mockRejectedValue(new Error('denied')) }
    } satisfies NavigatorLike;
    await expect(shareOrCopy('list', nav)).resolves.toBe('failed');
  });

  it('copies when there is no share', async () => {
    const nav = {
      clipboard: { writeText: vi.fn().mockResolvedValue(undefined) }
    } satisfies NavigatorLike;
    await expect(shareOrCopy('list', nav)).resolves.toBe('copied');
    expect(nav.clipboard.writeText).toHaveBeenCalledWith('list');
  });

  it('fails when the clipboard rejects', async () => {
    const nav = {
      clipboard: { writeText: vi.fn().mockRejectedValue(new Error('denied')) }
    } satisfies NavigatorLike;
    await expect(shareOrCopy('list', nav)).resolves.toBe('failed');
  });

  it('fails when there is no clipboard', async () => {
    await expect(shareOrCopy('list', {})).resolves.toBe('failed');
  });

  it('fails with no navigator', async () => {
    await expect(shareOrCopy('list', undefined)).resolves.toBe('failed');
  });
});
