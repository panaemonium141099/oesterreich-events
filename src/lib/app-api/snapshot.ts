/**
 * Karten-Snapshot für die Umkreis-Routen der App (Events in der Nähe, Feed).
 *
 * Der Snapshot (`get_event_map_points`, rund 5 MB JSON) ändert sich nur mit
 * dem stündlichen MV-Refresh. Der Serverprozess hält ihn zehn Minuten im
 * Speicher (spaltenweise, so wie er kommt) und rechnet jede Umkreis-Anfrage
 * darüber; die Datenbank sieht pro zehn Minuten eine Abfrage, egal wie viele
 * Apps fragen. Scheitert das Neuladen, gilt der letzte Stand weiter
 * (`resilient`). Details (Titel, Bild, Ort) kommen je angezeigter Seite
 * über `get_event_details_by_short_ids` (höchstens 48 Kurz-IDs je Aufruf).
 */
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { resilient } from '@/lib/app-api/resilient';
import { SITE_COUNTRY } from '@/lib/site-country';
import { decodeMapPoint, type MapPointsPayload } from '@/lib/v4/map-points';
import type { Event } from '@/types/events';

const TTL_MS = 10 * 60 * 1000;
/** Obergrenze der Details-RPC je Aufruf. */
export const DETAILS_CHUNK = 48;

function anonClient(): SupabaseClient {
  return createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, {
    auth: { persistSession: false },
  });
}

async function fetchSnapshot(): Promise<MapPointsPayload> {
  const { data, error } = await anonClient().rpc('get_event_map_points', { p_country: SITE_COUNTRY });
  if (error) throw new Error(`get_event_map_points: ${error.message}`);
  const payload = data as MapPointsPayload | null;
  if (!payload || payload.v !== 2 || !payload.n || !Array.isArray(payload.ids)) {
    throw new Error('Karten-Snapshot ist leer oder hat ein unbekanntes Format');
  }
  return payload;
}

let cached: { at: number; payload: MapPointsPayload } | null = null;
const load = resilient(fetchSnapshot);

/** Aktueller Snapshot; wirft nur, wenn es nie einen gab. */
export async function loadSnapshot(): Promise<{ payload: MapPointsPayload; stale: boolean }> {
  if (cached && Date.now() - cached.at < TTL_MS) return { payload: cached.payload, stale: false };
  const { value, stale } = await load();
  if (!stale) cached = { at: Date.now(), payload: value };
  return { payload: value, stale };
}

/** Kurz-ID einer UUID (die ersten 12 Hex-Zeichen). */
export const shortIdOf = (id: string) => id.replace(/-/g, '').slice(0, 12).toLowerCase();

/**
 * Punkte mit Details füllen, Reihenfolge bleibt. Punkte ohne Details (in
 * der Zwischenzeit zurückgezogen) fallen weg.
 */
export async function hydratePoints(payload: MapPointsPayload, indices: number[]): Promise<Array<{ index: number; event: Event }>> {
  const ids = indices.map(i => payload.ids[i]);
  const details = new Map<string, Partial<Event>>();
  const supabase = anonClient();
  for (let i = 0; i < ids.length; i += DETAILS_CHUNK) {
    const { data, error } = await supabase.rpc('get_event_details_by_short_ids', {
      short_ids: ids.slice(i, i + DETAILS_CHUNK),
    });
    if (error) throw new Error(`get_event_details_by_short_ids: ${error.message}`);
    for (const row of (data ?? []) as Array<Partial<Event> & { id: string }>) details.set(shortIdOf(row.id), row);
  }
  return indices.flatMap(index => {
    const d = details.get(payload.ids[index]);
    // Die Details tragen die volle UUID und den Titel; der Punkt Kategorie,
    // Region, Position und Flags. Der Punkt-Preis („gratis") weicht dem echten.
    return d?.title ? [{ index, event: { ...decodeMapPoint(payload, index), ...d } as Event }] : [];
  });
}
