/**
 * Freunde-Zeile am Event für die native App
 * (`GET /api/app/v1/events/[id]/friends`).
 *
 * Gezeigt wird nur, was die Freunde dem Nutzer ohnehin schon zeigen: wer in
 * einer gemeinsamen Gruppe zu diesem Event zugesagt hat oder noch überlegt
 * (`groups.linked_event_id`, `group_members.rsvp`). Gemerkte Events sind
 * privat (`saved_events` zeigt jedem nur die eigenen Zeilen) und stehen
 * deshalb nicht hier.
 *
 * Pur: keine Datenbank. Die Form ist ein Vertrag mit ausgelieferten
 * App-Versionen (siehe landing.ts).
 */

export const APP_EVENT_FRIENDS_VERSION = 1;

export type AppFriendStatus = 'going' | 'maybe';

export interface AppEventFriend {
  id: string;
  firstName: string;
  lastName: string | null;
  avatar: string | null;
  status: AppFriendStatus;
}

export interface AppEventFriends {
  version: typeof APP_EVENT_FRIENDS_VERSION;
  /** Zusagen zuerst, dann wer noch überlegt; je nach Vorname. */
  friends: AppEventFriend[];
  going: number;
  maybe: number;
  /** „Anna und 2 weitere sind dabei“; null, wenn niemand dabei ist. */
  line: string | null;
}

export interface FriendshipRow {
  requester_id: string;
  addressee_id: string;
  status: string;
}

type ProfileShort = { id: string; first_name: string | null; last_name: string | null; avatar_url: string | null };

export interface GroupMemberRow {
  user_id: string;
  rsvp: string | null;
  profile: ProfileShort | ProfileShort[] | null;
}

export interface AppEventFriendsInput {
  me: string;
  friendships: FriendshipRow[];
  /** Mitglieder der Gruppen zu diesem Event, die der Nutzer sehen darf. */
  members: GroupMemberRow[];
}

const STATUS: Record<string, AppFriendStatus | undefined> = { accepted: 'going', maybe: 'maybe' };

/** „Anna“, „Anna und Ben“, „Anna und 2 weitere“. */
function names(list: AppEventFriend[]): string {
  if (list.length === 1) return list[0].firstName;
  if (list.length === 2) return `${list[0].firstName} und ${list[1].firstName}`;
  return `${list[0].firstName} und ${list.length - 1} weitere`;
}

function lineOf(going: AppEventFriend[], maybe: AppEventFriend[]): string | null {
  if (going.length > 0) return `${names(going)} ${going.length === 1 ? 'ist' : 'sind'} dabei`;
  if (maybe.length > 0) return `${names(maybe)} ${maybe.length === 1 ? 'überlegt' : 'überlegen'} noch`;
  return null;
}

export function toAppEventFriends(input: AppEventFriendsInput): AppEventFriends {
  const friendIds = new Set<string>();
  for (const row of input.friendships) {
    if (row.status !== 'accepted') continue;
    if (row.requester_id === input.me) friendIds.add(row.addressee_id);
    else if (row.addressee_id === input.me) friendIds.add(row.requester_id);
  }

  // Wer in mehreren Gruppen zum selben Event steht, zählt einmal; Zusage geht vor.
  const byUser = new Map<string, AppEventFriend>();
  for (const row of input.members) {
    const status = STATUS[row.rsvp ?? ''];
    if (!status || row.user_id === input.me || !friendIds.has(row.user_id)) continue;
    const profile = Array.isArray(row.profile) ? row.profile[0] : row.profile;
    const firstName = profile?.first_name?.trim();
    if (!profile || !firstName) continue;
    if (byUser.get(row.user_id)?.status === 'going') continue;
    byUser.set(row.user_id, {
      id: row.user_id,
      firstName,
      lastName: profile.last_name?.trim() || null,
      avatar: profile.avatar_url?.trim() || null,
      status,
    });
  }

  const byName = (a: AppEventFriend, b: AppEventFriend) => a.firstName.localeCompare(b.firstName, 'de') || a.id.localeCompare(b.id);
  const all = [...byUser.values()];
  const going = all.filter(friend => friend.status === 'going').sort(byName);
  const maybe = all.filter(friend => friend.status === 'maybe').sort(byName);

  return {
    version: APP_EVENT_FRIENDS_VERSION,
    friends: [...going, ...maybe],
    going: going.length,
    maybe: maybe.length,
    line: lineOf(going, maybe),
  };
}
