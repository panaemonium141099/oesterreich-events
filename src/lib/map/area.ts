/**
 * Gewählter Bereich der Karte (Land, Bundesland, Bezirk, Gemeinde): seine
 * Fläche wird umrandet, alles außerhalb abgedunkelt, wie in der App. Pur.
 */
import { boundsOf, pointInMultiPolygon, pointInRing, type MultiPolygon, type Polygon, type Ring } from '@/lib/geo/polygon';

export interface MapArea {
  /** Eindeutig je Auswahl: wechselt sie, fährt die Karte hin. */
  key: string;
  polygons: MultiPolygon;
  /** West, Süd, Ost, Nord. */
  bbox: [number, number, number, number];
  /** Namensnennung der Grenzen (HTML erlaubt), falls ihre Quelle sie verlangt. */
  attribution?: string;
  /** Ganzes Land ohne Filter: nur angedeutet. */
  overview?: boolean;
}

/** Fläche eines GeoJSON-Features, egal ob Polygon oder MultiPolygon. */
export function featurePolygons(feature: { geometry: { type: string; coordinates: unknown } }): MultiPolygon {
  return feature.geometry.type === 'MultiPolygon'
    ? (feature.geometry.coordinates as MultiPolygon)
    : [feature.geometry.coordinates as Polygon];
}

export function makeArea(key: string, polygons: MultiPolygon, extra: Pick<MapArea, 'attribution' | 'overview'> = {}): MapArea {
  return { key, polygons, bbox: boundsOf(polygons), ...extra };
}

export function inArea(area: Pick<MapArea, 'polygons' | 'bbox'>, lng: number | null | undefined, lat: number | null | undefined): boolean {
  if (lng == null || lat == null) return false;
  const [west, south, east, north] = area.bbox;
  return lng >= west && lng <= east && lat >= south && lat <= north && pointInMultiPolygon(lng, lat, area.polygons);
}

const WORLD: Ring = [[-180, -85], [180, -85], [180, 85], [-180, 85], [-180, -85]];

/** Punkt innerhalb eines Rings, grob: der Schnitt seiner Ecken, sonst die erste. */
function insidePoint(ring: Ring): [number, number] {
  const n = ring.length - 1;
  const lng = ring.slice(0, n).reduce((s, p) => s + p[0], 0) / n;
  const lat = ring.slice(0, n).reduce((s, p) => s + p[1], 0) / n;
  return pointInRing(lng, lat, ring) ? [lng, lat] : ring[0];
}

/** Größe des Rahmens, zum Vergleich zweier Ringe. */
function extent(ring: Ring): number {
  const [west, south, east, north] = boundsOf([[ring]]);
  return (east - west) * (north - south);
}

/** Liegt der Teil im Loch? Der Punkt allein reicht nicht: Niederösterreichs Mitte liegt in Wien. */
function fillsHole(outer: Ring, hole: Ring): boolean {
  const [lng, lat] = insidePoint(outer);
  return extent(outer) <= extent(hole) * 1.05 && pointInRing(lng, lat, hole);
}

/**
 * Fläche außerhalb des Bereichs: die Welt mit einem Loch je Teil. Löcher des
 * Bereichs (Wien in Niederösterreich) gehören wieder zum Außen, außer ein
 * anderer gewählter Teil füllt sie (Wien und Niederösterreich zusammen).
 */
export function maskPolygons(polygons: MultiPolygon): MultiPolygon {
  const outers = polygons.map(([outer]) => outer);
  const holes = polygons.flatMap(([, ...rest]) => rest);
  // Ein Teil im Loch eines anderen ist über dessen Rand schon frei.
  const nested = (outer: Ring) => holes.some((hole) => fillsHole(outer, hole));
  const filled = (hole: Ring) => outers.some((outer) => fillsHole(outer, hole));
  return [
    [WORLD, ...outers.filter((o) => !nested(o))],
    ...holes.filter((h) => !filled(h)).map((h): Polygon => [h]),
  ];
}
