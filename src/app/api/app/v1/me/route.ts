/**
 * DELETE /api/app/v1/me — eigenes Konto löschen (Pflicht in App Store und
 * Google Play). Body: `{ "confirm": "LÖSCHEN" }`, damit kein versehentlicher
 * Aufruf ein Konto kostet; die App lässt das Wort vorher tippen.
 *
 * Antwort 200 `{ ok: true, deleted: { plans, saved, photos, messages,
 * groupsTransferred, groupsDeleted, albumsTransferred, albumsDeleted } }`.
 * Danach ist das Zugangstoken wertlos; die App meldet sich lokal ab.
 * Regeln für Gruppen und Alben anderer: `src/lib/app-api/account-delete.ts`.
 */
import { NextRequest, NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import { deleteAccount } from '@/lib/app-api/account-delete';
import { checkRateLimit } from '@/lib/rate-limit';
import { createServerSupabaseClient } from '@/lib/supabase/server';

export const dynamic = 'force-dynamic';

const NO_STORE = { 'Cache-Control': 'private, no-store' };
const DELETE_CONFIRM_WORD = 'LÖSCHEN';

export async function DELETE(request: NextRequest) {
  const supabase = await createServerSupabaseClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: 'Bitte melde dich an.' }, { status: 401, headers: NO_STORE });

  const body = (await request.json().catch(() => null)) as { confirm?: unknown } | null;
  if (typeof body?.confirm !== 'string' || body.confirm.trim().toUpperCase() !== DELETE_CONFIRM_WORD) {
    return NextResponse.json(
      { error: `Zum Löschen { "confirm": "${DELETE_CONFIRM_WORD}" } schicken.` },
      { status: 400, headers: NO_STORE },
    );
  }
  if (!checkRateLimit(`app-delete-account:${user.id}`, 3, 10 * 60_000).ok) {
    return NextResponse.json({ error: 'Bitte in ein paar Minuten erneut versuchen.' }, { status: 429, headers: NO_STORE });
  }

  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!serviceKey) {
    console.error('[app-api] me DELETE: SUPABASE_SERVICE_ROLE_KEY fehlt');
    return NextResponse.json({ error: 'Löschen ist gerade nicht möglich.' }, { status: 503, headers: NO_STORE });
  }
  const admin = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, serviceKey, { auth: { persistSession: false } });

  try {
    const deleted = await deleteAccount(admin, user.id);
    console.log(`[app-api] Konto gelöscht: ${user.id}`, JSON.stringify(deleted));
    return NextResponse.json({ ok: true, deleted }, { headers: NO_STORE });
  } catch (err) {
    console.error('[app-api] me DELETE:', user.id, err instanceof Error ? err.message : err);
    return NextResponse.json(
      { error: 'Das Konto konnte nicht gelöscht werden. Bitte erneut versuchen oder den Support kontaktieren.' },
      { status: 503, headers: NO_STORE },
    );
  }
}
