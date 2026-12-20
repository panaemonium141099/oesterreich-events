'use client';

/**
 * Klicks in Anzeigen messen (2026-12-20).
 *
 * AdSense zeigt Klicks nur als Tagessumme je Format, Block und Land, nie je
 * Seite oder Sitzung. Vom 10. bis 15.12.2026 zaehlte AdSense 74 Klicks bei
 * 5.751 Impressionen, auf den Eventseiten 48 Klicks in den Block „Event
 * unten“ gegen 15 Klicks auf den Ticket-Knopf. Ob ein Klick gewollt war, auf
 * welcher Seite er fiel und wie kurz nach dem Erscheinen der Anzeige, liess
 * sich aus keiner Quelle lesen. Seither schreibt jeder Klick in einen
 * Anzeigenrahmen ein Analytics-Event `ad_click`.
 *
 * Erkennung ohne Eingriff in die Anzeige: Ein Klick in einen fremden Rahmen
 * nimmt dem Fenster den Fokus (`blur`), und `document.activeElement` ist dann
 * dieser Rahmen. Auf dem Handy oeffnet die Anzeige im selben Tab, dort kommt
 * statt `blur` oft nur `pagehide`. Gezaehlt wird je Anzeige einmal.
 *
 * Das ist eine Messung, kein Gegenstueck zu AdSense: ein Tastatur-Fokus im
 * Rahmen zaehlt mit, ein von Google verworfener Klick auch.
 */

import { trackEvent } from '@/lib/analytics';

/** Daten des Events `ad_click` (pur, getestet). */
export function adClickData(
  frame: Element | null,
  startedAt: number,
  now: number,
  viewportHeight: number,
): Record<string, unknown> | null {
  if (!frame || frame.tagName !== 'IFRAME') return null;
  const ins = frame.closest('ins.adsbygoogle');
  if (!ins) return null;
  const slot = ins.getAttribute('data-ad-slot');
  const auto = ins.closest('.google-auto-placed') !== null || !slot;
  return {
    slot: slot || 'auto',
    placement: auto ? 'auto' : 'manual',
    // Zeit seit dem Laden von adsbygoogle.js, also seit der ersten Geste.
    ms_since_ads: Math.max(0, Math.round(now - startedAt)),
    // Lage der Anzeige im Fenster beim Klick.
    ad_top: Math.round(ins.getBoundingClientRect().top),
    viewport_h: viewportHeight,
  };
}

/** Haengt die Messung ein; die Rueckgabe nimmt sie wieder weg. */
export function installAdClickTracker(): () => void {
  const startedAt = performance.now();
  const seen = new WeakSet<Element>();

  const check = () => {
    const frame = document.activeElement;
    const data = adClickData(frame, startedAt, performance.now(), window.innerHeight);
    if (!data || !frame) return;
    const ins = frame.closest('ins.adsbygoogle');
    if (!ins || seen.has(ins)) return;
    seen.add(ins);
    trackEvent('ad_click', data);
  };
  // Beim blur steht der neue Fokus in manchen Browsern erst einen Tick spaeter.
  const onBlur = () => {
    setTimeout(check, 0);
  };

  window.addEventListener('blur', onBlur);
  window.addEventListener('pagehide', check);
  return () => {
    window.removeEventListener('blur', onBlur);
    window.removeEventListener('pagehide', check);
  };
}
