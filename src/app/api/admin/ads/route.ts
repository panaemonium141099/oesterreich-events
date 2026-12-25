/**
 * /api/admin/ads: Werbesteuerung für /admin/werbung (nur god und admin).
 *   GET   aktueller Stand, Verlauf, eingeschränkte Kennungen, letzte Tage
 *   POST  { flags, note, limited? }  neue Zeile in ad_config_versions
 *   PUT   befristeter Link, der ein Gerät werbefrei macht
 */

import { NextRequest, NextResponse } from 'next/server';
import { requireAdminWithCaller } from '@/lib/supabase/require-admin';
import { AD_UNIT_KEYS, AD_UNITS, adRelease, adsBuiltIn } from '@/lib/ads/ad-units';
import { createDeviceLinkCode, DEVICE_COOKIE, isValidDevicePass } from '@/lib/ads/server/device-pass';
import { adsServiceClient, parseFlags, resetAdSettings } from '@/lib/ads/server/settings';
import { fetchAllRows } from '@/lib/db/fetch-all';
import { getSite } from '@/lib/site';

export const dynamic = 'force-dynamic';

const HISTORY = 30;
const DAYS = 14;

export async function GET(request: NextRequest) {
  const auth = await requireAdminWithCaller();
  if ('error' in auth) return auth.error;
  const db = adsServiceClient();
  if (!db) return NextResponse.json({ error: 'Server nicht konfiguriert' }, { status: 500 });

  const now = new Date().toISOString();
  const since = new Date(Date.now() - DAYS * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
  const [history, signatures, daily] = await Promise.all([
    db.from('ad_config_versions').select('id, valid_from, flags, account, note, release')
      .order('valid_from', { ascending: false }).order('id', { ascending: false }).limit(HISTORY),
    db.from('traffic_signatures').select('ua, country, stage, restrict_ads, last_seen, expires_at')
      .gt('expires_at', now).order('last_seen', { ascending: false }).limit(100),
    fetchAllRows((from, to) => db.from('ad_daily')
      .select('day, page_type, bot_class, init_attempts, ad_views, states, reasons')
      .eq('site', getSite().country).gte('day', since).or('init_attempts.gt.0,ad_views.gt.0')
      .order('day', { ascending: false }).order('page_type').order('config_id').order('release')
      .order('device').order('country').order('source').order('bot_class').range(from, to))
      .then((data) => ({ data, error: null }), (e: Error) => ({ data: null, error: e })),
  ]);
  const error = history.error ?? signatures.error ?? daily.error;
  if (error) {
    console.error('[admin/ads]', error.message);
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
  const current = (history.data ?? []).find((v) => v.valid_from <= now) ?? null;
  return NextResponse.json({
    builtIn: adsBuiltIn(),
    release: adRelease(),
    units: AD_UNIT_KEYS.map((key) => ({ key, label: AD_UNITS[key].label, released: AD_UNITS[key].released })),
    current: current && { ...current, flags: parseFlags(current.flags) },
    history: history.data,
    signatures: signatures.data,
    daily: daily.data,
    deviceAdFree: isValidDevicePass(request.cookies.get(DEVICE_COOKIE)?.value),
  }, { headers: { 'Cache-Control': 'private, no-store' } });
}

export async function POST(request: NextRequest) {
  const auth = await requireAdminWithCaller();
  if ('error' in auth) return auth.error;
  const body = await request.json().catch(() => null);
  const note = typeof body?.note === 'string' ? body.note.trim() : '';
  if (note.length < 3 || note.length > 2000 || !body?.flags || typeof body.flags !== 'object') {
    return NextResponse.json({ error: 'flags und eine kurze Notiz erwartet' }, { status: 400 });
  }
  const db = adsServiceClient();
  if (!db) return NextResponse.json({ error: 'Server nicht konfiguriert' }, { status: 500 });

  // Der Stand im AdSense-Konto wandert mit, solange niemand einen neuen nennt.
  const previous = await db.from('ad_config_versions').select('account')
    .order('valid_from', { ascending: false }).order('id', { ascending: false }).limit(1).maybeSingle();
  if (previous.error) return NextResponse.json({ error: previous.error.message }, { status: 500 });
  const account = { ...(previous.data?.account as Record<string, unknown> | null) };
  if (typeof body.limited === 'boolean') account.limit = body.limited ? 'eingeschraenkt' : 'frei';

  const { data, error } = await db.from('ad_config_versions')
    .insert({ flags: parseFlags(body.flags), account, note, release: adRelease(), created_by: auth.caller.id })
    .select('id').single();
  if (error) {
    console.error('[admin/ads] Schalter nicht gespeichert:', error.message);
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
  resetAdSettings();
  return NextResponse.json({ ok: true, id: data.id });
}

export async function PUT() {
  const auth = await requireAdminWithCaller();
  if ('error' in auth) return auth.error;
  const code = createDeviceLinkCode();
  if (!code) return NextResponse.json({ error: 'Kein Schlüssel zum Signieren vorhanden' }, { status: 500 });
  return NextResponse.json({ url: `${getSite().url}/api/werbefrei?code=${encodeURIComponent(code)}` });
}
