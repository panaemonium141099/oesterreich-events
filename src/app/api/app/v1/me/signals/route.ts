/**
 * DELETE /api/app/v1/me/signals — Personalisierung zurücksetzen.
 *
 * Löscht das Feedback („Weniger/Mehr davon") und alle Signale, die die App
 * für diesen Nutzer gesendet hat (`analytics_events` mit den Typen aus
 * `SIGNAL_TYPES`). Heimatort, Umkreis und Interessen bleiben: das sind
 * Einstellungen, keine Signale (ändern über `/me/preferences`). Gemerkte
 * Events und gefolgte Künstler bleiben ebenfalls.
 *
 * Feedback löscht der Nutzer selbst (RLS); Signale darf er nicht lesen und
 * nicht löschen, deshalb der Service-Schlüssel, streng auf seine user_id.
 */
import { NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import { SIGNAL_TYPES } from '@/lib/app-api/signals';
import { createServerSupabaseClient } from '@/lib/supabase/server';

export const dynamic = 'force-dynamic';

const NO_STORE = { 'Cache-Control': 'private, no-store' };

export async function DELETE() {
  const supabase = await createServerSupabaseClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: 'Bitte melde dich an.' }, { status: 401, headers: NO_STORE });

  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!serviceKey) {
    console.error('[app-api] me/signals: SUPABASE_SERVICE_ROLE_KEY fehlt');
    return NextResponse.json({ error: 'Zurücksetzen ist gerade nicht möglich.' }, { status: 503, headers: NO_STORE });
  }
  const admin = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, serviceKey, { auth: { persistSession: false } });

  const [feedback, signals] = await Promise.all([
    supabase.from('user_event_feedback').delete().eq('user_id', user.id),
    admin.from('analytics_events').delete().eq('user_id', user.id).in('event_type', [...SIGNAL_TYPES]),
  ]);
  const error = feedback.error ?? signals.error;
  if (error) {
    console.error('[app-api] me/signals DELETE:', error.message);
    return NextResponse.json({ error: 'Zurücksetzen ist fehlgeschlagen, bitte erneut versuchen.' }, { status: 503, headers: NO_STORE });
  }
  return NextResponse.json({ ok: true }, { headers: NO_STORE });
}
