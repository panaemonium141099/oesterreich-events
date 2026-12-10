import { describe, expect, it } from 'vitest';
import { NextRequest } from 'next/server';
import { GET } from '@/app/api/app/v1/places/boundary/route';
import { BOUNDARY_ATTRIBUTION, boundaryPlaceIds, placeBoundary } from '@/lib/app-api/place-boundary';
import { allPlaces } from '@/lib/app-api/places';
import { pointInMultiPolygon } from '@/lib/geo/polygon';

const inside = (id: string, lat: number, lng: number) => pointInMultiPolygon(lng, lat, placeBoundary(id)!.geometry.coordinates);

describe('placeBoundary', () => {
  it('Gemeinde: Fläche, Rahmen, Quelle und Gebietsstand', () => {
    const boundary = placeBoundary('g:10101')!;
    expect(boundary.placeId).toBe('g:10101');
    expect(boundary.geometry.type).toBe('MultiPolygon');
    expect(boundary.attribution).toBe(BOUNDARY_ATTRIBUTION);
    expect(boundary.stand).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    // Schloss Esterházy liegt in Eisenstadt, Neusiedl am See nicht.
    expect(inside('g:10101', 47.8478, 16.5186)).toBe(true);
    expect(inside('g:10101', 47.9486, 16.8431)).toBe(false);
    const [west, south, east, north] = boundary.bbox;
    expect(west).toBeLessThan(16.5186);
    expect(east).toBeGreaterThan(16.5186);
    expect(south).toBeLessThan(47.8478);
    expect(north).toBeGreaterThan(47.8478);
  });

  it('Wien ist eine Fläche aus seinen 23 Bezirken', () => {
    const wien = placeBoundary('g:90001')!;
    expect(wien.geometry.coordinates).toHaveLength(1);
    // Stephansplatz (1.) und Seestadt Aspern (22.) drin, Schwechat nicht.
    expect(inside('g:90001', 48.2085, 16.3731)).toBe(true);
    expect(inside('g:90001', 48.2256, 16.5083)).toBe(true);
    expect(inside('g:90001', 48.1409, 16.4786)).toBe(false);
  });

  it('Bezirk: die verschmolzene Fläche seiner Gemeinden', () => {
    // Neusiedl am See und Frauenkirchen liegen im Bezirk, Eisenstadt nicht.
    expect(inside('b:burgenland:neusiedl-am-see', 47.9486, 16.8431)).toBe(true);
    expect(inside('b:burgenland:neusiedl-am-see', 47.8367, 16.9256)).toBe(true);
    expect(inside('b:burgenland:neusiedl-am-see', 47.8478, 16.5186)).toBe(false);
  });

  it('unbekannte ID: keine Grenze', () => {
    expect(placeBoundary('g:00000')).toBeNull();
    expect(placeBoundary('')).toBeNull();
  });

  it('jeder Ort der Ortssuche hat eine Grenze, und keine Grenze steht ohne Ort da', () => {
    const places = allPlaces().map(p => p.id).sort();
    expect(boundaryPlaceIds().sort()).toEqual(places);
  });

  it('jede Fläche ist geschlossen, hat Substanz und bleibt klein genug für eine Antwort', () => {
    for (const id of boundaryPlaceIds()) {
      const { coordinates } = placeBoundary(id)!.geometry;
      let points = 0;
      for (const polygon of coordinates) {
        for (const ring of polygon) {
          expect(ring.length, id).toBeGreaterThanOrEqual(4);
          expect(ring[ring.length - 1], id).toEqual(ring[0]);
          points += ring.length;
        }
      }
      expect(points, id).toBeLessThan(1500);
    }
  });
});

describe('GET /api/app/v1/places/boundary', () => {
  const get = (query: string) => GET(new NextRequest(`https://lasstreffen.at/api/app/v1/places/boundary${query}`));

  it('liefert die Grenze und lässt sie lange cachen', async () => {
    const response = await get('?id=g:10101');
    expect(response.status).toBe(200);
    expect(response.headers.get('Cache-Control')).toContain('public');
    const { boundary } = await response.json();
    expect(boundary.placeId).toBe('g:10101');
    expect(boundary.geometry.coordinates.length).toBeGreaterThan(0);
    expect(boundary.attribution).toContain('Statistik Austria');
  });

  it('ohne ID 400, unbekannter Ort 404', async () => {
    expect((await get('')).status).toBe(400);
    expect((await get('?id=g:00000')).status).toBe(404);
    expect((await get('?id=unsinn')).status).toBe(404);
  });
});
