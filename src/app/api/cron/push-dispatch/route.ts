/**
 * GET /api/cron/push-dispatch — Mitteilungen aufs Handy (jede Minute,
 * systemd `lt-cron@push-dispatch.timer` auf dem Server). Ablauf und Regeln:
 * `src/lib/push/dispatch.ts`, `src/lib/push/rules.ts`.
 *
 * Bearer `CRON_SECRET` ist Pflicht. Antwort: Zahlen des Laufs.
 */
import { NextRequest, NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import { runPushDispatch } from '@/lib/push/dispatch';

export const dynamic = 'force-dynamic';
export const maxDuration = 55;

export async function GET(request: NextRequest) {
  const secret = process.env.CRON_SECRET;
  if (!secret || request.headers.get('authorization') !== `Bearer ${secret}`) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!serviceKey) return NextResponse.json({ error: 'SUPABASE_SERVICE_ROLE_KEY fehlt' }, { status: 500 });
  const admin = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, serviceKey, { auth: { persistSession: false } });

  try {
    const stats = await runPushDispatch(admin, {
      iosEnabled: process.env.PUSH_IOS === 'on',
      accessToken: process.env.EXPO_ACCESS_TOKEN ?? null,
    });
    if (stats.sent || stats.failed || stats.planReminders || stats.devicesDisabled) {
      console.log('[push-dispatch]', JSON.stringify(stats));
    }
    return NextResponse.json({ ok: true, ...stats });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    console.error('[push-dispatch]', message);
    return NextResponse.json({ ok: false, error: message }, { status: 500 });
  }
}
