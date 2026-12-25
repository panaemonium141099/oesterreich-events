'use client';

/**
 * waitForHumanUse: wartet, bis auf dieser Seite ein Mensch zu handeln scheint.
 *
 * Eine Hürde von mehreren, kein Beweis. Eine einzelne Geste kann ein Skript
 * nachstellen (Wellen 10/2026 und 12/2026), deshalb gehören dazu:
 *   - keine gemeldete Fernsteuerung (navigator.webdriver),
 *   - eine vom Browser erzeugte Eingabe (isTrusted): Rad, Touch, Zeigerdruck,
 *     Taste, oder eine Zeigerbewegung über Zeit,
 *   - die Seite war eine Mindestzeit wirklich sichtbar.
 * Danach muss der Besucher noch bis kurz vor die Fläche gelangen
 * (AdSlot), und der Server prüft Kennung, Gerät und Konto.
 *
 * Löst nie auf, wenn die Bedingungen ausbleiben. `signal` räumt auf.
 */

const IMMEDIATE_GESTURES = ['wheel', 'touchstart', 'pointerdown', 'keydown'] as const;
const MOVE_MIN_COUNT = 3;
const MOVE_MIN_SPAN_MS = 300;
/** So lange muss die Seite sichtbar gewesen sein, bevor etwas geschieht. */
export const MIN_VISIBLE_MS = 2_000;

function trustedGesture(signal: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    let moves = 0;
    let firstMoveAt = 0;
    const opts = { passive: true, signal } as const;
    const onImmediate = (ev: Event) => {
      if (ev.isTrusted) resolve();
    };
    const onMove = (ev: Event) => {
      if (!ev.isTrusted) return;
      const now = Date.now();
      if (moves === 0) firstMoveAt = now;
      moves += 1;
      if (moves >= MOVE_MIN_COUNT && now - firstMoveAt >= MOVE_MIN_SPAN_MS) resolve();
    };
    for (const type of IMMEDIATE_GESTURES) window.addEventListener(type, onImmediate, opts);
    window.addEventListener('pointermove', onMove, opts);
  });
}

function visibleFor(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const check = () => {
      clearTimeout(timer);
      // Verborgen beginnt die Zeit von vorn: ein Hintergrund-Tab zählt nicht.
      if (document.visibilityState === 'visible') timer = setTimeout(resolve, ms);
    };
    document.addEventListener('visibilitychange', check, { signal });
    signal.addEventListener('abort', () => clearTimeout(timer), { once: true });
    check();
  });
}

export async function waitForHumanUse(signal: AbortSignal): Promise<void> {
  if (navigator.webdriver === true) return new Promise<void>(() => {});
  const inner = new AbortController();
  signal.addEventListener('abort', () => inner.abort(), { once: true });
  await Promise.all([trustedGesture(inner.signal), visibleFor(MIN_VISIBLE_MS, inner.signal)]);
  inner.abort();
}
