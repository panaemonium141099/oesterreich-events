/**
 * Besetzung eines Events für die App: wer tritt auf.
 *
 * Zwei Quellen, beide ohne Raten:
 *   - Festival: das Event ist das Haupt-Event eines Festivals
 *     (`festivals.parent_event_id`) oder ein daraus abgeleiteter Auftritt
 *     (`festival_artists.derived_event_id`). Dann gilt das ganze Line-up
 *     des Festivals mit Rolle, Tag und Bühne.
 *   - Eventim: die Künstler des Feeds zu diesem Event (`event_artists`).
 *
 * Nur für Server-Code (Service-Schlüssel, wie die übrigen Detail-Lader).
 * Wirft bei einem Lesefehler: der Aufrufer entscheidet, ob das Event ohne
 * Besetzung ausgeliefert wird.
 */
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { POSTGREST_MAX_ROWS } from '@/lib/db/fetch-all';

export interface LineupFestivalArtist {
  artist_name_raw: string;
  day_label: string | null;
  stage_name: string | null;
  billing: string | null;
  confidence_score: number | null;
}

export interface LineupEventArtist {
  artist_name: string;
  artist_image: string | null;
}

export interface EventLineupData {
  festival: { slug: string; name: string } | null;
  festivalArtists: LineupFestivalArtist[];
  eventArtists: LineupEventArtist[];
}

type FestivalRef = { id: string; slug: string; canonical_name: string };

function client(): SupabaseClient {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) throw new Error('event lineup: Supabase-Umgebung fehlt');
  return createClient(url, key, { auth: { persistSession: false } });
}

function must<T>(result: { data: T | null; error: { message: string } | null }, what: string): T | null {
  if (result.error) throw new Error(`event lineup (${what}): ${result.error.message}`);
  return result.data;
}

export async function loadEventLineup(eventId: string): Promise<EventLineupData> {
  const supabase = client();

  const [asParent, asAct, eventArtists] = await Promise.all([
    supabase.from('festivals').select('id, slug, canonical_name').eq('parent_event_id', eventId).limit(1),
    supabase.from('festival_artists').select('festival_id').eq('derived_event_id', eventId).limit(1),
    supabase.from('event_artists').select('artist_name, artist_image').eq('event_id', eventId).limit(50),
  ]);

  let festival = (must(asParent, 'festival') as FestivalRef[] | null)?.[0] ?? null;
  const actFestivalId = (must(asAct, 'auftritt') as Array<{ festival_id: string }> | null)?.[0]?.festival_id ?? null;
  if (!festival && actFestivalId) {
    const byId = await supabase.from('festivals').select('id, slug, canonical_name').eq('id', actFestivalId).limit(1);
    festival = (must(byId, 'festival des auftritts') as FestivalRef[] | null)?.[0] ?? null;
  }

  let festivalArtists: LineupFestivalArtist[] = [];
  if (festival) {
    const rows = await supabase
      .from('festival_artists')
      .select('artist_name_raw, day_label, stage_name, billing, confidence_score')
      .eq('festival_id', festival.id)
      .limit(POSTGREST_MAX_ROWS);
    festivalArtists = (must(rows, 'line-up') as LineupFestivalArtist[] | null) ?? [];
  }

  return {
    festival: festival ? { slug: festival.slug, name: festival.canonical_name } : null,
    festivalArtists,
    eventArtists: (must(eventArtists, 'eventim') as LineupEventArtist[] | null) ?? [],
  };
}
