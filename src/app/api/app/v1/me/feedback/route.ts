/**
 * POST   /api/app/v1/me/feedback  `{ eventId, kind: 'less' | 'more' }`
 * DELETE /api/app/v1/me/feedback?eventId=<id>   nimmt das Feedback zurück
 *
 * „Weniger davon" blendet das Event im Feed aus und wertet seine Kategorie
 * ab, „Mehr davon" bevorzugt die Kategorie. Wirkt sofort auf die nächste
 * Antwort von `/feed` (kein Cache für Angemeldete). Anmeldung per
 * `Authorization: Bearer <Zugangstoken>`, Schreiben im Namen des Nutzers.
 */
import { NextRequest, NextResponse } from 'next/server';
import { writeFeedback, type FeedbackKind } from '@/lib/app-api/feedback';
import { isEventId } from '@/lib/app-api/signals';
import { createServerSupabaseClient } from '@/lib/supabase/server';

export const dynamic = 'force-dynamic';

const NO_STORE = { 'Cache-Control': 'private, no-store' };

async function signedIn() {
  const supabase = await createServerSupabaseClient();
  const { data: { user } } = await supabase.auth.getUser();
  return user ? { supabase, user } : null;
}

const unauthorized = () => NextResponse.json({ error: 'Bitte melde dich an.' }, { status: 401, headers: NO_STORE });

export async function POST(request: NextRequest) {
  const session = await signedIn();
  if (!session) return unauthorized();
  const body = (await request.json().catch(() => null)) as { eventId?: unknown; kind?: unknown } | null;
  const kind = body?.kind;
  if (!body || !isEventId(body.eventId) || (kind !== 'less' && kind !== 'more')) {
    return NextResponse.json({ error: "eventId (UUID) und kind ('less' oder 'more') angeben" }, { status: 400, headers: NO_STORE });
  }
  const result = await writeFeedback(session.supabase, session.user.id, [body.eventId], kind as FeedbackKind);
  if (result.error) {
    console.error('[app-api] me/feedback:', result.error);
    return NextResponse.json({ error: 'Das Feedback konnte nicht gespeichert werden.' }, { status: 503, headers: NO_STORE });
  }
  if (result.written === 0) return NextResponse.json({ error: 'Unbekanntes Event.' }, { status: 404, headers: NO_STORE });
  return NextResponse.json({ ok: true, eventId: body.eventId, kind }, { headers: NO_STORE });
}

export async function DELETE(request: NextRequest) {
  const session = await signedIn();
  if (!session) return unauthorized();
  const eventId = request.nextUrl.searchParams.get('eventId');
  if (!isEventId(eventId)) return NextResponse.json({ error: 'eventId (UUID) angeben' }, { status: 400, headers: NO_STORE });
  const { error } = await session.supabase
    .from('user_event_feedback')
    .delete()
    .eq('user_id', session.user.id)
    .eq('event_id', eventId);
  if (error) {
    console.error('[app-api] me/feedback DELETE:', error.message);
    return NextResponse.json({ error: 'Das Feedback konnte nicht entfernt werden.' }, { status: 503, headers: NO_STORE });
  }
  return NextResponse.json({ ok: true }, { headers: NO_STORE });
}
