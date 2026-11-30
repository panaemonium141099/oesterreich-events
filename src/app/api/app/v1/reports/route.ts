/**
 * POST /api/app/v1/reports — Inhalt melden (Store-Pflicht).
 *
 * Body: `{ targetType, targetId, reason, note?, block? }` (Regeln in
 * `src/lib/app-api/reports.ts`). Gemeldet werden kann nur, was die Person
 * sehen darf. `block: true` blockiert zugleich die Person hinter dem Inhalt.
 * Antwort 201 `{ ok, reportId, reviewWithinHours, blocked }`; dieselbe
 * offene Meldung ein zweites Mal ergibt 200 mit derselben ID.
 */
import { NextRequest, NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import { blockUser } from '@/lib/app-api/blocks';
import { REVIEW_WITHIN_HOURS, TARGETS, parseReport, reportMailLines } from '@/lib/app-api/reports';
import { notifyOperator } from '@/lib/notify-operator';
import { checkRateLimit } from '@/lib/rate-limit';
import { createServerSupabaseClient } from '@/lib/supabase/server';
import { escapeHtml } from '@/lib/utils/escape-html';

export const dynamic = 'force-dynamic';

const NO_STORE = { 'Cache-Control': 'private, no-store' };
const REPORTS_PER_HOUR = 30;

export async function POST(request: NextRequest) {
  const supabase = await createServerSupabaseClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: 'Bitte melde dich an.' }, { status: 401, headers: NO_STORE });

  const parsed = parseReport(await request.json().catch(() => null));
  if ('error' in parsed) return NextResponse.json({ error: parsed.error }, { status: 400, headers: NO_STORE });
  if (!checkRateLimit(`app-reports:${user.id}`, REPORTS_PER_HOUR, 3_600_000).ok) {
    return NextResponse.json({ error: 'Zu viele Meldungen, bitte später erneut.' }, { status: 429, headers: NO_STORE });
  }

  // Mit den Rechten der meldenden Person lesen: nur Sichtbares ist meldbar.
  const target = TARGETS[parsed.targetType];
  const { data: row, error: readError } = await supabase
    .from(target.table)
    .select(target.columns)
    .eq('id', parsed.targetId)
    .maybeSingle();
  if (readError) {
    console.error('[app-api] reports read:', readError.message);
    return NextResponse.json({ error: 'Die Meldung ist gerade nicht möglich.' }, { status: 503, headers: NO_STORE });
  }
  if (!row) return NextResponse.json({ error: 'Inhalt nicht gefunden.' }, { status: 404, headers: NO_STORE });
  const snapshot = row as unknown as Record<string, unknown>;
  const targetUserId = typeof snapshot[target.owner] === 'string' ? (snapshot[target.owner] as string) : null;
  if (targetUserId === user.id) {
    return NextResponse.json({ error: 'Eigene Inhalte kannst du nicht melden.' }, { status: 400, headers: NO_STORE });
  }

  // Schon offen gemeldet? Dann dieselbe Meldung, keine zweite Mail.
  const { data: existing } = await supabase
    .from('content_reports')
    .select('id')
    .eq('reporter_id', user.id)
    .eq('target_type', parsed.targetType)
    .eq('target_id', parsed.targetId)
    .eq('status', 'open')
    .maybeSingle();

  let reportId = (existing as { id: string } | null)?.id ?? null;
  const created = !reportId;
  if (!reportId) {
    const { data: inserted, error } = await supabase
      .from('content_reports')
      .insert({
        reporter_id: user.id,
        target_type: parsed.targetType,
        target_id: parsed.targetId,
        target_user_id: targetUserId,
        reason: parsed.reason,
        note: parsed.note,
        snapshot,
      })
      .select('id')
      .single();
    if (error || !inserted) {
      console.error('[app-api] reports insert:', error?.message ?? 'keine Zeile');
      return NextResponse.json({ error: 'Die Meldung konnte nicht gespeichert werden.' }, { status: 503, headers: NO_STORE });
    }
    reportId = (inserted as { id: string }).id;
    await notifyOperator({
      context: `content-report:${reportId}`,
      subject: `Meldung: ${target.label}`,
      html: reportMailLines(parsed, snapshot).map(line => `<p>${escapeHtml(line)}</p>`).join('\n'),
    });
  }

  let blocked = false;
  if (parsed.block && targetUserId) {
    const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
    if (serviceKey) {
      const admin = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, serviceKey, { auth: { persistSession: false } });
      const result = await blockUser(supabase, admin, user.id, targetUserId);
      if (result.error) console.error('[app-api] reports block:', result.error);
      blocked = !result.error;
    }
  }

  return NextResponse.json(
    { ok: true, reportId, reviewWithinHours: REVIEW_WITHIN_HOURS, blocked },
    { status: created ? 201 : 200, headers: NO_STORE },
  );
}
