/**
 * Verhaltenssignale der App (`POST /api/app/v1/signals`, stapelweise).
 *
 * Die App sammelt Ereignisse und schickt sie gebündelt; der Server legt sie
 * in `analytics_events` ab (eine Zeile je Ereignis, Impressionen einer
 * Liste in einer Zeile). Angemeldet ordnet das Zugangstoken sie dem Nutzer
 * zu, sonst die gleichbleibende Gerätekennung (`deviceId`).
 *
 * Ereignisse:
 *   event_impression  { eventIds: [...], section }   Events waren sichtbar
 *   event_open        { eventId, section }            Detail geöffnet, mit Herkunft
 *   event_dwell       { eventId, seconds }            Verweildauer auf dem Detail
 *   event_hide        { eventId, section }            „Weniger davon"
 *
 * Der regelbasierte Feed nutzt davon heute nur `event_hide` (als Feedback
 * „less", sofort wirksam); Impressionen, Öffnungen und Verweildauer werden
 * für ein späteres lernendes Modell gesammelt.
 *
 * Gespeichert wird nur mit Zustimmung zum Tracking (Entscheidung des
 * Betreibers 30.11.2026): die App fragt beim ersten Start und schickt
 * `consent: true` mit; ein im Konto gespeichertes Nein gilt immer.
 * „Weniger davon" ist eine bewusste Aktion und wirkt auch ohne Zustimmung.
 *
 * Pur: nur Prüfen und Umformen.
 */

export const SIGNAL_TYPES = ['event_impression', 'event_open', 'event_dwell', 'event_hide'] as const;
export type SignalType = (typeof SIGNAL_TYPES)[number];

export const MAX_SIGNALS_PER_BATCH = 100;
export const MAX_IMPRESSION_IDS = 100;
/** Längere Verweildauer zählt als diese (App im Hintergrund vergessen). */
export const MAX_DWELL_SECONDS = 3600;

const EVENT_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DEVICE_ID = /^[A-Za-z0-9_-]{8,64}$/;
const SECTION = /^[a-z0-9][a-z0-9:_-]{0,47}$/i;

export interface SignalRow {
  event_type: SignalType;
  event_data: Record<string, unknown>;
}

export interface ParsedSignals {
  /** Die App meldet die Zustimmung zum Tracking (Antwort beim ersten Start). */
  consent: boolean;
  deviceId: string | null;
  rows: SignalRow[];
  /** Events mit „Weniger davon" (für das Feedback angemeldeter Nutzer). */
  hiddenEventIds: string[];
  /** Ereignisse, die nicht passten (zählen, aber nicht abweisen). */
  skipped: number;
}

export function isEventId(v: unknown): v is string {
  return typeof v === 'string' && EVENT_ID.test(v);
}

/**
 * Prüft einen Stapel. Ein kaputtes Ereignis kostet nur sich selbst, nicht
 * den Stapel; ein kaputter Stapel (keine Liste, zu groß, falsche
 * Gerätekennung) ist ein Fehler.
 */
export function parseSignals(body: unknown): ParsedSignals | { error: string } {
  if (!body || typeof body !== 'object' || Array.isArray(body)) return { error: 'JSON-Objekt erwartet' };
  const b = body as Record<string, unknown>;
  const deviceId = b.deviceId == null ? null : String(b.deviceId);
  if (deviceId != null && !DEVICE_ID.test(deviceId)) return { error: 'deviceId: 8 bis 64 Zeichen aus A-Z, a-z, 0-9, _ und -' };
  if (!Array.isArray(b.events)) return { error: 'events: Liste erwartet' };
  if (b.events.length > MAX_SIGNALS_PER_BATCH) return { error: `events: höchstens ${MAX_SIGNALS_PER_BATCH} je Stapel` };

  const rows: SignalRow[] = [];
  const hidden: string[] = [];
  let skipped = 0;
  for (const raw of b.events) {
    const row = parseOne(raw);
    if (!row) {
      skipped++;
      continue;
    }
    rows.push(row);
    if (row.event_type === 'event_hide') hidden.push(row.event_data.eventId as string);
  }
  return { consent: b.consent === true, deviceId, rows, hiddenEventIds: [...new Set(hidden)], skipped };
}

function parseOne(raw: unknown): SignalRow | null {
  if (!raw || typeof raw !== 'object') return null;
  const e = raw as Record<string, unknown>;
  const type = e.type;
  if (typeof type !== 'string' || !(SIGNAL_TYPES as readonly string[]).includes(type)) return null;
  const section = typeof e.section === 'string' && SECTION.test(e.section) ? e.section : null;
  const at = typeof e.at === 'string' && !Number.isNaN(Date.parse(e.at)) ? new Date(e.at).toISOString() : null;
  const extra = { ...(section ? { section } : {}), ...(at ? { at } : {}), source: 'app' };

  switch (type as SignalType) {
    case 'event_impression': {
      const ids = Array.isArray(e.eventIds) ? [...new Set(e.eventIds.filter(isEventId))] : [];
      if (ids.length === 0) return null;
      return { event_type: 'event_impression', event_data: { eventIds: ids.slice(0, MAX_IMPRESSION_IDS), ...extra } };
    }
    case 'event_dwell': {
      const seconds = typeof e.seconds === 'number' && Number.isFinite(e.seconds) ? e.seconds : null;
      if (!isEventId(e.eventId) || seconds == null || seconds < 0) return null;
      return {
        event_type: 'event_dwell',
        event_data: { eventId: e.eventId, seconds: Math.min(Math.round(seconds), MAX_DWELL_SECONDS), ...extra },
      };
    }
    case 'event_open':
    case 'event_hide':
      if (!isEventId(e.eventId)) return null;
      return { event_type: type as SignalType, event_data: { eventId: e.eventId, ...extra } };
  }
}
