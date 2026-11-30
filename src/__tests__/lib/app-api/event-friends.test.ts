import { describe, expect, it } from 'vitest';
import { toAppEventFriends, type GroupMemberRow } from '@/lib/app-api/event-friends';

const ME = 'me';

function member(id: string, firstName: string, rsvp: string | null): GroupMemberRow {
  return { user_id: id, rsvp, profile: { id, first_name: firstName, last_name: 'Muster', avatar_url: null } };
}

const friends = (...ids: string[]) =>
  ids.map((id, index) =>
    index % 2 === 0
      ? { requester_id: ME, addressee_id: id, status: 'accepted' }
      : { requester_id: id, addressee_id: ME, status: 'accepted' },
  );

describe('toAppEventFriends', () => {
  it('nennt Freunde mit Zusage, dann die Unentschlossenen', () => {
    const result = toAppEventFriends({
      me: ME,
      friendships: friends('a', 'b', 'c'),
      members: [member('c', 'Clara', 'maybe'), member('b', 'Ben', 'accepted'), member('a', 'Anna', 'accepted')],
    });
    expect(result.friends.map(f => [f.firstName, f.status])).toEqual([
      ['Anna', 'going'],
      ['Ben', 'going'],
      ['Clara', 'maybe'],
    ]);
    expect(result).toMatchObject({ version: 1, going: 2, maybe: 1, line: 'Anna und Ben sind dabei' });
  });

  it('formuliert die Zeile nach Anzahl', () => {
    const line = (members: GroupMemberRow[]) =>
      toAppEventFriends({ me: ME, friendships: friends('a', 'b', 'c', 'd'), members }).line;
    expect(line([member('a', 'Anna', 'accepted')])).toBe('Anna ist dabei');
    expect(line([member('a', 'Anna', 'accepted'), member('b', 'Ben', 'accepted'), member('c', 'Clara', 'accepted')])).toBe(
      'Anna und 2 weitere sind dabei',
    );
    expect(line([member('a', 'Anna', 'maybe')])).toBe('Anna überlegt noch');
    expect(line([member('a', 'Anna', 'maybe'), member('b', 'Ben', 'maybe')])).toBe('Anna und Ben überlegen noch');
    expect(line([])).toBeNull();
  });

  it('zeigt nur bestätigte Freunde, nie den Nutzer selbst und keine Absagen', () => {
    const result = toAppEventFriends({
      me: ME,
      friendships: [
        ...friends('a'),
        { requester_id: ME, addressee_id: 'offen', status: 'pending' },
        { requester_id: 'x', addressee_id: 'y', status: 'accepted' },
      ],
      members: [
        member(ME, 'Ich', 'accepted'),
        member('a', 'Anna', 'declined'),
        member('offen', 'Otto', 'accepted'),
        member('fremd', 'Frieda', 'accepted'),
        member('x', 'Xaver', 'accepted'),
        member('a', 'Anna', null),
      ],
    });
    expect(result.friends).toEqual([]);
    expect(result.line).toBeNull();
  });

  it('zählt einen Freund in zwei Gruppen einmal, die Zusage geht vor', () => {
    const result = toAppEventFriends({
      me: ME,
      friendships: friends('a'),
      members: [member('a', 'Anna', 'maybe'), member('a', 'Anna', 'accepted'), member('a', 'Anna', 'maybe')],
    });
    expect(result.friends).toHaveLength(1);
    expect(result.friends[0].status).toBe('going');
  });

  it('kommt mit eingebetteten Profilen als Liste und ohne Profil zurecht', () => {
    const result = toAppEventFriends({
      me: ME,
      friendships: friends('a', 'b'),
      members: [
        { user_id: 'a', rsvp: 'accepted', profile: [{ id: 'a', first_name: ' Anna ', last_name: null, avatar_url: ' ' }] },
        { user_id: 'b', rsvp: 'accepted', profile: null },
      ],
    });
    expect(result.friends).toEqual([{ id: 'a', firstName: 'Anna', lastName: null, avatar: null, status: 'going' }]);
  });
});
