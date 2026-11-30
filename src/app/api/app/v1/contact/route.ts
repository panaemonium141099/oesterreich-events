/**
 * POST /api/app/v1/contact `{ topic, message, email?, device? }` → 202 `{ ok: true }`
 *
 * Kontakt aus der App an die Support-Adresse der Seite. Angemeldet (Bearer)
 * nimmt der Server die E-Mail des Kontos, sonst muss `email` dabei sein,
 * damit eine Antwort möglich ist. Begrenzt auf 5 Nachrichten je Stunde und
 * Absender. Themen und Regeln: `src/lib/app-api/help.ts`.
 */
import { NextRequest, NextResponse } from 'next/server';
import { TOPIC_LABELS, parseContact } from '@/lib/app-api/help';
import { sendEmailWithFallback } from '@/lib/email';
import { checkRateLimit, getClientIp } from '@/lib/rate-limit';
import { getSite } from '@/lib/site';
import { createServerSupabaseClient } from '@/lib/supabase/server';
import { escapeHtml } from '@/lib/utils/escape-html';

export const dynamic = 'force-dynamic';

const PER_HOUR = 5;

export async function POST(request: NextRequest) {
  const parsed = parseContact(await request.json().catch(() => null));
  if ('error' in parsed) return NextResponse.json({ error: parsed.error }, { status: 400 });

  const supabase = await createServerSupabaseClient();
  const { data: { user } } = await supabase.auth.getUser();
  const replyTo = user?.email ?? parsed.email;
  if (!replyTo) {
    return NextResponse.json({ error: 'email angeben, damit wir antworten können.' }, { status: 400 });
  }

  const sender = user ? `u:${user.id}` : `ip:${getClientIp(request.headers)}`;
  if (!checkRateLimit(`app-contact:${sender}`, PER_HOUR, 3_600_000).ok) {
    return NextResponse.json({ error: 'Zu viele Nachrichten, bitte später erneut.' }, { status: 429, headers: { 'Retry-After': '3600' } });
  }

  const label = TOPIC_LABELS[parsed.topic];
  const html = [
    `<h2>Kontakt aus der App: ${escapeHtml(label)}</h2>`,
    `<p><strong>Antwort an:</strong> <a href="mailto:${escapeHtml(replyTo)}">${escapeHtml(replyTo)}</a>${user ? ' (Konto)' : ' (ohne Anmeldung angegeben)'}</p>`,
    user ? `<p><strong>Konto:</strong> ${escapeHtml(user.id)}</p>` : '',
    parsed.device ? `<p><strong>Gerät:</strong> ${escapeHtml(parsed.device)}</p>` : '',
    `<p style="white-space:pre-wrap">${escapeHtml(parsed.message)}</p>`,
  ].join('\n');

  const result = await sendEmailWithFallback(getSite().contact.support, `App-Kontakt: ${label}`, html);
  if (!result.success) {
    console.error('[app-api] contact:', result.error);
    return NextResponse.json({ error: 'Die Nachricht konnte nicht gesendet werden. Bitte später erneut.' }, { status: 503 });
  }
  return NextResponse.json({ ok: true }, { status: 202 });
}
