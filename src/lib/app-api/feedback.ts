/**
 * „Weniger davon" / „Mehr davon" eines angemeldeten Nutzers schreiben
 * (`POST /api/app/v1/me/feedback` und `event_hide` aus `/signals`).
 *
 * Die Kategorie des Events wird mitgeschrieben, damit der Feed sie ohne
 * Nachschlagen abwerten oder bevorzugen kann. Nur Events des Landes der
 * Seite; unbekannte IDs werden übergangen. Geschrieben wird im Namen des
 * Nutzers (RLS auf `user_event_feedback`).
 */
import type { SupabaseClient } from '@supabase/supabase-js';
import { SITE_COUNTRY } from '@/lib/site-country';

export type FeedbackKind = 'less' | 'more';

/** Höchstens so viele Events je Aufruf (PostgREST-Filter im Query-String). */
export const MAX_FEEDBACK_IDS = 100;

export async function writeFeedback(
  supabase: SupabaseClient,
  userId: string,
  eventIds: string[],
  kind: FeedbackKind,
): Promise<{ written: number; error: string | null }> {
  const ids = [...new Set(eventIds)].slice(0, MAX_FEEDBACK_IDS);
  if (ids.length === 0) return { written: 0, error: null };
  const { data: events, error: readError } = await supabase
    .from('events')
    .select('id, category')
    .in('id', ids)
    .eq('country', SITE_COUNTRY);
  if (readError) return { written: 0, error: readError.message };
  const rows = ((events ?? []) as Array<{ id: string; category: string | null }>).map(e => ({
    user_id: userId,
    event_id: e.id,
    kind,
    category: e.category,
    created_at: new Date().toISOString(),
  }));
  if (rows.length === 0) return { written: 0, error: null };
  const { error } = await supabase.from('user_event_feedback').upsert(rows, { onConflict: 'user_id,event_id' });
  return { written: error ? 0 : rows.length, error: error?.message ?? null };
}
