/**
 * GET /api/me/ads: darf dieser Seitenaufruf Werbung zeigen? (docs/ADS.md)
 *
 * Zwei Aufrufer:
 *   ?unit=…&path=…&ref=…  AdSlot, einmal je Seitenaufruf, erst nach echter
 *                         Benutzung. Ohne dieses Ja lädt kein Google-Skript.
 *   ?sync=1               AdsDocumentGuard, einmal je Sitzung bei Angemeldeten:
 *                         merkt sich werbefreie Konten auf dem Gerät.
 *
 * Antwortet dem AdSlot immer 200 mit { allowed, reason, cfg }. `adsDisabled`
 * lesen angemeldete Browser mit dem Bundle vor 2026-12-25; anonyme fragten
 * damals nicht, ein offener alter Tab folgt also erst nach dem Neuladen.
 *
 * Fehler zählen als Nein.
 */

import { NextRequest, NextResponse } from 'next/server';
import { createServerSupabaseClient } from '@/lib/supabase/server';
import { clientAddress } from '@/lib/client-address';
import { visitorCountry } from '@/lib/analytics/visitor-country';
import { adsBuiltIn } from '@/lib/ads/ad-units';
import { decideEligibility, type ReferrerKind } from '@/lib/ads/server/eligibility';
import { loadAdSettings } from '@/lib/ads/server/settings';
import { addForAddress, countForAddress } from '@/lib/ads/server/address-counter';
import {
  createDevicePass, DEVICE_COOKIE, deviceCookieOptions, isValidDevicePass,
} from '@/lib/ads/server/device-pass';

export const dynamic = 'force-dynamic';

const NO_STORE = { 'Cache-Control': 'private, no-store' };

function hasSessionCookie(request: NextRequest): boolean {
  return request.cookies.getAll().some((c) => c.name.startsWith('sb-') && c.name.includes('auth-token'));
}

interface Account {
  adFree: boolean;
  /** Aus dem Profil gelesen. false: Störung, heute keine Werbung, aber kein Gerätecookie. */
  certain: boolean;
}

const UNKNOWN_ACCOUNT: Account = { adFree: true, certain: false };

/** Werbefrei sind markierte Konten und immer die Betreiber (god, admin). */
async function readAccount(request: NextRequest): Promise<Account | null> {
  if (!hasSessionCookie(request)) return null;
  const supabase = await createServerSupabaseClient();
  const { data: { user }, error: authError } = await supabase.auth.getUser();
  if (!user) {
    // Abgelaufene Sitzung ist anonym; jeder andere Fehler schützt das Konto.
    const status = authError?.status;
    return !authError || status === 400 || status === 401 || status === 403 ? null : UNKNOWN_ACCOUNT;
  }
  const { data: profile, error } = await supabase
    .rpc('get_my_profile')
    .select('ads_disabled, role')
    .maybeSingle();
  if (error) {
    console.error('[api/me/ads] profile lookup failed:', error.message);
    return UNKNOWN_ACCOUNT;
  }
  const row = profile as { ads_disabled?: boolean; role?: string } | null;
  if (!row) return UNKNOWN_ACCOUNT;
  return { adFree: row.ads_disabled === true || row.role === 'god' || row.role === 'admin', certain: true };
}

function referrerKind(raw: string | null): ReferrerKind {
  return raw === 'leer' || raw === 'google' ? raw : 'andere';
}

export async function GET(request: NextRequest) {
  const params = request.nextUrl.searchParams;
  const devicePass = isValidDevicePass(request.cookies.get(DEVICE_COOKIE)?.value);
  const account = await readAccount(request).catch((err) => {
    console.error('[api/me/ads] account lookup failed:', err);
    return UNKNOWN_ACCOUNT;
  });

  const respond = (body: Record<string, unknown>, status = 200) => {
    const res = NextResponse.json(body, { status, headers: NO_STORE });
    if (account?.adFree && account.certain && !devicePass) {
      const pass = createDevicePass();
      if (pass) res.cookies.set(DEVICE_COOKIE, pass, deviceCookieOptions());
    }
    return res;
  };

  if (params.get('sync') === '1') {
    // Störung: nicht als erledigt melden, der Browser versucht es wieder.
    const synced = account === null || account.certain;
    return respond({ synced }, synced ? 200 : 503);
  }

  const address = clientAddress(request.headers);
  // Nachfrage nach längerer Lesezeit: ihr eigenes erstes Ja steht schon im Zähler.
  const again = params.get('again') === '1';
  const settings = await loadAdSettings().catch(() => null);
  const result = decideEligibility({
    builtIn: adsBuiltIn(),
    host: request.headers.get('host') ?? '',
    unit: params.get('unit'),
    path: params.get('path'),
    userAgent: request.headers.get('user-agent') ?? '',
    country: visitorCountry(request.headers),
    referrer: referrerKind(params.get('ref')),
    devicePass,
    account,
    addressCount: countForAddress(address) - (again ? 1 : 0),
    settings,
  });
  if (result.allowed && !again) addForAddress(address);

  return respond({
    allowed: result.allowed,
    reason: result.allowed ? null : result.reason,
    cfg: settings?.configId ?? null,
    signedIn: account !== null,
    adsDisabled: !result.allowed,
  });
}
