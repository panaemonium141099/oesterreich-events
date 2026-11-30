/**
 * GET   /api/app/v1/me/notifications[?before=<ISO>]  → Glocke der App
 *       `{ notifications: [{ id, type, title, body, read, createdAt, target }], unread, nextBefore }`
 * PATCH /api/app/v1/me/notifications  `{ ids?: string[], all?: true }` → als gelesen markieren
 *
 * `target` ist dasselbe Ziel wie in den Daten der Push-Mitteilung
 * (`src/lib/push/rules.ts`): die App öffnet die richtige Stelle, ohne
 * Website-Pfade zu übersetzen. Gelesen markieren senkt auch den Badge.
 */
import { NextRequest, NextResponse } from 'next/server';
import { targetOf, type NotificationRow } from '@/lib/push/rules';
import { createServerSupabaseClient } from '@/lib/supabase/server';

export const dynamic = 'force-dynamic';

const NO_STORE = { 'Cache-Control': 'private, no-store' };
const PAGE = 50;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

async function signedIn() {
  const supabase = await createServerSupabaseClient();
  const { data: { user } } = await supabase.auth.getUser();
  return user ? { supabase, user } : null;
}

const unauthorized = () => NextResponse.json({ error: 'Bitte melde dich an.' }, { status: 401, headers: NO_STORE });

export async function GET(request: NextRequest) {
  const session = await signedIn();
  if (!session) return unauthorized();
  const before = request.nextUrl.searchParams.get('before');
  let query = session.supabase
    .from('notifications')
    .select('id, user_id, type, title, body, event_id, group_id, from_user_id, action_url, read, created_at')
    .eq('user_id', session.user.id)
    .order('created_at', { ascending: false })
    .limit(PAGE + 1);
  if (before && !Number.isNaN(Date.parse(before))) query = query.lt('created_at', new Date(before).toISOString());
  const [{ data, error }, unread] = await Promise.all([
    query,
    session.supabase.from('notifications').select('id', { count: 'exact', head: true }).eq('user_id', session.user.id).eq('read', false),
  ]);
  if (error) {
    console.error('[app-api] me/notifications GET:', error.message);
    return NextResponse.json({ error: 'Die Mitteilungen sind gerade nicht verfügbar.' }, { status: 503, headers: NO_STORE });
  }
  const rows = (data ?? []) as NotificationRow[];
  const page = rows.slice(0, PAGE);
  return NextResponse.json(
    {
      notifications: page.map(n => ({
        id: n.id,
        type: n.type,
        title: n.title,
        body: n.body,
        read: n.read,
        createdAt: n.created_at,
        target: targetOf(n),
      })),
      unread: unread.count ?? 0,
      nextBefore: rows.length > PAGE ? page[page.length - 1].created_at : null,
    },
    { headers: NO_STORE },
  );
}

export async function PATCH(request: NextRequest) {
  const session = await signedIn();
  if (!session) return unauthorized();
  const body = (await request.json().catch(() => null)) as { ids?: unknown; all?: unknown } | null;
  const ids = Array.isArray(body?.ids) ? body.ids.filter((x): x is string => typeof x === 'string' && UUID.test(x)).slice(0, 200) : [];
  if (body?.all !== true && ids.length === 0) {
    return NextResponse.json({ error: 'ids (Liste) oder all: true angeben' }, { status: 400, headers: NO_STORE });
  }
  let query = session.supabase
    .from('notifications')
    .update({ read: true, read_at: new Date().toISOString() })
    .eq('user_id', session.user.id)
    .eq('read', false);
  if (body?.all !== true) query = query.in('id', ids);
  const { error } = await query;
  if (error) {
    console.error('[app-api] me/notifications PATCH:', error.message);
    return NextResponse.json({ error: 'Markieren ist fehlgeschlagen.' }, { status: 503, headers: NO_STORE });
  }
  return NextResponse.json({ ok: true }, { headers: NO_STORE });
}
