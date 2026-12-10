// Sharing or copying a trip's shopping list (COPY_SHOPPING_LIST.md, Decisions).
// Where the browser can share, it opens the share sheet; otherwise, or when
// sharing fails for any reason but being dismissed, it copies to the clipboard.

/** The parts of the browser's `navigator` this needs, so tests can pass a fake. */
export interface NavigatorLike {
  share?: (data: { text: string; title?: string }) => Promise<void>;
  clipboard?: { writeText: (text: string) => Promise<void> };
}

/** What happened: shared, copied, the share sheet was dismissed, or nothing worked. */
export type ShareListResult = 'shared' | 'copied' | 'cancelled' | 'failed';

/** Whether the browser can open a share sheet, rather than only copy. */
export function canShare(nav: NavigatorLike | undefined): boolean {
  return typeof nav?.share === 'function';
}

/** Shares the text if the browser can, else copies it to the clipboard. */
export async function shareOrCopy(
  text: string,
  nav: NavigatorLike | undefined,
  title?: string
): Promise<ShareListResult> {
  if (nav?.share) {
    try {
      await nav.share(title === undefined ? { text } : { text, title });
      return 'shared';
    } catch (error) {
      if (isAbort(error)) return 'cancelled';
    }
  }
  return copy(text, nav);
}

/** The share sheet was dismissed. Checked by name, as not every DOMException is an Error. */
function isAbort(error: unknown): boolean {
  return (
    typeof error === 'object' && error !== null && 'name' in error && error.name === 'AbortError'
  );
}

async function copy(text: string, nav: NavigatorLike | undefined): Promise<ShareListResult> {
  if (!nav?.clipboard) return 'failed';
  try {
    await nav.clipboard.writeText(text);
    return 'copied';
  } catch {
    return 'failed';
  }
}
