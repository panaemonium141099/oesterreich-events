import { describe, expect, it } from 'vitest';
import {
  channelOf,
  decide,
  dueReminders,
  inQuietHours,
  messagesFor,
  sendAfter,
  targetOf,
  viennaAt,
  type NotificationRow,
  type PlanForReminder,
} from '@/lib/push/rules';
import { planForReminder } from '@/lib/push/dispatch';

const EVENT = '0b6e1c2a-1111-4000-8000-000000000001';
const GROUP = '0b6e1c2a-2222-4000-8000-000000000002';

function note(over: Partial<NotificationRow> = {}): NotificationRow {
  return {
    id: 'n1',
    user_id: 'u1',
    type: 'group_message',
    title: 'Anna',
    body: 'Bin dabei',
    event_id: null,
    group_id: null,
    from_user_id: null,
    action_url: null,
    read: false,
    created_at: '2026-11-05T10:00:00Z',
    ...over,
  };
}

describe('Kanal', () => {
  it('ordnet Arten den Android-Kanälen zu', () => {
    expect(channelOf('plan_reminder_3h')).toBe('plan');
    expect(channelOf('saved_event_reminder_1d')).toBe('erinnerung');
    expect(channelOf('spotify_match')).toBe('kuenstler');
    expect(channelOf('friend_request')).toBe('sozial');
    expect(channelOf('irgendwas_neues')).toBe('sozial');
  });
});

describe('Ruhezeit 22 bis 6 Uhr (Wien)', () => {
  it('erkennt die Ruhezeit in Wiener Zeit, nicht UTC', () => {
    expect(inQuietHours(new Date('2026-11-05T20:59:00Z'))).toBe(false); // 21:59 Wien
    expect(inQuietHours(new Date('2026-11-05T21:00:00Z'))).toBe(true); // 22:00 Wien
    expect(inQuietHours(new Date('2026-11-06T04:59:00Z'))).toBe(true); // 05:59 Wien
    expect(inQuietHours(new Date('2026-11-06T05:00:00Z'))).toBe(false); // 06:00 Wien
  });

  it('verschiebt auf 6 Uhr, vor und nach Mitternacht', () => {
    expect(sendAfter(new Date('2026-11-05T22:30:00Z'), 'sozial').toISOString()).toBe('2026-11-06T05:00:00.000Z');
    expect(sendAfter(new Date('2026-11-06T01:00:00Z'), 'erinnerung').toISOString()).toBe('2026-11-06T05:00:00.000Z');
  });

  it('der Plan geht auch nachts raus', () => {
    const night = new Date('2026-11-05T23:00:00Z');
    expect(sendAfter(night, 'plan')).toEqual(night);
  });

  it('6 Uhr stimmt auch in der Sommerzeit', () => {
    expect(viennaAt('2026-07-01', 6).toISOString()).toBe('2026-07-01T04:00:00.000Z');
    expect(sendAfter(new Date('2026-07-01T21:00:00Z'), 'sozial').toISOString()).toBe('2026-07-02T04:00:00.000Z');
  });
});

describe('decide', () => {
  const now = new Date('2026-11-05T12:00:00Z');
  const prefs = { channel_push: true, social_enabled: true };

  it('tagsüber senden, nachts zurückstellen', () => {
    expect(decide(note(), prefs, now)).toMatchObject({ action: 'send', channel: 'sozial' });
    expect(decide(note({ created_at: '2026-11-05T21:30:00Z' }), prefs, new Date('2026-11-05T21:31:00Z'))).toMatchObject({ action: 'defer' });
  });

  it('überspringt ausgeschaltet, Soziales aus, gelesen und zu alt', () => {
    expect(decide(note(), { ...prefs, channel_push: false }, now)).toMatchObject({ action: 'skip', reason: 'push_off' });
    expect(decide(note(), { ...prefs, social_enabled: false }, now)).toMatchObject({ action: 'skip', reason: 'social_off' });
    expect(decide(note({ type: 'spotify_match' }), { ...prefs, social_enabled: false }, now)).toMatchObject({ action: 'send' });
    expect(decide(note({ read: true }), prefs, now)).toMatchObject({ action: 'skip', reason: 'already_read' });
    expect(decide(note({ created_at: '2026-11-03T10:00:00Z' }), prefs, now)).toMatchObject({ action: 'skip', reason: 'too_old' });
  });
});

describe('targetOf', () => {
  it('liest Ziele aus Spalten und Pfad', () => {
    expect(targetOf(note({ action_url: `/groups/${GROUP}` }))).toEqual({ kind: 'group', id: GROUP, path: `/groups/${GROUP}` });
    expect(targetOf(note({ action_url: `/plan/${GROUP}` }))).toMatchObject({ kind: 'plan', id: GROUP });
    expect(targetOf(note({ type: 'friend_request', action_url: '/friends' }))).toMatchObject({ kind: 'friends', id: null });
    expect(targetOf(note({ type: 'spotify_match', event_id: EVENT, action_url: '/events/1010-wien/2026-12-01/x' }))).toMatchObject({ kind: 'event', id: EVENT });
    expect(targetOf(note({ action_url: '/kuenstler/bilderbuch' }))).toMatchObject({ kind: 'artist', id: 'bilderbuch' });
    expect(targetOf(note({ action_url: `/en/feed/${EVENT}` }))).toMatchObject({ kind: 'feed_post', id: EVENT });
    expect(targetOf(note({ action_url: '/map' }))).toBeNull();
  });
});

describe('messagesFor', () => {
  it('eine Nachricht je Gerät, mit Kanal, Badge und Ziel', () => {
    const msgs = messagesFor(note({ action_url: `/groups/${GROUP}` }), ['ExponentPushToken[aaaaaaaaaaaa]', 'ExponentPushToken[bbbbbbbbbbbb]'], 3, 'sozial');
    expect(msgs).toHaveLength(2);
    expect(msgs[0]).toMatchObject({
      to: 'ExponentPushToken[aaaaaaaaaaaa]',
      title: 'Anna',
      body: 'Bin dabei',
      channelId: 'sozial',
      badge: 3,
      data: { notificationId: 'n1', target: { kind: 'group', id: GROUP } },
    });
  });
});

describe('Plan-Erinnerungen', () => {
  const plan: PlanForReminder = {
    id: 'p1',
    user_id: 'u1',
    name: 'Samstag',
    plan_date: '2026-11-14',
    reminder_7d: true,
    reminder_1d: true,
    reminder_3h: true,
    first_start: '2026-11-14T19:00:00Z', // 20:00 Wien
    first_title: 'Seiler und Speer',
  };

  it('7 Tage vorher um 10 Uhr', () => {
    expect(dueReminders(plan, new Date('2026-11-07T09:05:00Z'))).toEqual([
      expect.objectContaining({ key: '7d', title: 'In einer Woche: Seiler und Speer' }),
    ]);
  });

  it('am Vortag um 18 Uhr mit Uhrzeit', () => {
    expect(dueReminders(plan, new Date('2026-11-13T17:00:00Z'))).toEqual([
      expect.objectContaining({ key: '1d', title: 'Morgen: Seiler und Speer', body: "Los geht's um 20:00." }),
    ]);
  });

  it('3 Stunden vor dem ersten Event, nicht vorher und nicht viel später', () => {
    expect(dueReminders(plan, new Date('2026-11-14T15:59:00Z'))).toEqual([]);
    expect(dueReminders(plan, new Date('2026-11-14T16:00:00Z'))).toEqual([
      expect.objectContaining({ key: '3h', title: 'In 3 Stunden: Seiler und Speer', body: 'Beginn um 20:00.' }),
    ]);
    expect(dueReminders(plan, new Date('2026-11-14T18:30:00Z'))).toEqual([]);
  });

  it('ohne Uhrzeit am Plantag um 9 Uhr', () => {
    expect(dueReminders({ ...plan, first_start: null, first_title: null }, new Date('2026-11-14T08:10:00Z'))).toEqual([
      expect.objectContaining({ key: '3h', title: 'Heute: Samstag' }),
    ]);
  });

  it('nimmt das früheste Event des Plans', () => {
    const p = planForReminder({
      id: 'p1', user_id: 'u1', name: 'X', plan_date: '2026-11-14', reminder_7d: false, reminder_1d: false, reminder_3h: true,
      items: [
        { event: { title: 'Spät', start_date: '2026-11-14T21:00:00Z' } },
        { event: [{ title: 'Früh', start_date: '2026-11-14T17:00:00Z' }] },
        { event: null },
      ],
    });
    expect(p).toMatchObject({ first_title: 'Früh', first_start: '2026-11-14T17:00:00Z' });
  });
});
