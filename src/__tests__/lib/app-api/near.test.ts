import { describe, expect, it } from 'vitest';
import {
  DEFAULT_NEAR_CONFIG,
  decodeNearCursor,
  distancesFrom,
  diversify,
  encodeNearCursor,
  filterPoints,
  haversineKm,
  nearConfig,
  pointPrecision,
  sortPoints,
  widenScope,
} from '@/lib/app-api/near';
import { EISENSTADT, north, payloadOf, sid, type FixturePoint } from './near-fixture';

const CATS = ['Musik', 'Kultur & Bühne', 'Märkte & Feste', 'Sport & Bewegung'];

/** `count` Events im Abstand `km`, Kategorien reihum aus `cats`. */
function ring(start: number, count: number, km: number, cats = CATS, over: Partial<FixturePoint> = {}): FixturePoint[] {
  return Array.from({ length: count }, (_, i) => ({
    id: sid(start + i),
    ...north(EISENSTADT, km),
    category: cats[i % cats.length],
    ...over,
  }));
}

describe('nearConfig', () => {
  it('liest Stufen und Schwellen aus der Umgebung', () => {
    expect(nearConfig({ APP_NEAR_STEPS_KM: '20, 10,40', APP_NEAR_MIN_EVENTS: '5', APP_NEAR_MIN_CATEGORIES: '2' })).toEqual({
      stepsKm: [10, 20, 40],
      minEvents: 5,
      minCategories: 2,
      maxRadiusKm: 100,
    });
  });

  it('fällt bei Unsinn auf den Standard zurück', () => {
    expect(nearConfig({ APP_NEAR_STEPS_KM: 'x,-3', APP_NEAR_MIN_EVENTS: '0' })).toEqual(DEFAULT_NEAR_CONFIG);
  });
});

describe('Geometrie', () => {
  it('rechnet Entfernungen in km', () => {
    const p = north(EISENSTADT, 12);
    expect(haversineKm(EISENSTADT.lat, EISENSTADT.lng, p.lat, p.lng)).toBeCloseTo(12, 1);
  });
});

describe('filterPoints', () => {
  const payload = payloadOf([
    { id: sid(1), ...EISENSTADT, category: 'Musik', day: '2026-11-05', bundesland: 'burgenland', flags: 8 },
    { id: sid(2), ...EISENSTADT, category: 'Märkte & Feste', day: '2026-11-07', bundesland: 'wien', district: 'Wien' },
    { id: sid(3), ...EISENSTADT, category: 'Musik', day: '2026-11-09', bundesland: 'burgenland', flags: 4 },
  ]);
  const ids = (idx: number[]) => idx.map(i => payload.ids[i]);

  it('filtert nach Wiener Tag, Kategorie und Bundesland', () => {
    expect(ids(filterPoints(payload, { dateFrom: '2026-11-06', dateTo: '2026-11-09' }))).toEqual([sid(2), sid(3)]);
    expect(ids(filterPoints(payload, { categories: ['Musik'], bundeslands: ['burgenland'] }))).toEqual([sid(1), sid(3)]);
    expect(ids(filterPoints(payload, { districts: ['wien'] }))).toEqual([sid(2)]);
  });

  it('kennt gratis und Familie aus den Flags', () => {
    expect(ids(filterPoints(payload, { free: true }))).toEqual([sid(1)]);
    expect(ids(filterPoints(payload, { familyFriendly: true }))).toEqual([sid(3)]);
  });

  it('ein unbekannter Wert liefert nichts statt alles', () => {
    expect(filterPoints(payload, { categories: ['Gibt es nicht'] })).toEqual([]);
  });

  it('lässt ausgeschlossene Events weg', () => {
    expect(ids(filterPoints(payload, { excludeIds: new Set([sid(1)]) }))).toEqual([sid(2), sid(3)]);
  });
});

describe('widenScope', () => {
  const config = DEFAULT_NEAR_CONFIG;

  it('bleibt im verlangten Umkreis, wenn genug und vielfältig genug da ist', () => {
    const payload = payloadOf(ring(1, 8, 5));
    const dist = distancesFrom(payload, EISENSTADT.lat, EISENSTADT.lng);
    const { scope, indices } = widenScope(payload, filterPoints(payload, {}), dist, { config, requestedKm: 15 });
    expect(scope).toMatchObject({ requestedKm: 15, usedKm: 15, widened: false, level: 'radius', label: 'im Umkreis von 15 km' });
    expect(indices).toHaveLength(8);
  });

  it('erweitert auf die nächste Stufe, bis genug Events da sind', () => {
    const payload = payloadOf([...ring(1, 4, 5), ...ring(100, 4, 25), ...ring(200, 10, 50)]);
    const dist = distancesFrom(payload, EISENSTADT.lat, EISENSTADT.lng);
    const { scope, indices } = widenScope(payload, filterPoints(payload, {}), dist, { config, requestedKm: 15 });
    expect(scope).toMatchObject({ usedKm: 30, widened: true, label: 'im Umkreis von 30 km' });
    expect(indices).toHaveLength(8);
  });

  it('erweitert auch, wenn alles aus einer Kategorie kommt', () => {
    const payload = payloadOf([...ring(1, 10, 5, ['Musik']), ...ring(100, 3, 40, ['Sport & Bewegung', 'Kultur & Bühne'])]);
    const dist = distancesFrom(payload, EISENSTADT.lat, EISENSTADT.lng);
    const { scope } = widenScope(payload, filterPoints(payload, {}), dist, { config, requestedKm: 15 });
    expect(scope.usedKm).toBe(60);
  });

  it('verlangt nicht mehr Kategorien, als gefiltert wurden', () => {
    const payload = payloadOf(ring(1, 8, 5, ['Musik']));
    const dist = distancesFrom(payload, EISENSTADT.lat, EISENSTADT.lng);
    const { scope } = widenScope(payload, filterPoints(payload, {}), dist, {
      config,
      requestedKm: 15,
      filteredCategoryCount: 1,
    });
    expect(scope).toMatchObject({ usedKm: 15, widened: false });
  });

  it('geht über das Bundesland zum ganzen Land', () => {
    const near = ring(1, 3, 5);
    const sameLand = ring(100, 6, 90, CATS, { bundesland: 'burgenland' });
    const elsewhere = ring(200, 20, 150, CATS, { bundesland: 'tirol' });
    const payload = payloadOf([...near, ...sameLand, ...elsewhere]);
    const dist = distancesFrom(payload, EISENSTADT.lat, EISENSTADT.lng);
    const cands = filterPoints(payload, {});

    const bl = widenScope(payload, cands, dist, { config, requestedKm: 15, homeBundesland: 'burgenland' });
    expect(bl.scope).toMatchObject({
      level: 'bundesland',
      bundesland: 'burgenland',
      usedKm: null,
      label: 'in Burgenland und im Umkreis von 60 km',
    });
    expect(bl.indices).toHaveLength(9);

    const land = widenScope(payload, cands, dist, { config, requestedKm: 15 });
    expect(land.scope).toMatchObject({ level: 'country', label: 'in ganz Österreich' });
    expect(land.indices).toHaveLength(29);
  });

  it('erweitert nie mit widen=false', () => {
    const payload = payloadOf([...ring(1, 2, 5), ...ring(100, 20, 40)]);
    const dist = distancesFrom(payload, EISENSTADT.lat, EISENSTADT.lng);
    const { scope, indices } = widenScope(payload, filterPoints(payload, {}), dist, { config, requestedKm: 15, widen: false });
    expect(scope).toMatchObject({ usedKm: 15, widened: false });
    expect(indices).toHaveLength(2);
  });
});

describe('sortPoints', () => {
  const payload = payloadOf([
    { id: sid(1), ...north(EISENSTADT, 20), day: '2026-11-05', score: 10 },
    { id: sid(2), ...north(EISENSTADT, 5), day: '2026-11-06', score: 70 },
    { id: sid(3), ...north(EISENSTADT, 2), day: '2026-11-05', score: 30 },
  ]);
  const dist = distancesFrom(payload, EISENSTADT.lat, EISENSTADT.lng);
  const ids = (idx: number[]) => idx.map(i => payload.ids[i]);

  it('Termin: Tag, dann das Nächste zuerst', () => {
    expect(ids(sortPoints(payload, [0, 1, 2], 'date', dist))).toEqual([sid(3), sid(1), sid(2)]);
  });
  it('Entfernung', () => {
    expect(ids(sortPoints(payload, [0, 1, 2], 'distance', dist))).toEqual([sid(3), sid(2), sid(1)]);
  });
  it('Score', () => {
    expect(ids(sortPoints(payload, [0, 1, 2], 'score', dist))).toEqual([sid(2), sid(3), sid(1)]);
  });
});

describe('diversify', () => {
  it('höchstens zwei derselben Kategorie hintereinander', () => {
    const out = diversify(['M1', 'M2', 'M3', 'M4', 'K1', 'S1'], x => x[0]);
    expect(out).toEqual(['M1', 'M2', 'K1', 'M3', 'M4', 'S1']);
  });
  it('hört nach limit Einträgen auf', () => {
    expect(diversify(['M1', 'M2', 'M3', 'K1', 'S1'], x => x[0], 2, 3)).toEqual(['M1', 'M2', 'K1']);
  });
  it('lässt die Reihenfolge, wenn nichts anderes übrig ist', () => {
    expect(diversify(['M1', 'M2', 'M3'], x => x[0])).toEqual(['M1', 'M2', 'M3']);
  });
});

describe('Cursor und Genauigkeit', () => {
  it('Cursor hin und zurück, fremde Cursor sind null', () => {
    expect(decodeNearCursor(encodeNearCursor(30))).toBe(30);
    expect(decodeNearCursor(null)).toBe(0);
    expect(decodeNearCursor('3f2a-uuid')).toBeNull();
  });
  it('Bit 16 heißt Gemeinde-Mittelpunkt', () => {
    const payload = payloadOf([{ id: sid(1), ...EISENSTADT, flags: 16 }, { id: sid(2), ...EISENSTADT }]);
    expect(pointPrecision(payload, 0)).toBe('municipality');
    expect(pointPrecision(payload, 1)).toBe('exact');
  });
});
