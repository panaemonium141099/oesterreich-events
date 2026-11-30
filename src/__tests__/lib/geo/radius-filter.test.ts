import { describe, expect, it } from 'vitest';
import {
  RADIUS_DEFAULT_KM,
  inRadiusBands,
  parseNear,
  radiusBands,
  radiusBbox,
  radiusOrClause,
} from '@/lib/geo/radius-filter';
import { distanceKm } from '@/lib/geolocation';

const GRAZ = { lat: 47.071, lng: 15.439 };

describe('parseNear', () => {
  it('liest Punkt und Radius, rundet den Punkt auf drei Stellen', () => {
    expect(parseNear('47.07076123,15.43950456', '10')).toEqual({ lat: 47.071, lng: 15.44, km: 10 });
  });

  it('nimmt 25 km ohne Radius und begrenzt auf 1 bis 100 km', () => {
    expect(parseNear('47,15', null)?.km).toBe(RADIUS_DEFAULT_KM);
    expect(parseNear('47,15', 'viel')?.km).toBe(RADIUS_DEFAULT_KM);
    expect(parseNear('47,15', '0.2')?.km).toBe(1);
    expect(parseNear('47,15', '5000')?.km).toBe(100);
  });

  it('verwirft alles, was kein Punkt ist', () => {
    for (const raw of [null, '', '47', '47,', 'a,b', '47,15,3', '95,15', '47,181']) {
      expect(parseNear(raw, '10')).toBeNull();
    }
  });
});

describe('Kreis als Streifen', () => {
  const near = { ...GRAZ, km: 10 };

  it('weicht am Rand höchstens sechs Prozent vom Kreis ab', () => {
    // Raster über das umschließende Rechteck: wer klar drin ist, muss
    // treffen; wer klar draußen ist, darf nicht treffen.
    const [south, west, north, east] = radiusBbox(near);
    let inside = 0;
    for (let i = 0; i <= 80; i++) {
      for (let j = 0; j <= 80; j++) {
        const lat = south + ((north - south) * i) / 80;
        const lng = west + ((east - west) * j) / 80;
        const d = distanceKm(near.lat, near.lng, lat, lng);
        const hit = inRadiusBands(near, lat, lng);
        if (d <= near.km * 0.94) expect(hit, `${d.toFixed(2)} km sollte drin sein`).toBe(true);
        if (d >= near.km * 1.06) expect(hit, `${d.toFixed(2)} km sollte draußen sein`).toBe(false);
        if (hit) inside++;
      }
    }
    // Fläche Kreis / Fläche Rechteck = π/4 ≈ 0,785
    expect(inside / (81 * 81)).toBeGreaterThan(0.74);
    expect(inside / (81 * 81)).toBeLessThan(0.82);
  });

  it('liegt ganz im Rechteck, das als Vorfilter dient', () => {
    const [south, west, north, east] = radiusBbox(near);
    for (const band of radiusBands(near)) {
      expect(band.south).toBeGreaterThanOrEqual(south - 1e-9);
      expect(band.north).toBeLessThanOrEqual(north + 1e-9);
      expect(band.west).toBeGreaterThanOrEqual(west);
      expect(band.east).toBeLessThanOrEqual(east);
    }
  });

  it('schreibt je Streifen ein and(…) über latitude und longitude', () => {
    const clause = radiusOrClause(near, 4);
    const parts = clause.split('),and(');
    expect(parts).toHaveLength(4);
    expect(clause).toMatch(/^and\(latitude\.gte\.\d+\.\d{5},latitude\.lt\.\d+\.\d{5},longitude\.gte\.\d+\.\d{5},longitude\.lte\.\d+\.\d{5}\)/);
    // Nur das oberste Band schließt seinen Rand ein.
    expect(clause.match(/latitude\.lte\./g)).toHaveLength(1);
    expect(clause.endsWith(')')).toBe(true);
  });

  it('bleibt bei 100 km und 20 Streifen weit unter der URL-Grenze', () => {
    expect(radiusOrClause({ ...GRAZ, km: 100 }).length).toBeLessThan(2500);
  });
});
