/**
 * DELETE /api/app/v1/me/email-change — angefangenen E-Mail-Wechsel abbrechen
 * (Rückfrage 9 der App, 2026-12-01).
 *
 * GoTrue kennt keinen Abbruch: nach `auth.updateUser({ email })` bleibt
 * `new_email` am Konto stehen, bis ein neuer Wechsel beginnt. Diese Route
 * löscht die neue Adresse und beide Codes (SQL-Funktion
 * `cancel_email_change`, nur mit Service-Key ausführbar). Die alte Adresse
 * bleibt, bereits verschickte Codes und Links sind danach wertlos.
 *
 * Antwort 200 `{ ok: true, cancelled: true }`, oder `cancelled: false`, wenn
 * kein Wechsel lief. Danach liefert `auth.getUser()` kein `new_email` mehr.
 */
import { NextRequest, NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import { checkRateLimit } from '@/lib/rate-limit';
import { createServerSupabaseClient } from '@/lib/supabase/server';

export const dynamic = 'force-dynamic';

const NO_STORE = { 'Cache-Control': 'private, no-store' };

export async function DELETE(_request: NextRequest) {
  const supabase = await createServerSupabaseClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: 'Bitte melde dich an.' }, { status: 401, headers: NO_STORE });

  if (!checkRateLimit(`app-email-change-cancel:${user.id}`, 10, 10 * 60_000).ok) {
    return NextResponse.json({ error: 'Bitte in ein paar Minuten erneut versuchen.' }, { status: 429, headers: NO_STORE });
  }

  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!serviceKey) {
    console.error('[app-api] email-change DELETE: SUPABASE_SERVICE_ROLE_KEY fehlt');
    return NextResponse.json({ error: 'Gerade nicht möglich.' }, { status: 503, headers: NO_STORE });
  }
  const admin = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, serviceKey, { auth: { persistSession: false } });

  const { data, error } = await admin.rpc('cancel_email_change', { p_user_id: user.id });
  if (error) {
    console.error('[app-api] email-change DELETE:', user.id, error.message);
    return NextResponse.json({ error: 'Der Wechsel konnte nicht abgebrochen werden.' }, { status: 503, headers: NO_STORE });
  }
  return NextResponse.json({ ok: true, cancelled: data === true }, { headers: NO_STORE });
}
