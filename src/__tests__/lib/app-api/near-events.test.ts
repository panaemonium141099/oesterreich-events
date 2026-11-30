import { describe, expect, it } from 'vitest';
import { DEFAULT_NEAR_CONFIG } from '@/lib/app-api/near';
import {
  decodeNearCursor,
  eventPrecision,
  nearEligible,
  parseNearRequest,
  planNearPage,
  snapshotFilter,
} from '@/lib/app-api/near-events';
import type { Event } from '@/types/events';
import { EISENSTADT, north, payloadOf, sid } from './near-fixture';

const q = (s: string) => new URLSearchParams(s);
const config = DEFAULT_NEAR_CONFIG;

describe('parseNearRequest', () => {
  it('ohne Position: kein Umkreis', () => {
    expect(parseNearRequest(q('category=Musik'), config)).toEqual({ near: null });
  });

  it('Standard-Umkreis ist die erste Stufe', () => {
    expect(parseNearRequest(q('lat=47.85&lng=16.52'), config)).toEqual({
      near: { lat: 47.85, lng: 16.52, radiusKm: 15, widen: true, sort: 'date' },
    });
  });

  it('liest Umkreis, Sortierung und widen', () => {
    expect(parseNearRequest(q('lat=47.85&lng=16.52&radiusKm=40&sort=distance&widen=false'), config)).toEqual({
      near: { lat: 47.85, lng: 16.52, radiusKm: 40, widen: false, sort: 'distance' },
    });
    expect(parseNearRequest(q('lat=47.85&lng=16.52&sort=relevance'), config)).toMatchObject({ near: { sort: 'score' } });
  });

  it('weist Unvollständiges und Unsinn ab', () => {
    expect(parseNearRequest(q('lat=47.85'), config)).toHaveProperty('error');
    expect(parseNearRequest(q('lat=52.5&lng=13.4'), config)).toHaveProperty('error');
    expect(parseNearRequest(q('lat=47.85&lng=16.52&radiusKm=500'), config)).toHaveProperty('error');
    expect(parseNearRequest(q('lat=47.85&lng=16.52&radiusKm=abc'), config)).toHaveProperty('error');
    expect(parseNearRequest(q('sort=distance'), config)).toHaveProperty('error');
    expect(parseNearRequest(q('radiusKm=10'), config)).toHaveProperty('error');
  });
});

describe('nearEligible und snapshotFilter', () => {
  it('Textsuche, Tags und Preisbetrag brauchen /api/events', () => {
    expect(nearEligible(q('category=Musik&dateFrom=2026-11-05'))).toBe(true);
    expect(nearEligible(q('search=jazz'))).toBe(false);
    expect(nearEligible(q('tags=jazz'))).toBe(false);
    expect(nearEligible(q('priceMax=20'))).toBe(false);
  });

  it('übersetzt Kategorien wie /api/events und ignoriert all', () => {
    expect(snapshotFilter(q('categories=music,Märkte %26 Feste&bundesland=all&priceTier=gratis'))).toMatchObject({
      categories: ['Musik', 'Märkte & Feste'],
      bundeslands: [],
      priceTiers: ['gratis'],
    });
  });
});

describe('planNearPage', () => {
  const points = Array.from({ length: 12 }, (_, i) => ({
    id: sid(i + 1),
    ...north(EISENSTADT, i + 1),
    category: ['Musik', 'Kultur & Bühne', 'Sport & Bewegung'][i % 3],
  }));
  const payload = payloadOf(points);
  const near = { ...EISENSTADT, radiusKm: 15, widen: true, sort: 'distance' as const };

  it('blättert über den Offset-Cursor, ohne Lücken und Doppelte', () => {
    const first = planNearPage(payload, {}, near, config, { offset: 0, limit: 5 });
    expect(first).toMatchObject({ total: 12, hasMore: true, nextCursor: 'o5' });
    const second = planNearPage(payload, {}, near, config, { offset: decodeNearCursor(first.nextCursor)!, limit: 10 });
    expect(second).toMatchObject({ hasMore: false, nextCursor: null });
    const ids = [...first.indices, ...second.indices].map(i => payload.ids[i]);
    expect(ids).toEqual(points.map(p => p.id));
    expect(first.scope).toMatchObject({ usedKm: 15, widened: false });
  });
});

describe('eventPrecision', () => {
  it('folgt der Ortsregel (gating.ts), unabhängig vom Schalter', () => {
    const base = { latitude: 47.8, longitude: 16.5 } as Event;
    expect(eventPrecision({ ...base, location_status: 'venue_confirmed' } as Event)).toBe('exact');
    expect(eventPrecision({ ...base, location_status: 'municipality_only' } as Event)).toBe('municipality');
    expect(eventPrecision({ ...base, location_resolution: { allowed: { pin: true } } } as Event)).toBe('exact');
  });
});
