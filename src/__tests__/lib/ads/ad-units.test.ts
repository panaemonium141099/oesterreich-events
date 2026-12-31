import { readdirSync, readFileSync } from 'node:fs';
import { join, sep } from 'node:path';
import { describe, expect, it } from 'vitest';
import { AD_UNITS, adPath, adUnitForPath, isAdUnitKey, pickAdSize } from '@/lib/ads/ad-units';
import { AD_BLOCK_REASONS, AD_STATES } from '@/lib/ads/reasons';

const MIGRATION = readFileSync('supabase/migrations/20261231120000_ads_seitentyp_uebersicht.sql', 'utf8');

function files(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const p = join(dir, e.name);
    if (e.isDirectory()) return e.name === '__tests__' ? [] : files(p);
    return /\.tsx?$/.test(e.name) ? [p.split(sep).join('/')] : [];
  });
}
const SOURCES = files('src').map((path) => ({ path, text: readFileSync(path, 'utf8') }));

describe('Positivliste der Werbeseiten', () => {
  it.each([
    ['/blog/festival-guide', 'blog'],
    ['/en/blog/festival-guide', 'blog'],
    ['/blog/festival-guide/', 'blog'],
    ['/blog/festival-guide?utm=1#x', 'blog'],
    ['/aktivitaet/therme-stegersbach-ab12', 'aktivitaet'],
    ['/en/aktivitaet/therme-stegersbach-ab12', 'aktivitaet'],
    ['/events/2026/wien/konzert-123', 'event'],
    ['/en/events/2026/wien/konzert-123', 'event'],
    ['/blog', 'uebersicht'],
    ['/en/blog', 'uebersicht'],
    ['/entdecken', 'uebersicht'],
    ['/aktivitaeten', 'uebersicht'],
    ['/artists', 'uebersicht'],
    ['/kuenstler/pizzera-und-jaus', 'uebersicht'],
    ['/festivals', 'uebersicht'],
    ['/festivals/nova-rock', 'uebersicht'],
    ['/gemeinde/oberwart', 'uebersicht'],
    ['/was-tun/burgenland', 'uebersicht'],
    ['/was-tun/burgenland/bei-regen', 'uebersicht'],
    ['/wien', 'uebersicht'],
    ['/wien/musik/heute', 'uebersicht'],
    ['/studenten', 'uebersicht'],
    ['/studenten/graz/heute', 'uebersicht'],
    ['/thema/konzerte', 'uebersicht'],
    ['/venues/abc', 'uebersicht'],
    ['/wo-ist-was-los', 'uebersicht'],
  ])('%s trägt den Block %s', (path, unit) => {
    expect(adUnitForPath(path)).toBe(unit);
  });

  it.each([
    '/', '/en', '/en/', '/blog/a/b', '/map', '/en/map', '/was-tun', '/gemeinde', '/entdecken/x', '/wien/a/b/c',
    '/saved', '/plans', '/groups/1', '/messages', '/event-inserieren', '/events/create/', '/agb', '/quellen', '/ueber-uns',
    '/auth/login', '/auth/register', '/auth/forgot-password', '/admin', '/admin/werbung', '/profile', '/settings',
    '/widget', '/widget/abc', '/events', '/bayern', '/wienx',
    '/impressum', '/datenschutz', '/gibt-es-nicht', '/fuer-firmen',
    '/enblog/x', '/blogx/y', '/api/me/ads', '/x/blog/y', '',
  ])('%s ist werbefrei', (path) => {
    expect(adUnitForPath(path)).toBeNull();
  });

  it('jede Adresse gehört zu höchstens einem Block', () => {
    for (const path of ['/blog', '/blog/x', '/events/2026/wien/x', '/aktivitaet/x', '/aktivitaeten', '/festivals/x']) {
      expect(Object.values(AD_UNITS).filter((u) => u.path.test(path))).toHaveLength(1);
    }
  });

  it('die Tagessumme zählt die Übersichten mit demselben Muster', () => {
    expect(MIGRATION).toContain(`~ '${AD_UNITS.uebersicht.path.source.replaceAll('\\/', '/')}' THEN 'uebersicht'`);
  });

  it('kennt nur echte Schlüssel', () => {
    expect(isAdUnitKey('blog')).toBe(true);
    for (const bad of ['toString', '__proto__', '', null, 3]) expect(isAdUnitKey(bad)).toBe(false);
  });

  it('entfernt nur das Sprachpräfix', () => {
    expect(adPath('/en')).toBe('/');
    expect(adPath('/english/x')).toBe('/english/x');
  });
});

describe('Anzeigengröße', () => {
  it('nimmt die größte passende und bleibt nach dem Drehen passend', () => {
    expect(pickAdSize('blog', 700, 1080)).toEqual({ width: 336, height: 280 });
    expect(pickAdSize('blog', 343, 375)).toEqual({ width: 336, height: 280 });
    expect(pickAdSize('blog', 328, 360)).toEqual({ width: 300, height: 250 });
    expect(pickAdSize('blog', 812, 340)).toEqual({ width: 300, height: 250 });
    expect(pickAdSize('blog', 280, 320)).toBeNull();
  });
});

describe('Wächter über den Quelltext', () => {
  it('nur google-script.ts lädt Googles Anzeigenskript', () => {
    const hits = SOURCES.filter((f) => /googlesyndication\.com\/pagead\/js/.test(f.text)).map((f) => f.path);
    expect(hits).toEqual(['src/lib/ads/google-script.ts']);
  });

  it('nur AdSlot ruft adsbygoogle.push auf', () => {
    const hits = SOURCES.filter((f) => /adsbygoogle[^\n]*\.push\(/.test(f.text)).map((f) => f.path);
    expect(hits).toEqual(['src/components/Ads/AdSlot.tsx']);
  });

  it('Blöcke stehen nur auf den freigegebenen Seiten', () => {
    const hits = SOURCES.filter((f) => /<AdSlot\b/.test(f.text)).map((f) => f.path).sort();
    expect(hits).toEqual([
      'src/app/[locale]/aktivitaet/[slug]/page.tsx',
      'src/app/[locale]/blog/[slug]/page.tsx',
      'src/app/[locale]/blog/page.tsx',
      'src/app/[locale]/events/[...slug]/page.tsx',
      'src/app/[locale]/festivals/[slug]/page.tsx',
      'src/app/[locale]/festivals/page.tsx',
      'src/app/[locale]/gemeinde/[slug]/page.tsx',
      'src/app/[locale]/kuenstler/[slug]/page.tsx',
      'src/app/[locale]/studenten/page.tsx',
      'src/app/[locale]/thema/[slug]/page.tsx',
      'src/app/[locale]/venues/[id]/page.tsx',
      'src/app/[locale]/wo-ist-was-los/page.tsx',
      'src/components/Activities/ActivitiesBrowser.tsx',
      'src/components/Artists/v4/ArtistsWall.tsx',
      'src/components/Discover/v4/V4EntdeckenListMode.tsx',
      'src/components/Landing/LandingPageShell.tsx',
      'src/components/WasTun/WasTunView.tsx',
    ]);
  });

  it('die Tagessumme kennt jeden Zustand und jeden Grund', () => {
    for (const word of [...AD_STATES, ...AD_BLOCK_REASONS]) expect(MIGRATION).toContain(`'${word}'`);
  });

  it('das öffentliche Audit-Skript enthält keine Grenzwerte', () => {
    const script = readFileSync('docs/ops/cloudflare/traffic-audit.py', 'utf8');
    const block = script.slice(script.indexOf('CONFIG_KEYS = ('), script.indexOf(')', script.indexOf('CONFIG_KEYS = (')));
    const keys = [...block.matchAll(/"([A-Z_]+)"/g)].map((m) => m[1]);
    expect(keys.length).toBeGreaterThan(20);
    for (const key of keys) expect(script).not.toMatch(new RegExp(`^${key}\\s*=`, 'm'));
  });
});
