import { describe, expect, it } from 'vitest';
import { resolveListFilters } from '@/lib/app-api/list-filters';
import { appTargetForPath } from '@/lib/app-api/link-target';
import { districtsOfBezirk, searchPlaces } from '@/lib/app-api/places';
import { loadGemeindenMaster } from '@/lib/gemeinden/data';
import { isCanonicalDistrict } from '@/lib/district-normalizer';
import { seasonById } from '@/lib/landing/seasons';
import { DORFFEST_TAGS, DORFFESTE_DAYS } from '@/lib/landing/dorffeste';
import { hubLinksFor } from '@/components/Events/v4/V4RelatedEvents';
import { ALL_POSTS } from '@/content/blog';

const NOW = new Date('2026-11-05T10:00:00Z');
const resolve = (qs: string) => resolveListFilters(new URLSearchParams(qs), NOW);
const params = (qs: string) => {
  const r = resolve(qs);
  if ('error' in r) throw new Error(r.error);
  return Object.fromEntries(r.params);
};

describe('saison und thema wie /entdecken', () => {
  it('saison setzt die Saison-Tags und das Saisonende', () => {
    const herbst = seasonById('herbst')!;
    expect(params('saison=herbst&category=Musik')).toEqual({
      category: 'Musik',
      tags: herbst.tags.join(','),
      dateTo: '2026-11-13',
    });
  });

  it('ein ausdrückliches dateTo geht dem Saisonende vor', () => {
    expect(params('saison=herbst&dateTo=2026-11-08').dateTo).toBe('2026-11-08');
  });

  it('thema=dorffeste: Fest-Tags, Fenster des Regals', () => {
    const p = params('thema=dorffeste');
    expect(p.tags).toBe(DORFFEST_TAGS.join(','));
    // 05.11. plus DORFFESTE_DAYS - 1 Tage
    const end = new Date(Date.UTC(2026, 10, 5 + DORFFESTE_DAYS - 1)).toISOString().slice(0, 10);
    expect(p.dateTo).toBe(end);
  });

  it('Unbekanntes und Widersprüchliches ist ein Fehler', () => {
    expect(resolve('saison=sommerloch')).toEqual({ error: 'saison: unbekannt (sommerloch)' });
    expect(resolve('thema=x')).toEqual({ error: 'thema: unbekannt (x)' });
    expect(resolve('saison=herbst&thema=dorffeste')).toHaveProperty('error');
    expect(resolve('saison=herbst&tags=kirtag')).toEqual({ error: 'saison oder tags, nicht beides' });
  });

  it('ohne die neuen Parameter bleibt alles unverändert', () => {
    const source = new URLSearchParams('category=Musik&bundesland=wien');
    const r = resolveListFilters(source, NOW);
    expect('params' in r && r.params).toBe(source);
  });
});

describe('placeId aus /places', () => {
  it('Gemeinde filtert wie ihre Seite: Bundesland, Name, Haupt-PLZ', () => {
    const eisenstadt = searchPlaces('Eisenstadt').find(p => p.kind === 'gemeinde')!;
    expect(params(`placeId=${eisenstadt.id}`)).toEqual({
      bundesland: 'burgenland',
      placeName: 'Eisenstadt',
      placePostalCode: '7000',
    });
  });

  it('Wien filtert allein über sein Bundesland, nicht über Name und PLZ 1010', () => {
    const wien = searchPlaces('Wien').find(p => p.id === 'g:90001')!;
    expect(params(`placeId=${encodeURIComponent(wien.id)}`)).toEqual({ bundesland: 'wien' });
  });

  it('Bezirk filtert über districts, geschrieben wie events.district', () => {
    const bezirk = searchPlaces('Neusiedl').find(p => p.kind === 'bezirk')!;
    expect(params(`placeId=${encodeURIComponent(bezirk.id)}`)).toEqual({
      bundesland: 'burgenland',
      districts: 'neusiedl am see',
    });
    // Stammdatei „Braunau“, Spalte „braunau am inn“
    const braunau = searchPlaces('Braunau').find(p => p.kind === 'bezirk')!;
    expect(params(`placeId=${encodeURIComponent(braunau.id)}`).districts).toBe('braunau am inn');
  });

  it('jeder Bezirk aus /places trifft genau einen kanonischen Bezirk', () => {
    const names = new Set(loadGemeindenMaster().map(g => g.bezirk));
    const bezirke = [...names].flatMap(n => searchPlaces(n, 20).filter(p => p.kind === 'bezirk' && p.bezirk === n));
    expect(bezirke.length).toBeGreaterThan(70);
    for (const p of bezirke) {
      const d = districtsOfBezirk(p);
      expect([p.id, d.length, d.every(isCanonicalDistrict)]).toEqual([p.id, 1, true]);
    }
  });

  it('Fehler: unbekannt, anderes Bundesland, doppelter Ortsfilter', () => {
    const id = searchPlaces('Eisenstadt')[0].id;
    expect(resolve('placeId=g:99999')).toEqual({ error: 'placeId: unbekannt (g:99999)' });
    expect(resolve(`placeId=${id}&bundesland=wien`)).toHaveProperty('error');
    expect(resolve(`placeId=${id}&placeName=Rust`)).toHaveProperty('error');
    expect(params(`placeId=${id}&bundesland=burgenland`).bundesland).toBe('burgenland');
  });
});

describe('hubs am Event', () => {
  it('Gemeinde trägt die ID aus /places, Bundesland seine ID', () => {
    const hubs = hubLinksFor({ postal_code: '7000', bundesland: 'burgenland', country: 'AT' });
    const eisenstadt = searchPlaces('7000')[0];
    expect(hubs.map(h => [h.kind, h.id])).toEqual([
      ['gemeinde', eisenstadt.id],
      ['bundesland', 'burgenland'],
    ]);
    expect(params(`placeId=${hubs[0].id}`).placeName).toBe(eisenstadt.name);
  });
});

describe('Blog-Knopf als Ziel', () => {
  const origin = 'https://lasstreffen.at';
  it('Listen, Karte, Bundesland, Thema, Festival', () => {
    expect(appTargetForPath('/entdecken', origin)).toEqual({ kind: 'events', query: {}, view: 'list' });
    expect(appTargetForPath('/map?bundesland=Kärnten&category=Musik', origin)).toEqual({
      kind: 'events', query: { bundesland: 'kaernten', category: 'Musik' }, view: 'map',
    });
    expect(appTargetForPath('/map?category=Kultur&region=Niederösterreich', origin)).toMatchObject({
      query: { bundesland: 'niederoesterreich' },
    });
    expect(appTargetForPath('/steiermark', origin)).toEqual({ kind: 'events', query: { bundesland: 'steiermark' }, view: 'list' });
    expect(appTargetForPath('/thema/kultur', origin)).toEqual({ kind: 'events', query: { category: 'Kultur & Bühne' }, view: 'list' });
    expect(appTargetForPath('/festivals/schubertiade', origin)).toEqual({ kind: 'festival', id: 'schubertiade' });
    expect(appTargetForPath('/entdecken?saison=herbst&bl=wien', origin)).toEqual({
      kind: 'events', query: { saison: 'herbst', bundesland: 'wien' }, view: 'list',
    });
  });

  it('ohne Entsprechung bleibt es die Website', () => {
    expect(appTargetForPath('/fuer-firmen', origin)).toEqual({ kind: 'web', url: 'https://lasstreffen.at/fuer-firmen' });
    expect(appTargetForPath('https://example.org/x', origin)).toEqual({ kind: 'web', url: 'https://example.org/x' });
  });

  it('jeder Knopf der Blog-Beiträge ergibt eine gültige Liste', () => {
    expect(ALL_POSTS.length).toBeGreaterThan(50);
    for (const post of ALL_POSTS) {
      const target = appTargetForPath(post.ctaLink, origin);
      if (target.kind !== 'events') continue;
      const r = resolveListFilters(new URLSearchParams(target.query), NOW);
      expect('error' in r ? `${post.slug}: ${r.error}` : 'ok').toBe('ok');
    }
  });
});
