/**
 * Versand der Mitteilungen aufs Handy (`/api/cron/push-dispatch`, jede Minute).
 *
 * Ein Lauf:
 *  1. legt fällige Plan-Erinnerungen als Zeilen in `notifications` an
 *     (einmal je Plan und Zeitpunkt, Sperre über `notification_deliveries`),
 *  2. nimmt neue Mitteilungen der letzten 24 Stunden von Nutzern mit Gerät
 *     und entscheidet je Zeile (`rules.ts`): senden, zurückstellen
 *     (Ruhezeit 22 bis 6 Uhr) oder überspringen,
 *  3. schickt Fälliges über den Expo-Push-Dienst (bis 100 je Aufruf),
 *  4. holt nach 15 Minuten die Quittungen; Geräte, die Expo als
 *     `DeviceNotRegistered` meldet, werden abgeschaltet.
 *
 * iOS-Geräte werden angenommen, aber erst beliefert, wenn `PUSH_IOS=on`
 * gesetzt ist (APNs-Schlüssel kommt mit dem App-Store-Start).
 */
import type { SupabaseClient } from '@supabase/supabase-js';
import { fetchAllRows } from '@/lib/db/fetch-all';
import { SITE_COUNTRY } from '@/lib/site-country';
import { toViennaDate } from '@/lib/utils/event-time';
import {
  DEFAULT_PUSH_PREFS,
  MAX_AGE_HOURS,
  decide,
  dueReminders,
  messagesFor,
  type ExpoMessage,
  type NotificationRow,
  type PlanForReminder,
  type PushChannel,
  type PushPrefs,
} from './rules';

const EXPO_SEND = 'https://exp.host/--/api/v2/push/send';
const EXPO_RECEIPTS = 'https://exp.host/--/api/v2/push/getReceipts';
const EXPO_BATCH = 100;
const IN_CHUNK = 200;
const RECEIPT_DELAY_MS = 15 * 60_000;
const NOTIFICATION_COLUMNS = 'id, user_id, type, title, body, event_id, group_id, from_user_id, action_url, read, created_at';

export interface DispatchOptions {
  now?: Date;
  iosEnabled?: boolean;
  /** EXPO_ACCESS_TOKEN, nur nötig mit „Enhanced Security" im Expo-Konto. */
  accessToken?: string | null;
  fetchFn?: typeof fetch;
}

export interface DispatchStats {
  planReminders: number;
  sent: number;
  deferred: number;
  skipped: number;
  failed: number;
  receiptsChecked: number;
  devicesDisabled: number;
}

interface Ticket {
  token: string;
  id: string | null;
  status: 'ok' | 'error';
  error?: string;
}

const chunks = <T,>(list: T[], size: number) =>
  Array.from({ length: Math.ceil(list.length / size) }, (_, i) => list.slice(i * size, i * size + size));

async function must<T extends { error: { message: string } | null }>(what: string, p: PromiseLike<T>): Promise<T> {
  const r = await p;
  if (r.error) throw new Error(`${what}: ${r.error.message}`);
  return r;
}

// ── 1. Plan-Erinnerungen ────────────────────────────────────────────────

type PlanRow = Omit<PlanForReminder, 'first_start' | 'first_title'> & {
  items: Array<{ event: { title: string | null; start_date: string | null } | Array<{ title: string | null; start_date: string | null }> | null }> | null;
};

export function planForReminder(row: PlanRow): PlanForReminder {
  const events = (row.items ?? [])
    .map(i => (Array.isArray(i.event) ? i.event[0] : i.event))
    .filter((e): e is { title: string | null; start_date: string | null } => !!e?.start_date)
    .sort((a, b) => Date.parse(a.start_date!) - Date.parse(b.start_date!));
  return {
    id: row.id,
    user_id: row.user_id,
    name: row.name,
    plan_date: row.plan_date,
    reminder_7d: row.reminder_7d,
    reminder_1d: row.reminder_1d,
    reminder_3h: row.reminder_3h,
    first_start: events[0]?.start_date ?? null,
    first_title: events[0]?.title ?? null,
  };
}

async function createPlanReminders(admin: SupabaseClient, now: Date): Promise<number> {
  const today = toViennaDate(now);
  const until = toViennaDate(new Date(now.getTime() + 8 * 86_400_000));
  const { data } = await must(
    'Pläne',
    admin
      .from('plans')
      .select('id, user_id, name, plan_date, reminder_7d, reminder_1d, reminder_3h, items:plan_items(event:events(title, start_date))')
      .gte('plan_date', today)
      .lte('plan_date', until)
      .or('reminder_7d.eq.true,reminder_1d.eq.true,reminder_3h.eq.true')
      // Events anderer Länder bleiben leer (Einbettung ohne !inner).
      .eq('items.event.country', SITE_COUNTRY)
      .limit(1000),
  );
  let created = 0;
  for (const row of (data ?? []) as unknown as PlanRow[]) {
    for (const r of dueReminders(planForReminder(row), now)) {
      // Sperre zuerst: ein zweiter Lauf findet die Zeile und lässt es.
      const { data: locked, error } = await admin
        .from('notification_deliveries')
        .upsert(
          { user_id: r.userId, trigger_type: 'plan_reminder', entity_key: `${r.planId}:${r.key}`, channel: 'push', time_bucket: row.plan_date },
          { onConflict: 'user_id,trigger_type,entity_key,channel,time_bucket', ignoreDuplicates: true },
        )
        .select('id');
      if (error) throw new Error(`Erinnerung sperren: ${error.message}`);
      if (!locked || locked.length === 0) continue;
      const { error: insertError } = await admin.from('notifications').insert({
        user_id: r.userId,
        type: `plan_reminder_${r.key}`,
        title: r.title,
        body: r.body,
        action_url: `/plan/${r.planId}`,
        read: false,
      });
      if (insertError) {
        // Sperre wieder lösen, damit der nächste Lauf es noch einmal versucht;
        // eine kaputte Erinnerung hält den Versand der übrigen nicht auf.
        console.error(`[push] Plan-Erinnerung ${r.planId}:${r.key}:`, insertError.message);
        await admin.from('notification_deliveries').delete().in('id', (locked as Array<{ id: string }>).map(l => l.id));
        continue;
      }
      created++;
    }
  }
  return created;
}

// ── 2. bis 4. Versand ───────────────────────────────────────────────────

export async function runPushDispatch(admin: SupabaseClient, opts: DispatchOptions = {}): Promise<DispatchStats> {
  const now = opts.now ?? new Date();
  const fetchFn = opts.fetchFn ?? fetch;
  const stats: DispatchStats = { planReminders: 0, sent: 0, deferred: 0, skipped: 0, failed: 0, receiptsChecked: 0, devicesDisabled: 0 };

  stats.planReminders = await createPlanReminders(admin, now);

  // Mehr als 1000 Zeilen kappt PostgREST still: seitenweise lesen.
  const deviceRows = await fetchAllRows<{ user_id: string; token: string; platform: string }>(
    (from, to) => admin.from('push_devices').select('user_id, token, platform').is('disabled_at', null).order('id').range(from, to),
    { label: 'Geräte' },
  );
  const tokensByUser = new Map<string, string[]>();
  for (const d of deviceRows) {
    if (d.platform === 'ios' && !opts.iosEnabled) continue;
    tokensByUser.set(d.user_id, [...(tokensByUser.get(d.user_id) ?? []), d.token]);
  }
  const users = [...tokensByUser.keys()];

  const prefs = new Map<string, PushPrefs>();
  const fresh: NotificationRow[] = [];
  const since = new Date(now.getTime() - MAX_AGE_HOURS * 3_600_000).toISOString();
  for (const part of chunks(users, IN_CHUNK)) {
    const [notes, prefRows] = await Promise.all([
      must('Mitteilungen', admin.from('notifications').select(NOTIFICATION_COLUMNS).in('user_id', part).gte('created_at', since).order('created_at').limit(1000)),
      must('Einstellungen', admin.from('notification_preferences').select('user_id, channel_push, social_enabled').in('user_id', part)),
    ]);
    fresh.push(...((notes.data ?? []) as NotificationRow[]));
    for (const p of (prefRows.data ?? []) as Array<PushPrefs & { user_id: string }>) prefs.set(p.user_id, p);
  }

  // Schon behandelt? (eine Lieferung je Mitteilung)
  const known = new Set<string>();
  for (const part of chunks(fresh.map(n => n.id), IN_CHUNK)) {
    const { data } = await must('Lieferungen', admin.from('push_deliveries').select('notification_id').in('notification_id', part));
    for (const d of (data ?? []) as Array<{ notification_id: string }>) known.add(d.notification_id);
  }

  // Zurückgestellte, die jetzt fällig sind
  const { data: dueRows } = await must(
    'Fällige',
    admin.from('push_deliveries').select('notification_id').eq('status', 'deferred').lte('send_after', now.toISOString()).limit(1000),
  );
  const dueIds = ((dueRows ?? []) as Array<{ notification_id: string }>).map(r => r.notification_id);
  const due: NotificationRow[] = [];
  for (const part of chunks(dueIds, IN_CHUNK)) {
    const { data } = await must('Fällige Mitteilungen', admin.from('notifications').select(NOTIFICATION_COLUMNS).in('id', part));
    due.push(...((data ?? []) as NotificationRow[]));
  }
  for (const n of due) {
    if (!prefs.has(n.user_id)) {
      const { data } = await admin.from('notification_preferences').select('user_id, channel_push, social_enabled').eq('user_id', n.user_id).maybeSingle();
      if (data) prefs.set(n.user_id, data as PushPrefs);
    }
  }

  const toSend: Array<{ n: NotificationRow; channel: PushChannel }> = [];
  const rows: Array<Record<string, unknown>> = [];
  for (const n of [...fresh.filter(n => !known.has(n.id)), ...due]) {
    const decision = decide(n, prefs.get(n.user_id) ?? DEFAULT_PUSH_PREFS, now);
    const isDue = dueIds.includes(n.id);
    if (decision.action === 'skip' || !tokensByUser.has(n.user_id)) {
      rows.push({ notification_id: n.id, user_id: n.user_id, status: 'skipped', reason: decision.action === 'skip' ? decision.reason : 'no_device', channel: decision.channel });
      stats.skipped++;
    } else if (decision.action === 'defer' && !isDue) {
      rows.push({ notification_id: n.id, user_id: n.user_id, status: 'deferred', reason: 'quiet_hours', channel: decision.channel, send_after: decision.sendAfter.toISOString() });
      stats.deferred++;
    } else {
      toSend.push({ n, channel: decision.channel });
    }
  }

  // Badge: ungelesene je Nutzer
  const badge = new Map<string, number>();
  for (const userId of new Set(toSend.map(s => s.n.user_id))) {
    const { count } = await admin.from('notifications').select('id', { count: 'exact', head: true }).eq('user_id', userId).eq('read', false);
    badge.set(userId, count ?? 0);
  }

  const messages: Array<{ msg: ExpoMessage; notificationId: string }> = [];
  for (const { n, channel } of toSend) {
    for (const msg of messagesFor(n, tokensByUser.get(n.user_id) ?? [], badge.get(n.user_id) ?? 0, channel)) {
      messages.push({ msg, notificationId: n.id });
    }
  }
  const tickets = new Map<string, Ticket[]>();
  const deadTokens = new Set<string>();
  for (const batch of chunks(messages, EXPO_BATCH)) {
    let data: Array<{ status: 'ok' | 'error'; id?: string; message?: string; details?: { error?: string } }> = [];
    try {
      const res = await fetchFn(EXPO_SEND, {
        method: 'POST',
        headers: {
          accept: 'application/json',
          'content-type': 'application/json',
          ...(opts.accessToken ? { authorization: `Bearer ${opts.accessToken}` } : {}),
        },
        body: JSON.stringify(batch.map(b => b.msg)),
      });
      const body = (await res.json().catch(() => ({}))) as { data?: typeof data; errors?: Array<{ message?: string }> };
      if (!res.ok || !Array.isArray(body.data)) throw new Error(body.errors?.[0]?.message ?? `HTTP ${res.status}`);
      data = body.data;
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      console.error('[push] Expo-Versand:', message);
      data = batch.map(() => ({ status: 'error' as const, message, details: { error: 'RequestFailed' } }));
    }
    batch.forEach((b, i) => {
      const t = data[i] ?? { status: 'error', message: 'keine Antwort' };
      const ticket: Ticket = { token: b.msg.to, id: t.id ?? null, status: t.status, ...(t.status === 'error' ? { error: t.details?.error ?? t.message } : {}) };
      if (ticket.error === 'DeviceNotRegistered') deadTokens.add(b.msg.to);
      tickets.set(b.notificationId, [...(tickets.get(b.notificationId) ?? []), ticket]);
    });
  }
  for (const { n, channel } of toSend) {
    const list = tickets.get(n.id) ?? [];
    const ok = list.some(t => t.status === 'ok');
    rows.push({
      notification_id: n.id,
      user_id: n.user_id,
      status: ok ? 'sent' : 'failed',
      reason: ok ? null : list[0]?.error ?? 'no_ticket',
      channel,
      tickets: list,
      attempts: 1,
      sent_at: ok ? now.toISOString() : null,
    });
    if (ok) stats.sent++;
    else stats.failed++;
  }
  for (const part of chunks(rows, 500)) {
    await must('Lieferungen schreiben', admin.from('push_deliveries').upsert(part, { onConflict: 'notification_id' }));
  }

  // Quittungen
  const { data: sentRows } = await must(
    'Quittungen',
    admin
      .from('push_deliveries')
      .select('notification_id, tickets')
      .eq('status', 'sent')
      .is('receipts_checked_at', null)
      .lte('sent_at', new Date(now.getTime() - RECEIPT_DELAY_MS).toISOString())
      .limit(300),
  );
  const ticketToken = new Map<string, string>();
  const checked: string[] = [];
  for (const r of (sentRows ?? []) as Array<{ notification_id: string; tickets: Ticket[] }>) {
    checked.push(r.notification_id);
    for (const t of r.tickets ?? []) if (t.id) ticketToken.set(t.id, t.token);
  }
  for (const ids of chunks([...ticketToken.keys()], 1000)) {
    try {
      const res = await fetchFn(EXPO_RECEIPTS, {
        method: 'POST',
        headers: {
          accept: 'application/json',
          'content-type': 'application/json',
          ...(opts.accessToken ? { authorization: `Bearer ${opts.accessToken}` } : {}),
        },
        body: JSON.stringify({ ids }),
      });
      const body = (await res.json().catch(() => ({}))) as { data?: Record<string, { status: string; details?: { error?: string } }> };
      for (const [id, receipt] of Object.entries(body.data ?? {})) {
        if (receipt.details?.error === 'DeviceNotRegistered') deadTokens.add(ticketToken.get(id)!);
      }
    } catch (err) {
      console.error('[push] Quittungen:', err instanceof Error ? err.message : err);
      checked.length = 0; // nächster Lauf versucht es noch einmal
    }
  }
  for (const part of chunks(checked, IN_CHUNK)) {
    await must('Quittungen vermerken', admin.from('push_deliveries').update({ receipts_checked_at: now.toISOString() }).in('notification_id', part));
  }
  stats.receiptsChecked = checked.length;

  for (const part of chunks([...deadTokens].filter(Boolean), IN_CHUNK)) {
    await must('Geräte abschalten', admin.from('push_devices').update({ disabled_at: now.toISOString() }).in('token', part));
  }
  stats.devicesDisabled = deadTokens.size;
  return stats;
}
