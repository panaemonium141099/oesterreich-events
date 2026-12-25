'use client';

/**
 * Eigene Messung je Seitenaufruf mit Anzeigenblock (Event `ad_view`).
 *
 * Eine Zeile je Aufruf mit dem weitesten erreichten Zustand statt vieler
 * Einzelereignisse. Ändert sich der Zustand nach dem Senden, folgt eine
 * weitere Zeile mit derselben Zufalls-ID `v` und höherer `n`; die Tagessumme
 * zählt nur die letzte.
 *
 * Gemessen wird ausschließlich, was im eigenen Code geschieht, plus das
 * dokumentierte Attribut data-ad-status am eigenen <ins>. Nicht erfasst:
 * Klicks auf Anzeigen, Mauswege, Inhalte in Googles Rahmen. `v` lebt nur in
 * diesem Seitenaufruf und erkennt niemanden wieder.
 */

import { trackEvent } from '@/lib/analytics';
import { adRelease, type AdUnitKey } from './ad-units';
import { readConsentState } from './consent-state';
import type { AdBlockReason, AdState } from './reasons';

const FINAL: ReadonlySet<AdState> = new Set<AdState>([
  'nicht_faehig', 'skript_fehler', 'init_fehler', 'doppelt', 'gefuellt', 'leer',
]);

export interface AdView {
  set(state: AdState, extra?: { reason?: AdBlockReason; size?: string }): void;
  config(id: number | null): void;
  /** Sendet den Stand, falls er noch nicht gemeldet ist (Seite wird verlassen). */
  flush(): void;
}

function randomId(): string {
  try {
    return crypto.randomUUID().slice(0, 13);
  } catch {
    return Math.random().toString(36).slice(2, 15);
  }
}

export function startAdView(unit: AdUnitKey): AdView {
  const data: Record<string, unknown> = { v: randomId(), unit, rel: adRelease() };
  // Beim Verlassen steht im Browser schon die neue Adresse.
  const page = window.location.pathname;
  let state: AdState | null = null;
  let n = 0;
  let sent = true;

  const send = () => {
    if (sent || !state) return;
    sent = true;
    n += 1;
    try {
      trackEvent('ad_view', { ...data, n, state, consent: readConsentState() }, page);
    } catch {
      /* Messung darf die Seite nie stören */
    }
  };

  return {
    set(next, extra) {
      if (next === state) return;
      state = next;
      sent = false;
      if (extra?.reason) data.reason = extra.reason;
      if (extra?.size) data.size = extra.size;
      if (FINAL.has(next)) send();
    },
    config(id) {
      if (id !== null) data.cfg = id;
    },
    flush: send,
  };
}
