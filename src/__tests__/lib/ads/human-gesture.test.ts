import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MIN_VISIBLE_MS, waitForHumanUse } from '@/lib/ads/human-gesture';

/** isTrusted wie vom Browser; dispatchEvent aus einem Skript liefert false. */
function fire(type: string, trusted = true) {
  const ev = new Event(type, { bubbles: true });
  if (trusted) Object.defineProperty(ev, 'isTrusted', { value: true });
  window.dispatchEvent(ev);
}
let visibility: DocumentVisibilityState = 'visible';
let controller: AbortController;
let done: boolean;

function start() {
  void waitForHumanUse(controller.signal).then(() => { done = true; });
}

beforeEach(() => {
  vi.useFakeTimers();
  controller = new AbortController();
  done = false;
  visibility = 'visible';
  Object.defineProperty(document, 'visibilityState', { get: () => visibility, configurable: true });
  Object.defineProperty(navigator, 'webdriver', { value: false, configurable: true });
});
afterEach(() => {
  controller.abort();
  vi.useRealTimers();
});

describe('waitForHumanUse', () => {
  it('braucht Geste und Verweildauer, in beliebiger Reihenfolge', async () => {
    start();
    fire('wheel');
    await vi.advanceTimersByTimeAsync(MIN_VISIBLE_MS - 100);
    expect(done).toBe(false);
    await vi.advanceTimersByTimeAsync(200);
    expect(done).toBe(true);
  });

  it('Wartezeit allein reicht nie', async () => {
    start();
    await vi.advanceTimersByTimeAsync(600_000);
    expect(done).toBe(false);
  });

  it('Ereignisse aus Skripten zählen nicht', async () => {
    start();
    for (const t of ['wheel', 'touchstart', 'pointerdown', 'keydown', 'pointermove', 'scroll']) fire(t, false);
    fire('scroll');
    await vi.advanceTimersByTimeAsync(60_000);
    expect(done).toBe(false);
  });

  it('Zeigerbewegung nur über Zeit', async () => {
    start();
    for (let i = 0; i < 5; i += 1) fire('pointermove');
    await vi.advanceTimersByTimeAsync(5_000);
    expect(done).toBe(false);
    fire('pointermove');
    await vi.advanceTimersByTimeAsync(0);
    expect(done).toBe(true);
  });

  it('Hintergrund-Tab: die Zeit beginnt erst mit der Sichtbarkeit', async () => {
    visibility = 'hidden';
    start();
    fire('keydown');
    await vi.advanceTimersByTimeAsync(60_000);
    expect(done).toBe(false);
    visibility = 'visible';
    document.dispatchEvent(new Event('visibilitychange'));
    await vi.advanceTimersByTimeAsync(MIN_VISIBLE_MS + 10);
    expect(done).toBe(true);
  });

  it('gemeldete Fernsteuerung und Abbruch lösen nie auf', async () => {
    Object.defineProperty(navigator, 'webdriver', { value: true, configurable: true });
    start();
    fire('wheel');
    await vi.advanceTimersByTimeAsync(60_000);
    expect(done).toBe(false);
  });
});
