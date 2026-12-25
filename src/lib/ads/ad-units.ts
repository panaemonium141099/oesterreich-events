/**
 * Anzeigenblöcke und Positivliste der Seiten: die EINE Stelle, an der steht,
 * wo auf dieser Website Google-Werbung laufen darf (Architektur: docs/ADS.md).
 *
 * Zwei Stufen, beide müssen zustimmen:
 *   1. `released` hier im Code (versioniert, ändert sich nur per Deploy).
 *   2. Der Laufzeit-Schalter in der Tabelle `ad_config_versions`, den der
 *      Server je Anfrage prüft (/admin/werbung, wirkt binnen einer Minute).
 *
 * Eine Seite, die hier nicht vorkommt, ist werbefrei. Neue Seitentypen
 * bekommen Werbung also nie von selbst.
 *
 * Pur, von Server und Browser benutzt.
 */

export type AdUnitKey = 'blog' | 'aktivitaet' | 'event';

export interface AdSize {
  width: number;
  height: number;
}

export interface AdUnit {
  key: AdUnitKey;
  /** Name im AdSense-Konto, nur zur Orientierung. */
  label: string;
  /** Freigabe im Code. `false`: kein Container, kein Skript, keine Anfrage. */
  released: boolean;
  /** Seitentyp als Muster auf den Pfad ohne Sprachpräfix. */
  path: RegExp;
  /**
   * Feste Größen, bevorzugte zuerst. Es gilt die erste, die in die Spalte
   * passt; danach ändert sich die Fläche nicht mehr.
   */
  sizes: readonly AdSize[];
}

/** 336x280 und 300x250 sind Googles meistgebuchte Rechteck-Formate. */
const RECTANGLES: readonly AdSize[] = [
  { width: 336, height: 280 },
  { width: 300, height: 250 },
];

export const AD_UNITS: Record<AdUnitKey, AdUnit> = {
  blog: {
    key: 'blog',
    label: 'Blog Fließtext',
    released: true,
    path: /^\/blog\/[^/]+$/,
    sizes: RECTANGLES,
  },
  aktivitaet: {
    key: 'aktivitaet',
    label: 'Aktivität unten',
    released: true,
    path: /^\/aktivitaet\/[^/]+$/,
    sizes: RECTANGLES,
  },
  // Seit 2026-12-25 aus. Wieder einschalten nur nach ausdrücklicher Freigabe
  // des Betreibers (Phase 2 in docs/ADS.md), als einzige Änderung.
  event: {
    key: 'event',
    label: 'Event unten',
    released: false,
    path: /^\/events\/.+$/,
    sizes: RECTANGLES,
  },
};

export const AD_UNIT_KEYS = Object.keys(AD_UNITS) as AdUnitKey[];

export function isAdUnitKey(value: unknown): value is AdUnitKey {
  return typeof value === 'string' && Object.prototype.hasOwnProperty.call(AD_UNITS, value);
}

/** Pfad ohne Sprachpräfix, Query, Anker und Schrägstrich am Ende. */
export function adPath(pathname: string): string {
  const clean = pathname.split(/[?#]/, 1)[0].replace(/^\/(?:en|de)(?=\/|$)/, '');
  const trimmed = clean.length > 1 ? clean.replace(/\/+$/, '') : clean;
  return trimmed || '/';
}

/** Der freigegebene Block dieser Seite, sonst null: die Seite ist werbefrei. */
export function adUnitForPath(pathname: string): AdUnitKey | null {
  const path = adPath(pathname);
  for (const key of AD_UNIT_KEYS) {
    if (AD_UNITS[key].released && AD_UNITS[key].path.test(path)) return key;
  }
  return null;
}

/**
 * Größte passende Fläche. `shortestScreenSide` ist die kürzere Bildschirmseite:
 * so passt die im Querformat gewählte Fläche auch nach dem Drehen.
 */
export function pickAdSize(unit: AdUnitKey, columnWidth: number, shortestScreenSide: number): AdSize | null {
  const available = Math.min(columnWidth, shortestScreenSide - 24);
  return AD_UNITS[unit].sizes.find((s) => s.width <= available) ?? null;
}

/**
 * Slot-IDs aus dem Konto. Ausgeschrieben, weil Next.js NEXT_PUBLIC_* nur bei
 * wörtlichem Zugriff ins Browser-Bundle einsetzt.
 */
export function adSlotId(unit: AdUnitKey): string {
  switch (unit) {
    case 'blog': return process.env.NEXT_PUBLIC_ADSENSE_SLOT_BLOG ?? '';
    case 'aktivitaet': return process.env.NEXT_PUBLIC_ADSENSE_SLOT_ACTIVITY ?? '';
    case 'event': return process.env.NEXT_PUBLIC_ADSENSE_SLOT_EVENT ?? '';
  }
}

export function adClientId(): string {
  return process.env.NEXT_PUBLIC_ADSENSE_CLIENT_ID ?? '';
}

/** Hauptschalter des Builds (auf lasstreffen.de und in der Entwicklung leer). */
export function adsBuiltIn(): boolean {
  return process.env.NEXT_PUBLIC_ADS_ENABLED === 'true' && adClientId() !== '';
}

/** Softwarestand für Telemetrie und Tagessummen (scripts/deploy/build-image.sh). */
export function adRelease(): string {
  return process.env.NEXT_PUBLIC_RELEASE || 'unbekannt';
}
