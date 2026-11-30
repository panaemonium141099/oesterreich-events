/**
 * GET/PATCH /api/app/v1/me/preferences — Einstellungen der App im Konto:
 * Heimatort (Gemeinde-Mittelpunkt), Umkreis, Interessen (Kategorien),
 * Personalisierung an/aus. Damit wandert die Region aufs nächste Gerät und
 * der Feed kennt sie ohne Position in der URL.
 *
 * Anmeldung mit `Authorization: Bearer <Zugangstoken>`; Lesen und Schreiben
 * laufen im Namen des Nutzers (RLS, Tabelle `user_preferences`). Regeln in
 * `src/lib/app-api/preferences.ts`.
 */
import { NextRequest, NextResponse } from 'next/server';
import { nearConfig } from '@/lib/app-api/near';
import {
  PREFERENCES_COLUMNS,
  parsePreferencesPatch,
  preferencesFromRow,
  type PreferencesRow,
} from '@/lib/app-api/preferences';
import { createServerSupabaseClient } from '@/lib/supabase/server';

export const dynamic = 'force-dynamic';

const NO_STORE = { 'Cache-Control': 'private, no-store' };

async function signedIn() {
  const supabase = await createServerSupabaseClient();
  const { data: { user } } = await supabase.auth.getUser();
  return user ? { supabase, user } : null;
}

const unauthorized = () => NextResponse.json({ error: 'Bitte melde dich an.' }, { status: 401, headers: NO_STORE });

export async function GET() {
  const session = await signedIn();
  if (!session) return unauthorized();
  const { data, error } = await session.supabase
    .from('user_preferences')
    .select(PREFERENCES_COLUMNS)
    .eq('user_id', session.user.id)
    .maybeSingle();
  if (error) {
    console.error('[app-api] me/preferences GET:', error.message);
    return NextResponse.json({ error: 'Die Einstellungen sind gerade nicht verfügbar.' }, { status: 503, headers: NO_STORE });
  }
  return NextResponse.json(
    { preferences: preferencesFromRow(data as PreferencesRow | null, nearConfig()) },
    { headers: NO_STORE },
  );
}

export async function PATCH(request: NextRequest) {
  const session = await signedIn();
  if (!session) return unauthorized();
  const body = await request.json().catch(() => null);
  const config = nearConfig();
  const parsed = parsePreferencesPatch(body, config);
  if ('error' in parsed) return NextResponse.json({ error: parsed.error }, { status: 400, headers: NO_STORE });

  const { data, error } = await session.supabase
    .from('user_preferences')
    .upsert(
      { user_id: session.user.id, ...parsed.patch, updated_at: new Date().toISOString() },
      { onConflict: 'user_id' },
    )
    .select(PREFERENCES_COLUMNS)
    .single();
  if (error || !data) {
    console.error('[app-api] me/preferences PATCH:', error?.message ?? 'keine Zeile zurück');
    return NextResponse.json({ error: 'Die Einstellungen konnten nicht gespeichert werden.' }, { status: 503, headers: NO_STORE });
  }
  return NextResponse.json({ preferences: preferencesFromRow(data as PreferencesRow, config) }, { headers: NO_STORE });
}
