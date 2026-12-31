import { describe, expect, it } from 'vitest';
import { clientBlockReason, isDeclaredAutomation, isProductionHost, type AdEnvironment } from '@/lib/ads/environment';
import { decideEligibility, type EligibilityInput } from '@/lib/ads/server/eligibility';
import { parseFlags } from '@/lib/ads/server/settings';
import { getSite } from '@/lib/site';
import { afterEach, beforeEach, vi } from 'vitest';

const HOST = getSite().domain;
const CHROME = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/160.0.0.0 Safari/537.36';
const LINUX = 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/160.0.0.0 Safari/537.36';

const ok: EligibilityInput = {
  builtIn: true, host: HOST, unit: 'blog', path: '/blog/x', userAgent: CHROME, country: 'AT', referrer: 'google',
  devicePass: false, account: null, addressCount: 0,
  settings: {
    configId: 9, flags: { global: true, units: { blog: true, aktivitaet: true, event: true, uebersicht: true } },
    signatures: [{ ua: LINUX, country: '*', ref_mode: 'alle' }], maxPerAddressHour: 5,
  },
};
const reason = (over: Partial<EligibilityInput>) => {
  const r = decideEligibility({ ...ok, ...over });
  return r.allowed ? 'erlaubt' : r.reason;
};

describe('decideEligibility', () => {
  it('erlaubt einen gewöhnlichen Besucher, auch angemeldet', () => {
    expect(reason({})).toBe('erlaubt');
    expect(reason({ account: { adFree: false } })).toBe('erlaubt');
    expect(reason({ unit: 'event', path: '/events/2027/wien/x' })).toBe('erlaubt');
    expect(reason({ unit: 'uebersicht', path: '/gemeinde/oberwart' })).toBe('erlaubt');
    expect(reason({ host: `www.${HOST}` })).toBe('erlaubt');
  });

  it.each<[string, Partial<EligibilityInput>, string]>([
    ['Build aus', { builtIn: false }, 'build_aus'],
    ['Entwicklung', { host: 'localhost:3000' }, 'umgebung'],
    ['Vorschau', { host: `deutschland.${HOST}` }, 'umgebung'],
    ['Domain als Endung', { host: `x${HOST}` }, 'umgebung'],
    ['Seite nicht gelistet', { path: '/auth/login' }, 'seite'],
    ['Block passt nicht zur Seite', { path: '/aktivitaet/x' }, 'seite'],
    ['Startseite', { unit: 'uebersicht', path: '/' }, 'seite'],
    ['Karte', { unit: 'uebersicht', path: '/map' }, 'seite'],
    ['ohne Pfad', { path: null }, 'seite'],
    ['Gerät', { devicePass: true }, 'geraet'],
    ['Konto', { account: { adFree: true } }, 'konto'],
    ['Playwright', { userAgent: 'HeadlessChrome/160' }, 'automation'],
    ['ohne Kennung', { userAgent: '' }, 'automation'],
    ['aufgeblähte Kennung', { userAgent: CHROME + 'x'.repeat(500) }, 'automation'],
    ['Datenbank weg', { settings: null }, 'fehler'],
    ['Häufigkeit', { addressCount: 5 }, 'haeufigkeit'],
  ])('%s: Nein', (_name, over, expected) => {
    expect(reason(over)).toBe(expected);
  });

  it('Schalter: global und je Block, die Werbefreiheit geht vor', () => {
    const off = (flags: unknown) => ({ settings: { ...ok.settings!, flags: parseFlags(flags) } });
    expect(reason(off({ global: false, units: { blog: true } }))).toBe('schalter');
    expect(reason(off({ global: true, units: { blog: false } }))).toBe('schalter');
    expect(reason(off({ global: 'true', units: { blog: 1 } }))).toBe('schalter');
    expect(reason(off(null))).toBe('schalter');
    expect(reason({ devicePass: true, settings: null })).toBe('geraet');
  });

  it('eine erkannte Welle trifft nur das Ausland, nie die Heimatländer', () => {
    expect(reason({ userAgent: LINUX, country: 'US' })).toBe('schutz');
    for (const country of ['AT', 'DE', 'CH', null]) expect(reason({ userAgent: LINUX, country })).toBe('erlaubt');
    expect(reason({ userAgent: CHROME, country: 'US' })).toBe('erlaubt');
  });

  it('Kennung je Land und je Referrer', () => {
    const settings = { ...ok.settings!, signatures: [{ ua: CHROME, country: 'GB', ref_mode: 'leer' as const }] };
    expect(reason({ settings, country: 'GB', referrer: 'leer' })).toBe('schutz');
    expect(reason({ settings, country: 'GB', referrer: 'google' })).toBe('erlaubt');
    expect(reason({ settings, country: 'US', referrer: 'leer' })).toBe('erlaubt');
  });
});

describe('Prüfungen im Browser', () => {
  beforeEach(() => {
    vi.stubEnv('NEXT_PUBLIC_ADS_ENABLED', 'true');
    vi.stubEnv('NEXT_PUBLIC_ADSENSE_CLIENT_ID', 'ca-pub-test');
    vi.stubEnv('NEXT_PUBLIC_ADSENSE_SLOT_BLOG', '1');
  });
  afterEach(() => vi.unstubAllEnvs());

  const env: AdEnvironment = { hostname: HOST, pathname: '/blog/x', userAgent: CHROME, webdriver: false, framed: false };

  it('lässt die echte Seite durch und stoppt alles andere vor der Serverfrage', () => {
    expect(clientBlockReason('blog', env)).toBeNull();
    expect(clientBlockReason('blog', { ...env, hostname: 'localhost' })).toBe('umgebung');
    expect(clientBlockReason('blog', { ...env, framed: true })).toBe('umgebung');
    expect(clientBlockReason('blog', { ...env, webdriver: true })).toBe('automation');
    expect(clientBlockReason('blog', { ...env, userAgent: 'Mozilla/5.0 Claude/1.0 Electron/40' })).toBe('automation');
    expect(clientBlockReason('blog', { ...env, pathname: '/map' })).toBe('seite');
    vi.stubEnv('NEXT_PUBLIC_ADS_ENABLED', '');
    expect(clientBlockReason('blog', env)).toBe('build_aus');
  });

  it('erkennt Kennungen und Adressen', () => {
    expect(isDeclaredAutomation('Mozilla/5.0 (compatible; Googlebot/2.1)')).toBe(true);
    expect(isDeclaredAutomation(CHROME)).toBe(false);
    // CUBOT ist eine Handymarke.
    expect(isDeclaredAutomation('Mozilla/5.0 (Linux; Android 13; CUBOT) Chrome/160')).toBe(false);
    expect(isProductionHost('127.0.0.1')).toBe(false);
  });
});
