// @vitest-environment node
import { NextRequest } from 'next/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { getSite } from '@/lib/site';
import { createDeviceLinkCode, createDevicePass, DEVICE_COOKIE } from '@/lib/ads/server/device-pass';

const m = vi.hoisted(() => ({
  user: null as { id: string } | null,
  authError: null as { status?: number } | null,
  profile: { ads_disabled: false, role: 'user' } as Record<string, unknown> | null,
  profileError: null as { message: string } | null,
  settings: vi.fn(),
}));
vi.mock('@/lib/supabase/server', () => ({
  createServerSupabaseClient: async () => ({
    auth: { getUser: async () => ({ data: { user: m.user }, error: m.authError }) },
    rpc: () => ({ select: () => ({ maybeSingle: async () => ({ data: m.profile, error: m.profileError }) }) }),
  }),
}));
vi.mock('@/lib/ads/server/settings', () => ({ loadAdSettings: m.settings }));

import { GET } from '@/app/api/me/ads/route';
import { GET as openLink } from '@/app/api/werbefrei/route';

let address = 0;
function request(query: string, cookies: Record<string, string> = {}, ip = `10.0.0.${(address += 1)}`) {
  const req = new NextRequest(`https://${getSite().domain}/api/me/ads?${query}`, {
    headers: {
      host: getSite().domain, 'user-agent': 'Mozilla/5.0 Chrome/160', 'cf-ipcountry': 'AT',
      'x-forwarded-for': ip,
    },
  });
  for (const [k, v] of Object.entries(cookies)) req.cookies.set(k, v);
  return req;
}
const SESSION = { 'sb-api-auth-token': 'x' };
const BLOG = 'unit=blog&path=/blog/x&ref=google';

beforeEach(() => {
  vi.stubEnv('NEXT_PUBLIC_ADS_ENABLED', 'true');
  vi.stubEnv('NEXT_PUBLIC_ADSENSE_CLIENT_ID', 'ca-pub-test');
  vi.stubEnv('CRON_SECRET', 'geheim');
  Object.assign(m, { user: null, authError: null, profile: { ads_disabled: false, role: 'user' }, profileError: null });
  m.settings.mockReset().mockResolvedValue({
    configId: 9, flags: { global: true, units: { blog: true, aktivitaet: true, event: true, uebersicht: true } }, signatures: [], maxPerAddressHour: 5,
  });
  vi.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe('GET /api/me/ads', () => {
  it('anonym erlaubt, ohne Zwischenspeicher', async () => {
    const res = await GET(request(BLOG));
    expect(res.headers.get('cache-control')).toContain('no-store');
    await expect(res.json()).resolves.toMatchObject({ allowed: true, reason: null, cfg: 9 });
  });

  it.each([{ ads_disabled: true, role: 'user' }, { ads_disabled: false, role: 'god' }, { ads_disabled: false, role: 'admin' }])(
    'werbefreies Konto %o: Nein, und das Gerät bleibt es nach dem Abmelden', async (profile) => {
      Object.assign(m, { user: { id: 'u' }, profile });
      const res = await GET(request(BLOG, SESSION));
      await expect(res.json()).resolves.toMatchObject({ allowed: false, reason: 'konto' });
      const cookie = res.cookies.get(DEVICE_COOKIE)!;
      expect(cookie.httpOnly).toBe(true);
      m.user = null;
      const after = await GET(request(BLOG, { [DEVICE_COOKIE]: cookie.value }));
      await expect(after.json()).resolves.toMatchObject({ allowed: false, reason: 'geraet' });
    });

  it('?sync=1 merkt sich das Gerät ohne Werbeentscheidung', async () => {
    Object.assign(m, { user: { id: 'u' }, profile: { ads_disabled: true, role: 'user' } });
    const res = await GET(request('sync=1', SESSION));
    expect(res.cookies.get(DEVICE_COOKIE)).toBeDefined();
    expect(m.settings).not.toHaveBeenCalled();
  });

  it('?sync=1 bei einer Störung gilt nicht als erledigt', async () => {
    Object.assign(m, { user: { id: 'u' }, profile: null, profileError: { message: 'timeout' } });
    expect((await GET(request('sync=1', SESSION))).status).toBe(503);
  });

  it('Grenze je Adresse: die Nachfrage zum selben Aufruf zählt nicht noch einmal', async () => {
    const ask = async (query: string) => (await GET(request(query, {}, '192.0.2.1'))).json();
    for (let i = 0; i < 5; i += 1) await expect(ask(BLOG)).resolves.toMatchObject({ allowed: true });
    await expect(ask(`${BLOG}&again=1`)).resolves.toMatchObject({ allowed: true });
    await expect(ask(BLOG)).resolves.toMatchObject({ allowed: false, reason: 'haeufigkeit' });
  });

  it('gewöhnliches Konto: Werbung, kein Cookie', async () => {
    m.user = { id: 'u' };
    const res = await GET(request(BLOG, SESSION));
    expect(res.cookies.get(DEVICE_COOKIE)).toBeUndefined();
    await expect(res.json()).resolves.toMatchObject({ allowed: true });
  });

  it('Störung beim Konto: heute Nein, aber kein bleibendes Cookie', async () => {
    Object.assign(m, { user: { id: 'u' }, profile: null, profileError: { message: 'timeout' } });
    const res = await GET(request(BLOG, SESSION));
    await expect(res.json()).resolves.toMatchObject({ allowed: false });
    expect(res.cookies.get(DEVICE_COOKIE)).toBeUndefined();
  });

  it('abgelaufene Sitzung ist anonym, Ausfall des Auth-Servers nicht', async () => {
    m.authError = { status: 403 };
    await expect((await GET(request(BLOG, SESSION))).json()).resolves.toMatchObject({ allowed: true });
    m.authError = { status: 503 };
    await expect((await GET(request(BLOG, SESSION))).json()).resolves.toMatchObject({ allowed: false });
  });

  it('gefälschtes Cookie ändert nichts, Datenbank weg heißt Nein', async () => {
    await expect((await GET(request(BLOG, { [DEVICE_COOKIE]: '2026-11-05.falsch' }))).json()).resolves.toMatchObject({ allowed: true });
    m.settings.mockRejectedValue(new Error('weg'));
    await expect((await GET(request(BLOG))).json()).resolves.toMatchObject({ allowed: false, reason: 'fehler' });
  });

  it('ausgeschlossene Seiten und fehlende Angaben', async () => {
    for (const q of ['unit=blog&path=/auth/login', 'unit=uebersicht&path=/map', 'unit=uebersicht&path=/', '', 'unit=blog']) {
      await expect((await GET(request(q))).json()).resolves.toMatchObject({ allowed: false, reason: 'seite' });
    }
  });
});

describe('GET /api/werbefrei', () => {
  const open = (code: string) => openLink(new NextRequest(`https://${getSite().domain}/api/werbefrei?code=${code}`));
  it('gültiger Link setzt das Cookie, ungültiger nicht', async () => {
    const good = await open(encodeURIComponent(createDeviceLinkCode()!));
    expect(good.status).toBe(200);
    expect(good.cookies.get(DEVICE_COOKIE)?.value).toBe(createDevicePass());
    const bad = await open('x.y');
    expect(bad.status).toBe(410);
    expect(bad.cookies.get(DEVICE_COOKIE)).toBeUndefined();
  });
});
