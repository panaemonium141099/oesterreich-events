/**
 * Regeln für Mitteilungen aufs Handy (Expo-Push). Pur und getestet;
 * Versand in `dispatch.ts`, Vertrag in docs/app-api-push.md.
 *
 * - Jede Mitteilung gehört zu genau einer Zeile in `notifications`.
 * - Android-Kanal je Art: `plan`, `erinnerung`, `kuenstler`, `sozial`.
 * - Ruhezeit 22 bis 6 Uhr (Wiener Zeit, Entscheidung des Betreibers
 *   30.11.2026): dann geht nur der Plan raus, alles andere kommt um 6 Uhr.
 * - `target` sagt der App, welche Stelle sie öffnet; dasselbe hängt an den
 *   Zeilen von GET /api/app/v1/me/notifications.
 */
import { addViennaDays, hasKnownStartTime, toViennaDate, viennaFields, viennaOffsetMinutes } from '@/lib/utils/event-time';

export const QUIET_FROM_HOUR = 22;
export const QUIET_UNTIL_HOUR = 6;

export type PushChannel = 'plan' | 'erinnerung' | 'kuenstler' | 'sozial';

export function channelOf(type: string): PushChannel {
  if (type.startsWith('plan_reminder')) return 'plan';
  if (type.startsWith('saved_event_reminder') || type.startsWith('event_reminder')) return 'erinnerung';
  if (type === 'spotify_match' || type.startsWith('artist')) return 'kuenstler';
  return 'sozial';
}

/** Instant von `hour`:00 Wiener Zeit am Kalendertag `day`. */
export function viennaAt(day: string, hour: number): Date {
  const [y, m, d] = day.split('-').map(Number);
  const guess = Date.UTC(y, m - 1, d, hour);
  let t = guess - viennaOffsetMinutes(new Date(guess)) * 60_000;
  t = guess - viennaOffsetMinutes(new Date(t)) * 60_000;
  return new Date(t);
}

export function inQuietHours(now: Date): boolean {
  const { hour } = viennaFields(now);
  return hour >= QUIET_FROM_HOUR || hour < QUIET_UNTIL_HOUR;
}

/** Wann darf die Mitteilung raus? Plan sofort, sonst nach der Ruhezeit. */
export function sendAfter(now: Date, channel: PushChannel): Date {
  if (channel === 'plan' || !inQuietHours(now)) return now;
  const today = toViennaDate(now);
  const day = viennaFields(now).hour >= QUIET_FROM_HOUR ? addViennaDays(today, 1) : today;
  return viennaAt(day, QUIET_UNTIL_HOUR);
}

// ── Ziel ────────────────────────────────────────────────────────────────

export type TargetKind = 'event' | 'plan' | 'artist' | 'group' | 'chat' | 'friends' | 'feed_post' | 'memory';

export interface PushTarget {
  kind: TargetKind;
  /** ID bzw. Slug (Künstler); null bei `friends`. */
  id: string | null;
  /** Pfad auf der Website (Fallback und zum Teilen). */
  path: string | null;
}

export interface NotificationRow {
  id: string;
  user_id: string;
  type: string;
  title: string | null;
  body: string | null;
  event_id: string | null;
  group_id: string | null;
  from_user_id: string | null;
  action_url: string | null;
  read: boolean;
  created_at: string;
}

const UUID = '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}';
const PATTERNS: Array<[RegExp, TargetKind]> = [
  [new RegExp(`^/(?:[a-z]{2}/)?groups/(${UUID})`, 'i'), 'group'],
  [new RegExp(`^/(?:[a-z]{2}/)?(?:plans?|planer)/(${UUID})`, 'i'), 'plan'],
  [new RegExp(`^/(?:[a-z]{2}/)?memories/(${UUID})`, 'i'), 'memory'],
  [new RegExp(`^/(?:[a-z]{2}/)?feed/(${UUID})`, 'i'), 'feed_post'],
  [new RegExp(`^/(?:[a-z]{2}/)?(?:messages|chat|nachrichten)/(${UUID})`, 'i'), 'chat'],
  [/^\/(?:[a-z]{2}\/)?(?:kuenstler|artists)\/([a-z0-9-]+)/i, 'artist'],
];

/**
 * Ziel einer Mitteilung: aus den Spalten (Event, Gruppe, Absender) und dem
 * Pfad (`action_url`). Ohne erkennbares Ziel null; die App zeigt dann nur
 * die Glocke.
 */
export function targetOf(n: Pick<NotificationRow, 'type' | 'event_id' | 'group_id' | 'from_user_id' | 'action_url'>): PushTarget | null {
  const path = n.action_url?.startsWith('/') ? n.action_url : null;
  if (n.type === 'friend_request' || n.type === 'friend_accepted' || /^\/(?:[a-z]{2}\/)?friends\b/.test(path ?? '')) {
    return { kind: 'friends', id: null, path };
  }
  if ((n.type === 'dm' || n.type === 'direct_message' || n.type === 'message') && n.from_user_id) {
    return { kind: 'chat', id: n.from_user_id, path };
  }
  if (path) {
    for (const [re, kind] of PATTERNS) {
      const m = re.exec(path);
      if (m) return { kind, id: kind === 'artist' ? m[1] : m[1].toLowerCase(), path };
    }
  }
  if (n.event_id) return { kind: 'event', id: n.event_id, path };
  if (n.group_id) return { kind: 'group', id: n.group_id, path };
  if (path && /^\/(?:[a-z]{2}\/)?events\//.test(path)) return { kind: 'event', id: null, path };
  return null;
}

// ── Entscheidung je Mitteilung ──────────────────────────────────────────

export interface PushPrefs {
  channel_push: boolean;
  social_enabled: boolean;
}

export const DEFAULT_PUSH_PREFS: PushPrefs = { channel_push: true, social_enabled: true };

export type PushDecision =
  | { action: 'skip'; reason: string; channel: PushChannel }
  | { action: 'send' | 'defer'; channel: PushChannel; sendAfter: Date };

/** Mitteilungen, die älter sind, gehen nicht mehr aufs Handy (z. B. nach einem Ausfall). */
export const MAX_AGE_HOURS = 24;

export function decide(n: NotificationRow, prefs: PushPrefs, now: Date): PushDecision {
  const channel = channelOf(n.type);
  if (!prefs.channel_push) return { action: 'skip', reason: 'push_off', channel };
  if (channel === 'sozial' && !prefs.social_enabled) return { action: 'skip', reason: 'social_off', channel };
  if (n.read) return { action: 'skip', reason: 'already_read', channel };
  if (now.getTime() - Date.parse(n.created_at) > MAX_AGE_HOURS * 3_600_000) {
    return { action: 'skip', reason: 'too_old', channel };
  }
  const after = sendAfter(now, channel);
  return { action: after.getTime() > now.getTime() ? 'defer' : 'send', channel, sendAfter: after };
}

// ── Nachrichten an Expo ─────────────────────────────────────────────────

export interface ExpoMessage {
  to: string;
  title: string;
  body: string;
  channelId: PushChannel;
  badge: number;
  sound: 'default';
  priority: 'high' | 'normal';
  data: { notificationId: string; target: PushTarget | null };
}

const clip = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1).trimEnd()}…` : s);

export function messagesFor(n: NotificationRow, tokens: string[], badge: number, channel: PushChannel): ExpoMessage[] {
  const title = clip((n.title ?? '').trim() || 'LassTreffen', 120);
  const body = clip((n.body ?? '').trim(), 240);
  return tokens.map(to => ({
    to,
    title,
    body,
    channelId: channel,
    badge,
    sound: 'default',
    priority: channel === 'plan' || channel === 'sozial' ? 'high' : 'normal',
    data: { notificationId: n.id, target: targetOf(n) },
  }));
}

// ── Plan-Erinnerungen ───────────────────────────────────────────────────

export interface PlanForReminder {
  id: string;
  user_id: string;
  name: string | null;
  plan_date: string;
  reminder_7d: boolean;
  reminder_1d: boolean;
  reminder_3h: boolean;
  /** Frühester Beginn eines Events im Plan (ISO), null ohne bekannte Uhrzeit. */
  first_start: string | null;
  /** Titel des ersten Events, für den Text. */
  first_title: string | null;
}

export interface DueReminder {
  planId: string;
  userId: string;
  key: '7d' | '1d' | '3h';
  at: Date;
  title: string;
  body: string;
}

/** Ab so lange nach dem Zeitpunkt wird eine verpasste Erinnerung nicht mehr geschickt. */
export const REMINDER_GRACE_MS = 2 * 3_600_000;

/**
 * Alle Erinnerungen eines Plans mit Zeitpunkt und Text, früheste zuerst:
 * 7 Tage vorher um 10 Uhr, am Vortag um 18 Uhr, 3 Stunden vor dem ersten
 * Event (ohne Uhrzeit am Plantag um 9 Uhr). Einzige Quelle der Zeiten: der
 * Versand (`dueReminders`), die App-API und die Plan-Seite lesen hier ab.
 */
export function planReminderSchedule(p: PlanForReminder): DueReminder[] {
  const name = (p.first_title ?? p.name ?? 'dein Plan').trim();
  const start = p.first_start ? new Date(p.first_start) : null;
  // Platzhalter-Uhrzeiten (Mitternacht UTC bzw. Wien) sind keine Uhrzeit.
  const hasTime = start != null && !Number.isNaN(start.getTime()) && toViennaDate(start) === p.plan_date
    && hasKnownStartTime({ start_date: p.first_start! });
  const time = hasTime ? `${String(viennaFields(start!).hour).padStart(2, '0')}:${String(viennaFields(start!).minute).padStart(2, '0')}` : null;
  const all: DueReminder[] = [];
  if (p.reminder_7d) {
    all.push({ planId: p.id, userId: p.user_id, key: '7d', at: viennaAt(addViennaDays(p.plan_date, -7), 10), title: `In einer Woche: ${name}`, body: 'Tickets, Anreise und Unterkunft schon geklärt?' });
  }
  if (p.reminder_1d) {
    all.push({ planId: p.id, userId: p.user_id, key: '1d', at: viennaAt(addViennaDays(p.plan_date, -1), 18), title: `Morgen: ${name}`, body: time ? `Los geht's um ${time}.` : 'Morgen ist es so weit.' });
  }
  if (p.reminder_3h) {
    const at = hasTime ? new Date(start!.getTime() - 3 * 3_600_000) : viennaAt(p.plan_date, 9);
    all.push({ planId: p.id, userId: p.user_id, key: '3h', at, title: hasTime ? `In 3 Stunden: ${name}` : `Heute: ${name}`, body: time ? `Beginn um ${time}.` : 'Heute ist es so weit.' });
  }
  return all.sort((a, b) => a.at.getTime() - b.at.getTime());
}

/** Fällig heißt: Zeitpunkt erreicht und höchstens zwei Stunden vorbei. */
export function dueReminders(p: PlanForReminder, now: Date): DueReminder[] {
  return planReminderSchedule(p).filter(r => r.at.getTime() <= now.getTime() && now.getTime() - r.at.getTime() <= REMINDER_GRACE_MS);
}

/**
 * Frühestes Event eines Plans (wie der Versand es nimmt): unter den Events
 * mit echter Uhrzeit das früheste, sonst das früheste überhaupt. Mitternacht
 * als Platzhalter (`hasKnownStartTime`) liegt sonst vor jedem Abendtermin.
 */
export function earliestPlanEvent<T extends { title: string | null; start_date: string | null }>(events: T[]): T | null {
  const dated = events.filter(e => e.start_date && !Number.isNaN(Date.parse(e.start_date)));
  const timed = dated.filter(e => hasKnownStartTime({ start_date: e.start_date! }));
  return [...(timed.length > 0 ? timed : dated)]
    .sort((a, b) => Date.parse(a.start_date!) - Date.parse(b.start_date!))[0] ?? null;
}

/**
 * Ziel des Countdowns eines Plans (App und Website): Beginn des frühesten
 * Events mit echter Uhrzeit, sonst 19 Uhr Wiener Zeit am Plantag.
 * Mitternacht als Platzhalter ist kein Beginn: der Countdown zeigte sonst
 * ab etwa 1 Uhr „Live“.
 */
export function planCountdownTarget(
  planDate: string,
  events: Array<{ title: string | null; start_date: string | null }>,
): Date {
  const first = earliestPlanEvent(events);
  return first?.start_date && hasKnownStartTime({ start_date: first.start_date })
    ? new Date(first.start_date)
    : viennaAt(planDate, 19);
}
