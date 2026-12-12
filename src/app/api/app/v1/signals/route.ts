/**
 * POST /api/app/v1/signals — Verhaltenssignale der App, stapelweise.
 *
 * Body: `{ deviceId?: string, events: [{ type, eventId | eventIds, section?, seconds?, at? }] }`
 * (Regeln und Typen in `src/lib/app-api/signals.ts`). Mit
 * `Authorization: Bearer <Zugangstoken>` gehören die Signale dem Nutzer,
 * sonst der Gerätekennung. `event_hide` eines angemeldeten Nutzers wirkt
 * zusätzlich sofort als Feedback „less" auf den nächsten Feed.
 *
 * Gespeichert wird nur mit Zustimmung zum Tracking: `consent: true` im Body
 * und, bei Anmeldung, kein Nein im Konto (`user_preferences.tracking_consent`).
 * Sonst Antwort 202 `{ accepted: 0, stored: false }`; „Weniger davon" wirkt
 * trotzdem.
 *
 * Antwort 202 `{ accepted, skipped, stored }`. Gespeichert wird wie bei
 * `/api/analytics` (IP nur als Hash, Land der Seite); Rate-Limit je Nutzer,
 * Gerät oder IP.
 */
import { NextRequest, NextResponse } from 'next/server';
import { createHash } from 'node:crypto';
import { writeFeedback } from '@/lib/app-api/feedback';
import { parseSignals } from '@/lib/app-api/signals';
import { checkRateLimit, getClientIp } from '@/lib/rate-limit';
import { visitorCountry } from '@/lib/analytics/visitor-country';
import { SITE_COUNTRY } from '@/lib/site-country';
import { createServerSupabaseClient } from '@/lib/supabase/server';

export const dynamic = 'force-dynamic';

/** Stapel je Minute und Absender. Die App schickt etwa alle 30 s einen. */
const BATCHES_PER_MINUTE = 30;

export async function POST(request: NextRequest) {
  const parsed = parseSignals(await request.json().catch(() => null));
  if ('error' in parsed) return NextResponse.json({ error: parsed.error }, { status: 400 });

  const supabase = await createServerSupabaseClient();
  const { data: { user } } = await supabase.auth.getUser();

  const ip = getClientIp(request.headers);
  const sender = user ? `u:${user.id}` : parsed.deviceId ? `d:${parsed.deviceId}` : `ip:${ip}`;
  if (!checkRateLimit(`app-signals:${sender}`, BATCHES_PER_MINUTE, 60_000).ok) {
    return NextResponse.json({ error: 'Zu viele Signale, bitte später erneut senden.' }, { status: 429, headers: { 'Retry-After': '60' } });
  }
  if (parsed.rows.length === 0) return NextResponse.json({ accepted: 0, skipped: parsed.skipped, stored: false }, { status: 202 });

  // „Weniger davon" ist eine bewusste Aktion, kein Tracking: wirkt immer.
  if (user && parsed.hiddenEventIds.length > 0) {
    const result = await writeFeedback(supabase, user.id, parsed.hiddenEventIds, 'less');
    if (result.error) console.error('[app-api] signals hide → feedback:', result.error);
  }

  let consent = parsed.consent;
  if (consent && user) {
    const { data: prefs } = await supabase.from('user_preferences').select('tracking_consent').eq('user_id', user.id).maybeSingle();
    if ((prefs as { tracking_consent: boolean | null } | null)?.tracking_consent === false) consent = false;
  }
  if (!consent) {
    return NextResponse.json({ accepted: 0, skipped: parsed.skipped, stored: false }, { status: 202 });
  }

  const ipHash = createHash('sha256').update(ip + '_analytics_salt').digest('hex').slice(0, 16);
  const userAgent = request.headers.get('user-agent');
  const country = visitorCountry(request.headers);
  const { error } = await supabase.from('analytics_events').insert(
    parsed.rows.map(row => ({
      user_id: user?.id ?? null,
      session_id: parsed.deviceId ?? 'app',
      device_id: parsed.deviceId,
      event_type: row.event_type,
      event_data: row.event_data,
      site: SITE_COUNTRY,
      page: 'app',
      user_agent: userAgent,
      ip_hash: ipHash,
      visitor_country: country,
    })),
  );
  if (error) {
    console.error('[app-api] signals insert:', error.message);
    return NextResponse.json({ error: 'Die Signale konnten nicht gespeichert werden.' }, { status: 503 });
  }

  return NextResponse.json({ accepted: parsed.rows.length, skipped: parsed.skipped, stored: true }, { status: 202 });
}
