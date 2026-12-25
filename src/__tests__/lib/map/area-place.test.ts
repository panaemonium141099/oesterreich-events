import { describe, expect, it } from 'vitest';
import { DISTRICTS_BY_BUNDESLAND } from '@/lib/districtsAT';
import { districtPolygons, gemeindePolygons } from '@/lib/map/area-place';
import { inArea, makeArea } from '@/lib/map/area';

describe('districtPolygons', () => {
  it('hat zu jedem Bezirk der Filter eine Fläche, außer in Wien', () => {
    const missing = Object.entries(DISTRICTS_BY_BUNDESLAND)
      .filter(([land]) => land !== 'wien')
      .flatMap(([land, districts]) => districts.filter((d) => !districtPolygons(d.name, [land])).map((d) => `${land}: ${d.name}`));
    expect(missing).toEqual([]);
  }, 20_000);

  it('Gmunden enthält Bad Ischl, aber nicht Vöcklabruck', () => {
    const area = makeArea('x', districtPolygons('Gmunden', ['oberoesterreich'])!);
    expect(inArea(area, 13.6225, 47.7115)).toBe(true);
    expect(inArea(area, 13.6561, 48.0086)).toBe(false);
  });

  it('„Eisenstadt" umfasst Stadt, Umgebung und Rust, wie die Spalte der Events', () => {
    const area = makeArea('x', districtPolygons('Eisenstadt', ['burgenland'])!);
    expect(inArea(area, 16.523, 47.846)).toBe(true);
    expect(inArea(area, 16.672, 47.801)).toBe(true);
  });

  it('kennt keine Wiener Bezirke', () => {
    expect(districtPolygons('1. Innere Stadt', ['wien'])).toBeNull();
  });
});

describe('gemeindePolygons', () => {
  it('unterscheidet gleiche Namen über Bundesland und PLZ', () => {
    expect(gemeindePolygons('Gmunden', 'oberoesterreich', '4810')).not.toBeNull();
    expect(gemeindePolygons('Gmunden', 'tirol', '4810')).toBeNull();
  });
});
