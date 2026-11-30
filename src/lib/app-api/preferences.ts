/**
 * Einstellungen der App im Konto (`GET/PATCH /api/app/v1/me/preferences`,
 * Tabelle `user_preferences`).
 *
 * Der Heimatort ist immer ein Ort der Stammdatei: Gemeinde- oder
 * Bezirks-Mittelpunkt. Schickt die App eine Position statt einer Orts-ID,
 * wird daraus die nächste Gemeinde; der genaue Standort wird nie gespeichert.
 * Interessen sind Kategorien der Taxonomie (unbekannte Werte: Fehler).
 *
 * Pur bis auf die Ortsdaten (Stammdatei).
 */
import { CATEGORIES, resolveCategoryParam } from '@/lib/category-classifier/taxonomy';
import type { NearConfig } from './near';
import { MIN_RADIUS_KM, isPlausibleAtPosition } from './near';
import { placeById, reversePlace } from './places';

export const MAX_INTERESTS = 20;

export interface AppHome {
  placeId: string;
  name: string;
  lat: number;
  lng: number;
}

export interface AppPreferences {
  home: AppHome | null;
  radiusKm: number;
  /** Kategorien der Taxonomie („Musik", „Märkte & Feste"). */
  interests: string[];
  /** false: der Feed nutzt nur Ort und Beliebtheit, keine Signale. */
  personalized: boolean;
  /**
   * Zustimmung zum Verhaltens-Tracking (gesehene Events, Verweildauer,
   * Gerätekennung): null = noch nicht gefragt. Ohne true speichert
   * /signals nichts (Entscheidung des Betreibers 30.11.2026).
   */
  trackingConsent: boolean | null;
  trackingConsentAt: string | null;
  /** null, solange nichts gespeichert ist. */
  updatedAt: string | null;
}

export interface PreferencesRow {
  user_id: string;
  home_place_id: string | null;
  home_name: string | null;
  home_lat: number | null;
  home_lng: number | null;
  radius_km: number;
  interests: string[];
  personalized: boolean;
  tracking_consent: boolean | null;
  tracking_consent_at: string | null;
  updated_at: string;
}

export const PREFERENCES_COLUMNS =
  'user_id, home_place_id, home_name, home_lat, home_lng, radius_km, interests, personalized, tracking_consent, tracking_consent_at, updated_at';

export function preferencesFromRow(row: PreferencesRow | null, config: NearConfig): AppPreferences {
  if (!row) {
    return {
      home: null,
      radiusKm: config.stepsKm[0],
      interests: [],
      personalized: true,
      trackingConsent: null,
      trackingConsentAt: null,
      updatedAt: null,
    };
  }
  const home =
    row.home_place_id && row.home_name && row.home_lat != null && row.home_lng != null
      ? { placeId: row.home_place_id, name: row.home_name, lat: row.home_lat, lng: row.home_lng }
      : null;
  return {
    home,
    radiusKm: Number(row.radius_km),
    interests: row.interests ?? [],
    personalized: row.personalized,
    trackingConsent: row.tracking_consent ?? null,
    trackingConsentAt: row.tracking_consent_at ?? null,
    updatedAt: row.updated_at,
  };
}

export type PreferencesPatch = Partial<Omit<PreferencesRow, 'user_id' | 'updated_at'>>;

/**
 * Änderung aus dem Body von PATCH. Nur genannte Felder ändern sich.
 * `home: null` löscht den Heimatort; `home: { placeId }` oder
 * `home: { lat, lng }` setzt ihn (Name und Mittelpunkt kommen vom Server).
 */
export function parsePreferencesPatch(body: unknown, config: NearConfig): { patch: PreferencesPatch } | { error: string } {
  if (!body || typeof body !== 'object' || Array.isArray(body)) return { error: 'JSON-Objekt erwartet' };
  const b = body as Record<string, unknown>;
  const patch: PreferencesPatch = {};

  if ('home' in b) {
    if (b.home === null) {
      Object.assign(patch, { home_place_id: null, home_name: null, home_lat: null, home_lng: null });
    } else if (b.home && typeof b.home === 'object') {
      const h = b.home as Record<string, unknown>;
      let place = null;
      if (typeof h.placeId === 'string' && h.placeId) {
        place = placeById(h.placeId);
        if (!place) return { error: 'home.placeId: unbekannter Ort' };
      } else if (typeof h.lat === 'number' && typeof h.lng === 'number') {
        place = isPlausibleAtPosition(h.lat, h.lng) ? reversePlace(h.lat, h.lng) : null;
        if (!place) return { error: 'home: keine Gemeinde in Österreich an dieser Position' };
      } else {
        return { error: 'home: placeId oder lat/lng angeben' };
      }
      Object.assign(patch, { home_place_id: place.id, home_name: place.name, home_lat: place.lat, home_lng: place.lng });
    } else {
      return { error: 'home: Objekt oder null' };
    }
  }

  if ('radiusKm' in b) {
    const r = b.radiusKm;
    if (typeof r !== 'number' || !Number.isFinite(r) || r < MIN_RADIUS_KM || r > config.maxRadiusKm) {
      return { error: `radiusKm: Zahl von ${MIN_RADIUS_KM} bis ${config.maxRadiusKm}` };
    }
    patch.radius_km = Math.round(r * 10) / 10;
  }

  if ('interests' in b) {
    if (!Array.isArray(b.interests)) return { error: 'interests: Liste von Kategorien' };
    const out: string[] = [];
    for (const raw of b.interests) {
      const c = typeof raw === 'string' ? resolveCategoryParam(raw) : null;
      if (!c || c === 'Sonstiges') {
        return { error: `interests: unbekannte Kategorie ${JSON.stringify(raw)} (erlaubt: ${CATEGORIES.filter(x => x !== 'Sonstiges').join(', ')})` };
      }
      if (!out.includes(c)) out.push(c);
    }
    if (out.length > MAX_INTERESTS) return { error: `interests: höchstens ${MAX_INTERESTS}` };
    patch.interests = out;
  }

  if ('personalized' in b) {
    if (typeof b.personalized !== 'boolean') return { error: 'personalized: true oder false' };
    patch.personalized = b.personalized;
  }

  if ('trackingConsent' in b) {
    if (typeof b.trackingConsent !== 'boolean') return { error: 'trackingConsent: true oder false' };
    patch.tracking_consent = b.trackingConsent;
    patch.tracking_consent_at = new Date().toISOString();
  }

  if (Object.keys(patch).length === 0) {
    return { error: 'nichts zu ändern (home, radiusKm, interests, personalized, trackingConsent)' };
  }
  return { patch };
}
