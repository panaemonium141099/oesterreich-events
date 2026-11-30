/**
 * GET  /api/app/v1/me/devices   → `{ devices: [{ token, platform, appVersion, lastSeenAt, active }] }`
 * POST /api/app/v1/me/devices   `{ token, platform: 'ios' | 'android', deviceId?, appVersion? }`
 *
 * Meldet das Expo-Push-Token des Geräts an (bei jedem App-Start erneut,
 * das hält `last_seen_at` frisch). Ein Token gehört immer genau einem
 * Konto: meldet sich jemand anderes auf dem Gerät an, wandert es mit.
 * Abmelden: `DELETE /api/app/v1/me/devices/{token}`. Vertrag:
 * docs/app-api-push.md.
 */
import { NextRequest, NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import { checkRateLimit } from '@/lib/rate-limit';
import { createServerSupabaseClient } from '@/lib/supabase/server';

export const dynamic = 'force-dynamic';

const NO_STORE = { 'Cache-Control': 'private, no-store' };
const TOKEN = /^Expo(nent)?PushToken\[[A-Za-z0-9_-]{10,}\]$/;

async function signedIn() {
  const supabase = await createServerSupabaseClient();
  const { data: { user } } = await supabase.auth.getUser();
  return user ? { supabase, user } : null;
}

const unauthorized = () => NextResponse.json({ error: 'Bitte melde dich an.' }, { status: 401, headers: NO_STORE });

export async function GET() {
  const session = await signedIn();
  if (!session) return unauthorized();
  const { data, error } = await session.supabase
    .from('push_devices')
    .select('token, platform, app_version, last_seen_at, disabled_at')
    .eq('user_id', session.user.id)
    .order('last_seen_at', { ascending: false });
  if (error) {
    console.error('[app-api] me/devices GET:', error.message);
    return NextResponse.json({ error: 'Die Geräte sind gerade nicht verfügbar.' }, { status: 503, headers: NO_STORE });
  }
  const devices = ((data ?? []) as Array<{ token: string; platform: string; app_version: string | null; last_seen_at: string; disabled_at: string | null }>).map(d => ({
    token: d.token,
    platform: d.platform,
    appVersion: d.app_version,
    lastSeenAt: d.last_seen_at,
    active: d.disabled_at == null,
  }));
  return NextResponse.json({ devices }, { headers: NO_STORE });
}

export async function POST(request: NextRequest) {
  const session = await signedIn();
  if (!session) return unauthorized();
  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  const token = typeof body?.token === 'string' ? body.token.trim() : '';
  const platform = body?.platform;
  if (!TOKEN.test(token) || (platform !== 'ios' && platform !== 'android')) {
    return NextResponse.json(
      { error: "token (ExponentPushToken[…]) und platform ('ios' oder 'android') angeben" },
      { status: 400, headers: NO_STORE },
    );
  }
  if (!checkRateLimit(`app-devices:${session.user.id}`, 20, 3_600_000).ok) {
    return NextResponse.json({ error: 'Zu viele Anmeldungen, bitte später erneut.' }, { status: 429, headers: NO_STORE });
  }
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!serviceKey) return NextResponse.json({ error: 'Gerät anmelden ist gerade nicht möglich.' }, { status: 503, headers: NO_STORE });
  const admin = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, serviceKey, { auth: { persistSession: false } });

  const text = (v: unknown, max: number) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : null);
  const { error } = await admin.from('push_devices').upsert(
    {
      user_id: session.user.id,
      token,
      platform,
      device_id: text(body?.deviceId, 100),
      app_version: text(body?.appVersion, 40),
      last_seen_at: new Date().toISOString(),
      disabled_at: null,
    },
    { onConflict: 'token' },
  );
  if (error) {
    console.error('[app-api] me/devices POST:', error.message);
    return NextResponse.json({ error: 'Gerät anmelden ist fehlgeschlagen.' }, { status: 503, headers: NO_STORE });
  }
  return NextResponse.json(
    { ok: true, pushActive: platform === 'android' || process.env.PUSH_IOS === 'on' },
    { status: 201, headers: NO_STORE },
  );
}
