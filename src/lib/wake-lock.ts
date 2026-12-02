/**
 * Keeps the screen awake while a page is open, using the Screen Wake Lock
 * API. The browser drops the lock when the page is hidden, so it's requested
 * again whenever the page becomes visible. Does nothing where the API is
 * missing or the request is refused.
 *
 * @returns a function that releases the lock and stops requesting it.
 */
export function keepAwake(): () => void {
  let released = false;
  let sentinel: WakeLockSentinel | undefined;

  const request = () => {
    if (released) return;
    const wakeLock = typeof navigator === 'undefined' ? undefined : navigator.wakeLock;
    if (!wakeLock) return;
    let pending: Promise<WakeLockSentinel>;
    try {
      pending = wakeLock.request('screen');
    } catch {
      return;
    }
    pending.then(
      (lock) => {
        if (released) {
          lock.release().catch(() => {});
        } else {
          sentinel = lock;
        }
      },
      () => {}
    );
  };

  const onVisibilityChange = () => {
    if (document.visibilityState === 'visible') request();
  };

  request();
  document.addEventListener('visibilitychange', onVisibilityChange);

  return () => {
    if (released) return;
    released = true;
    document.removeEventListener('visibilitychange', onVisibilityChange);
    sentinel?.release().catch(() => {});
    sentinel = undefined;
  };
}
