/**
 * GET /api/app/v1/events/[id]/friends — Freunde-Zeile am Event der nativen
 * App: welche Freunde in einer gemeinsamen Gruppe zu diesem Event zugesagt
 * haben oder noch überlegen.
 *
 * Mit `Authorization: Bearer <Zugangstoken>`; ohne Anmeldung 401. Alle
 * Abfragen laufen im Namen des Nutzers (RLS): die Route zeigt nichts, was
 * er nicht auch in seinen Gruppen sieht. Gemerkte Events der Freunde sind
 * privat und kommen hier nicht vor (`src/lib/app-api/event-friends.ts`).
 *
 * Persönlich und deshalb nie im Cache; das Event-Detail selbst bleibt
 * öffentlich und gecacht.
 */
import { NextResponse } from 'next/server';
import {
  toAppEventFriends,
  type FriendshipRow,
  type GroupMemberRow,
} from '@/lib/app-api/event-friends';
import { createServerSupabaseClient } from '@/lib/supabase/server';

export const dynamic = 'force-dynamic';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const PRIVATE = { 'Cache-Control': 'private, no-store' };
/** `.in()` reist in der URL: höchstens so viele Gruppen je Abfrage. */
const MAX_GROUPS = 100;

export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!UUID.test(id)) {
    return NextResponse.json({ error: 'Ungültige Event-ID.' }, { status: 400, headers: PRIVATE });
  }

  const supabase = await createServerSupabaseClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) {
    return NextResponse.json({ error: 'Bitte melde dich an.' }, { status: 401, headers: PRIVATE });
  }

  const unavailable = (what: string, message: string) => {
    console.error(`[app-api] event friends (${what}):`, message);
    return NextResponse.json(
      { error: 'Die Freunde sind gerade nicht verfügbar.' },
      { status: 503, headers: { ...PRIVATE, 'Retry-After': '30' } },
    );
  };

  const [groups, friendships] = await Promise.all([
    supabase.from('groups').select('id').eq('linked_event_id', id.toLowerCase()).limit(MAX_GROUPS),
    supabase
      .from('friendships')
      .select('requester_id, addressee_id, status')
      .eq('status', 'accepted')
      .or(`requester_id.eq.${user.id},addressee_id.eq.${user.id}`)
      .limit(1000),
  ]);
  if (groups.error) return unavailable('gruppen', groups.error.message);
  if (friendships.error) return unavailable('freunde', friendships.error.message);

  const groupIds = (groups.data ?? []).map(group => group.id as string);
  let members: GroupMemberRow[] = [];
  if (groupIds.length > 0 && (friendships.data ?? []).length > 0) {
    const rows = await supabase
      .from('group_members')
      .select('user_id, rsvp, profile:profiles(id, first_name, last_name, avatar_url)')
      .in('group_id', groupIds)
      .in('rsvp', ['accepted', 'maybe'])
      .limit(1000);
    if (rows.error) return unavailable('mitglieder', rows.error.message);
    members = (rows.data ?? []) as unknown as GroupMemberRow[];
  }

  return NextResponse.json(
    toAppEventFriends({ me: user.id, friendships: (friendships.data ?? []) as FriendshipRow[], members }),
    { headers: PRIVATE },
  );
}
