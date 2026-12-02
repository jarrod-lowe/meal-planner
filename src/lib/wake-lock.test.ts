import { afterEach, beforeEach, describe, expect, it, vi, type Mock } from 'vitest';
import { keepAwake } from './wake-lock';

type Sentinel = { release: ReturnType<typeof vi.fn> };

let visibilityState: DocumentVisibilityState;
let doc: EventTarget & { visibilityState: DocumentVisibilityState };
let sentinels: Sentinel[];
let request: Mock<(type: WakeLockType) => Promise<Sentinel>>;

function newSentinel(): Sentinel {
  const s = { release: vi.fn(() => Promise.resolve()) };
  sentinels.push(s);
  return s;
}

function setVisibility(state: DocumentVisibilityState) {
  visibilityState = state;
  doc.dispatchEvent(new Event('visibilitychange'));
}

// Lets pending promise callbacks run.
const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

beforeEach(() => {
  visibilityState = 'visible';
  doc = Object.defineProperty(new EventTarget(), 'visibilityState', {
    get: () => visibilityState
  }) as typeof doc;
  sentinels = [];
  request = vi.fn<(type: WakeLockType) => Promise<Sentinel>>(() => Promise.resolve(newSentinel()));
  vi.stubGlobal('document', doc);
  vi.stubGlobal('navigator', { wakeLock: { request } });
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('keepAwake', () => {
  it("requests a 'screen' wake lock once", async () => {
    keepAwake();
    await flush();
    expect(request).toHaveBeenCalledTimes(1);
    expect(request).toHaveBeenCalledWith('screen');
  });

  it('requests again when the document becomes visible', async () => {
    keepAwake();
    await flush();
    setVisibility('hidden');
    await flush();
    expect(request).toHaveBeenCalledTimes(1);
    setVisibility('visible');
    await flush();
    expect(request).toHaveBeenCalledTimes(2);
  });

  it('releases the held lock and stops listening when released', async () => {
    const release = keepAwake();
    await flush();
    release();
    await flush();
    expect(sentinels[0]?.release).toHaveBeenCalledTimes(1);
    setVisibility('hidden');
    setVisibility('visible');
    await flush();
    expect(request).toHaveBeenCalledTimes(1);
  });

  it('releases a lock that arrives after release', async () => {
    let resolve: (s: Sentinel) => void = () => {};
    request.mockImplementationOnce(() => new Promise<Sentinel>((r) => (resolve = r)));
    const release = keepAwake();
    release();
    resolve(newSentinel());
    await flush();
    expect(sentinels[0]?.release).toHaveBeenCalledTimes(1);
  });

  it('does nothing without the wake lock API', async () => {
    vi.stubGlobal('navigator', {});
    const release = keepAwake();
    setVisibility('hidden');
    setVisibility('visible');
    await flush();
    expect(() => release()).not.toThrow();
  });

  it("doesn't throw or leave a rejection when the request is refused", async () => {
    const unhandled = vi.fn();
    process.on('unhandledRejection', unhandled);
    try {
      request.mockImplementation(() => Promise.reject(new Error('NotAllowedError')));
      const release = keepAwake();
      setVisibility('hidden');
      setVisibility('visible');
      await flush();
      release();
      await flush();
      expect(request).toHaveBeenCalledTimes(2);
      expect(unhandled).not.toHaveBeenCalled();
    } finally {
      process.off('unhandledRejection', unhandled);
    }
  });

  it("doesn't throw when the request throws synchronously", () => {
    request.mockImplementation(() => {
      throw new Error('boom');
    });
    expect(() => keepAwake()()).not.toThrow();
  });
});
