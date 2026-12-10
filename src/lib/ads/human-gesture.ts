'use client';

/**
 * useHumanGesture — true ab der ersten echten Nutzergeste auf der Seite.
 *
 * Eine Stelle fuer die Frage „sitzt hier ein Mensch?“. AdSlot fordert damit
 * Anzeigen an, AdSenseScript laedt damit ueberhaupt erst adsbygoogle.js
 * (2026-12-10). Regeln, jede aus einer gemessenen Bot-Welle:
 *
 *   - Nie unter Automation (navigator.webdriver): Headless-Farm 09/2026.
 *   - Nur vom Browser erzeugte Ereignisse (isTrusted): Skripte koennen nur
 *     isTrusted=false erzeugen. Ein programmatisches scrollTo zaehlt nicht.
 *   - Rad, Touch, Zeiger-Druck und Taste gelten sofort; eine Zeigerbewegung
 *     erst ab drei Bewegungen ueber mindestens 300 ms, weil Automation den
 *     Zeiger in einem Sprung setzt (Chromium 151 ueber Residential-Proxys,
 *     10/2026).
 */

import { useEffect, useState } from 'react';

/** Eingaben, die sofort als Geste gelten — wenn der Browser sie erzeugt hat. */
const IMMEDIATE_GESTURES = ['wheel', 'touchstart', 'pointerdown', 'keydown'] as const;
/** Zeigerbewegung gilt erst, wenn sie sich ueber Zeit erstreckt. */
const MOVE_MIN_COUNT = 3;
const MOVE_MIN_SPAN_MS = 300;

/** `enabled = false` haengt keine Listener an und bleibt false. */
export function useHumanGesture(enabled: boolean): boolean {
  const [interacted, setInteracted] = useState(false);

  useEffect(() => {
    if (!enabled) return;
    if (typeof navigator !== 'undefined' && navigator.webdriver) return;
    let moves = 0;
    let firstMoveAt = 0;
    const accept = () => {
      setInteracted(true);
      remove();
    };
    const onImmediate = (ev: Event) => {
      if (ev.isTrusted) accept();
    };
    const onMove = (ev: Event) => {
      if (!ev.isTrusted) return;
      const now = Date.now();
      if (moves === 0) firstMoveAt = now;
      moves += 1;
      if (moves >= MOVE_MIN_COUNT && now - firstMoveAt >= MOVE_MIN_SPAN_MS) accept();
    };
    const remove = () => {
      for (const ev of IMMEDIATE_GESTURES) window.removeEventListener(ev, onImmediate);
      window.removeEventListener('pointermove', onMove);
    };
    for (const ev of IMMEDIATE_GESTURES) window.addEventListener(ev, onImmediate, { passive: true });
    window.addEventListener('pointermove', onMove, { passive: true });
    return remove;
  }, [enabled]);

  return interacted;
}
