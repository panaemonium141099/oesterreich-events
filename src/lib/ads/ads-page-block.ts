'use client';

/**
 * Anzeigenfreie Seiten (2026-12-20).
 *
 * Eine Seite, die keine Anzeigen tragen soll, rendert <NoAdsOnPage />. Solange
 * die Marke steht, laedt AdSenseScript adsbygoogle.js nicht: ohne Skript gibt
 * es weder die eigenen Flaechen noch Googles automatische Anzeigen.
 *
 * Anlass: Vom 10. bis 15.12.2026 lagen 1.285 von 2.870 Anzeigen-Abrufen der
 * Eventseiten (45 %) auf Events, deren Termin vorbei war. Wer dort landet,
 * findet nichts mehr zu tun, und die Anzeige war der naechste Klick
 * (MASTERPLAN §3.14, Nachtrag 2026-12-20).
 *
 * Ein Zaehler statt eines Schalters: zwei Marken auf einer Seite heben sich
 * beim Abbau nicht gegenseitig auf. useSyncExternalStore, weil AdSenseScript
 * im Layout sitzt und die Marke aus der Seite kommt: beim Seitenwechsel ohne
 * Neuladen muss das Layout den Wechsel mitbekommen.
 *
 * Dazu die Marke im HTML (`data-lt-no-ads`, vom Server gerendert): das Layout
 * kann vor dem Seiteninhalt hydrieren, eine Geste in diesem Moment faende den
 * Zaehler noch auf null.
 *
 * Grenze: Hat eine fruehere Seite derselben Sitzung das Skript schon geladen,
 * bleibt es im Dokument. Die eigene Flaeche fehlt auf der anzeigenfreien Seite
 * trotzdem, automatische Anzeigen kann Google dort dann noch setzen.
 */

import { useSyncExternalStore } from 'react';

let blocks = 0;
const listeners = new Set<() => void>();

function emit() {
  for (const l of listeners) l();
}

/** Marke setzen; die Rueckgabe nimmt genau diese Marke wieder weg. */
export function blockAdsOnPage(): () => void {
  blocks += 1;
  emit();
  let released = false;
  return () => {
    if (released) return;
    released = true;
    blocks -= 1;
    emit();
  };
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** Attribut der Marke im HTML, s. NoAdsOnPage. */
export const NO_ADS_ATTR = 'data-lt-no-ads';

function markerInDom(): boolean {
  return typeof document !== 'undefined' && document.querySelector(`[${NO_ADS_ATTR}]`) !== null;
}

/** true, solange die aktuelle Seite keine Anzeigen tragen soll. */
export function useAdsBlockedOnPage(): boolean {
  const counted = useSyncExternalStore(
    subscribe,
    () => blocks > 0,
    () => false,
  );
  return counted || markerInDom();
}

/** Nur fuer Tests: Zustand zuruecksetzen. */
export function resetAdsPageBlock(): void {
  blocks = 0;
  emit();
}
