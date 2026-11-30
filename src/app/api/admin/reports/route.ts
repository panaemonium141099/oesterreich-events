/**
 * GET   /api/admin/reports?status=open|all  — Meldungen aus der App (neueste zuerst)
 * PATCH /api/admin/reports  `{ id, action: 'remove' | 'dismiss', note? }`
 *
 * `remove` löscht den gemeldeten Inhalt (Profil und Gruppe ausgenommen:
 * dort nur Status, Konto oder Gruppe entfernt der Betreiber bewusst über
 * /admin/users bzw. die Datenbank) und setzt die Meldung auf `removed`;
 * `dismiss` schließt sie ohne Folge. Weitere offene Meldungen zum selben
 * Inhalt werden mit geschlossen. Nur admin/god, Service-Schlüssel.
 */
import { NextRequest, NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import { TARGETS, type ReportTargetType } from '@/lib/app-api/reports';
import { requireAdminWithCaller } from '@/lib/supabase/require-admin';

export const dynamic = 'force-dynamic';

function service() {
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  return key ? createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, key, { auth: { persistSession: false } }) : null;
}

const REMOVABLE: ReportTargetType[] = ['message', 'group_message', 'board_post', 'feed_post', 'feed_comment', 'photo'];

export async function GET(request: NextRequest) {
  const auth = await requireAdminWithCaller();
  if ('error' in auth) return auth.error;
  const admin = service();
  if (!admin) return NextResponse.json({ error: 'Service-Schlüssel fehlt' }, { status: 500 });
  let query = admin
    .from('content_reports')
    .select('id, reporter_id, target_type, target_id, target_user_id, reason, note, snapshot, status, created_at, resolved_at, resolution_note')
    .order('created_at', { ascending: false })
    .limit(200);
  if (request.nextUrl.searchParams.get('status') !== 'all') query = query.eq('status', 'open');
  const { data, error } = await query;
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ reports: data ?? [] }, { headers: { 'Cache-Control': 'no-store' } });
}

export async function PATCH(request: NextRequest) {
  const auth = await requireAdminWithCaller();
  if ('error' in auth) return auth.error;
  const admin = service();
  if (!admin) return NextResponse.json({ error: 'Service-Schlüssel fehlt' }, { status: 500 });

  const body = (await request.json().catch(() => null)) as { id?: unknown; action?: unknown; note?: unknown } | null;
  if (typeof body?.id !== 'string' || (body.action !== 'remove' && body.action !== 'dismiss')) {
    return NextResponse.json({ error: "id und action ('remove' oder 'dismiss') angeben" }, { status: 400 });
  }
  const { data: report, error: readError } = await admin
    .from('content_reports')
    .select('id, target_type, target_id')
    .eq('id', body.id)
    .maybeSingle();
  if (readError) return NextResponse.json({ error: readError.message }, { status: 500 });
  if (!report) return NextResponse.json({ error: 'Meldung nicht gefunden' }, { status: 404 });

  const type = report.target_type as ReportTargetType;
  if (body.action === 'remove' && REMOVABLE.includes(type)) {
    const { error } = await admin.from(TARGETS[type].table).delete().eq('id', report.target_id);
    if (error) return NextResponse.json({ error: `Inhalt löschen: ${error.message}` }, { status: 500 });
  }

  const { error } = await admin
    .from('content_reports')
    .update({
      status: body.action === 'remove' ? 'removed' : 'dismissed',
      resolved_at: new Date().toISOString(),
      resolved_by: auth.caller.id,
      resolution_note: typeof body.note === 'string' ? body.note.slice(0, 1000) : null,
    })
    .eq('target_type', report.target_type)
    .eq('target_id', report.target_id)
    .eq('status', 'open');
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ ok: true, removedContent: body.action === 'remove' && REMOVABLE.includes(type) });
}
