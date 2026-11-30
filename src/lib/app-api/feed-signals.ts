/**
 * Signale eines angemeldeten Nutzers für „Für dich" (`feed.ts`).
 *
 * Gemerkte Events, Feedback, Freundschaften und Gruppen liest der Nutzer
 * selbst (RLS). Freunde zählen wie in der Freunde-Zeile am Event
 * (`event-friends.ts`): wer in einer gemeinsamen Gruppe zum Event zugesagt
 * hat; gemerkte Events anderer bleiben privat. Die App erfährt nur die Zahl.
 * Gefolgte Künstler kommen aus der RPC `get_artist_appearances` (nur
 * service_role). Jeder Teil darf scheitern, ohne den Feed zu verhindern;
 * der Fehler steht im Log.
 */
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { fetchArtistAppearances } from '@/lib/artists/appearances';
import { SITE_COUNTRY } from '@/lib/site-country';
import { emptySignals, type FeedSignals } from './feed';
import { shortIdOf } from './snapshot';

const SAVED_LIMIT = 200;
const FEEDBACK_LIMIT = 1000;
/** Gruppen mit Event je Abfrage (`.in()` reist in der URL). */
const GROUPS_MAX = 100;
const ROWS_MAX = 1000;

type SavedRow = { created_at: string; event: { id: string; title: string | null; category: string | null } | Array<{ id: string; title: string | null; category: string | null }> | null };

type GroupMemberRow = { user_id: string; group_id: string };

/** Kurz-ID des Events → Zahl der Freunde, die in einer Gruppe dazu zugesagt haben. */
export function countFriendsGoing(
  members: GroupMemberRow[],
  eventOfGroup: Map<string, string>,
  friendIds: Set<string>,
): Map<string, number> {
  const byEvent = new Map<string, Set<string>>();
  for (const m of members) {
    const eventId = eventOfGroup.get(m.group_id);
    if (!eventId || !friendIds.has(m.user_id)) continue;
    const key = shortIdOf(eventId);
    byEvent.set(key, (byEvent.get(key) ?? new Set()).add(m.user_id));
  }
  return new Map([...byEvent].map(([key, users]) => [key, users.size]));
}

function serviceClient(): SupabaseClient | null {
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!key) return null;
  return createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, key, { auth: { persistSession: false } });
}

export async function loadFeedSignals(
  supabase: SupabaseClient,
  userId: string,
  interests: string[],
): Promise<FeedSignals> {
  const s = emptySignals();
  for (const c of interests) s.interests.add(c);
  const admin = serviceClient();

  const [saved, feedback, friendships, groups, appearances] = await Promise.all([
    supabase
      .from('saved_events')
      .select('created_at, event:events!inner(id, title, category)')
      .eq('user_id', userId)
      .eq('event.country', SITE_COUNTRY)
      .order('created_at', { ascending: false })
      .limit(SAVED_LIMIT),
    supabase.from('user_event_feedback').select('event_id, kind, category').eq('user_id', userId).limit(FEEDBACK_LIMIT),
    supabase
      .from('friendships')
      .select('requester_id, addressee_id')
      .eq('status', 'accepted')
      .or(`requester_id.eq.${userId},addressee_id.eq.${userId}`)
      .limit(ROWS_MAX),
    supabase.from('groups').select('id, linked_event_id').not('linked_event_id', 'is', null).limit(GROUPS_MAX),
    admin ? fetchArtistAppearances(admin, userId) : Promise.resolve([]),
  ]);

  if (saved.error) console.error('[app-api] feed signals saved:', saved.error.message);
  for (const row of (saved.data ?? []) as unknown as SavedRow[]) {
    const ev = Array.isArray(row.event) ? row.event[0] : row.event;
    if (!ev) continue;
    s.savedIds.add(shortIdOf(ev.id));
    if (!ev.category) continue;
    const prev = s.savedByCategory.get(ev.category);
    // Neueste Merkung zuerst: ihr Titel steht in der Begründung.
    s.savedByCategory.set(ev.category, { count: (prev?.count ?? 0) + 1, title: prev?.title ?? ev.title ?? '' });
  }

  if (feedback.error) console.error('[app-api] feed signals feedback:', feedback.error.message);
  for (const row of (feedback.data ?? []) as Array<{ event_id: string; kind: string; category: string | null }>) {
    if (row.kind === 'less') {
      s.lessIds.add(shortIdOf(row.event_id));
      if (row.category) s.lessCategories.set(row.category, (s.lessCategories.get(row.category) ?? 0) + 1);
    } else if (row.kind === 'more' && row.category) {
      s.moreCategories.set(row.category, (s.moreCategories.get(row.category) ?? 0) + 1);
    }
  }

  for (const a of appearances) {
    if (a.event_id && !s.followed.has(shortIdOf(a.event_id))) s.followed.set(shortIdOf(a.event_id), a.artist_name);
  }

  if (friendships.error) console.error('[app-api] feed signals friendships:', friendships.error.message);
  if (groups.error) console.error('[app-api] feed signals groups:', groups.error.message);
  const friendIds = new Set<string>();
  for (const f of (friendships.data ?? []) as Array<{ requester_id: string; addressee_id: string }>) {
    friendIds.add(f.requester_id === userId ? f.addressee_id : f.requester_id);
  }
  const eventOfGroup = new Map(
    ((groups.data ?? []) as Array<{ id: string; linked_event_id: string }>).map(g => [g.id, g.linked_event_id]),
  );
  if (friendIds.size > 0 && eventOfGroup.size > 0) {
    const { data, error } = await supabase
      .from('group_members')
      .select('user_id, group_id')
      .in('group_id', [...eventOfGroup.keys()])
      .eq('rsvp', 'accepted')
      .limit(ROWS_MAX);
    if (error) console.error('[app-api] feed signals group members:', error.message);
    s.friends = countFriendsGoing((data ?? []) as GroupMemberRow[], eventOfGroup, friendIds);
  }

  return s;
}
