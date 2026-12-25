import { describe, expect, it } from 'vitest';
import { inArea, makeArea, maskPolygons } from '@/lib/map/area';
import type { Polygon, Ring } from '@/lib/geo/polygon';

const square = (min: number, max: number): Ring => [[min, min], [max, min], [max, max], [min, max], [min, min]];
/** Land mit Loch, wie Niederösterreich um Wien. */
const land: Polygon = [square(0, 10), square(4, 6)];
const city: Polygon = [square(4, 6)];

describe('inArea', () => {
  const area = makeArea('a', [land]);
  it('trennt innen, außen und das Loch', () => {
    expect(inArea(area, 1, 1)).toBe(true);
    expect(inArea(area, 11, 1)).toBe(false);
    expect(inArea(area, 5, 5)).toBe(false);
  });
  it('ein Event ohne Position liegt in keinem Bereich', () => {
    expect(inArea(area, null, 1)).toBe(false);
    expect(inArea(area, 1, undefined)).toBe(false);
  });
  it('kennt seinen Rahmen: West, Süd, Ost, Nord', () => {
    expect(area.bbox).toEqual([0, 0, 10, 10]);
  });
});

describe('maskPolygons', () => {
  it('spart den Bereich aus und dunkelt sein Loch wieder ab', () => {
    const mask = maskPolygons([land]);
    expect(mask[0]).toHaveLength(2);
    expect(mask[0][1]).toBe(land[0]);
    expect(mask.slice(1)).toEqual([[land[1]]]);
  });
  it('lässt das Loch hell, wenn es selbst gewählt ist', () => {
    expect(maskPolygons([land, city])).toHaveLength(1);
  });
});
