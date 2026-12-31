'use client';

/**
 * Lädt adsbygoogle.js, höchstens einmal je Dokument, und merkt sich die Seite,
 * für die es geladen wurde.
 *
 * Ein geladenes Skript bleibt bei Client-Navigation im Browser. Deshalb gilt:
 * ein Dokument mit Google-Skript gehört zu genau einer Seite. Jeder Wechsel
 * auf einen anderen Pfad ist danach eine volle Seitenladung
 * (AdsDocumentGuard): bei Links vor dem Wechsel, bei Zurück und router.push
 * unmittelbar danach.
 *
 * Nichts hier fasst Inhalte in Googles Rahmen an.
 */

import { adClientId } from './ad-units';

let loadedForPath: string | null = null;
let pending: Promise<boolean> | null = null;
const claimed = new Set<string>();

/** Pfad, für den dieses Dokument das Google-Skript angefordert hat. */
export function googleScriptPath(): string | null {
  return loadedForPath;
}

/** true: geladen. false: blockiert oder nicht erreichbar. */
export function loadGoogleScript(): Promise<boolean> {
  if (pending) return pending;
  loadedForPath = window.location.pathname;
  pending = new Promise((resolve) => {
    const script = document.createElement('script');
    script.async = true;
    script.crossOrigin = 'anonymous';
    script.src = `https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=${encodeURIComponent(adClientId())}`;
    script.addEventListener('load', () => resolve(true), { once: true });
    script.addEventListener('error', () => {
      loadedForPath = null; // blockiert: nichts da, was auf dieser Seite bleiben müsste
      resolve(false);
    }, { once: true });
    document.head.appendChild(script);
  });
  return pending;
}

/** Wurde dieser Block in diesem Dokument schon initialisiert? */
export function initialisationUsed(unit: string): boolean {
  return claimed.has(unit);
}

/**
 * Genau eine Initialisierung je Block und Dokument. false: gab es schon.
 * Kein automatisches Neuladen von Anzeigen, unter keinen Umständen.
 */
export function claimInitialisation(unit: string): boolean {
  if (claimed.has(unit)) return false;
  claimed.add(unit);
  return true;
}
