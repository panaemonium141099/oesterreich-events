/**
 * Flächen-Geometrie für Ortsgrenzen: Punkt in Fläche, Linien vereinfachen,
 * Nachbarflächen zu einer verschmelzen. Koordinaten sind `[lng, lat]` in
 * Grad (WGS84), wie in GeoJSON.
 *
 * Pur, ohne I/O. Genutzt vom Build der Grenz-Datei
 * (`src/scripts/build-gemeinde-grenzen.ts`) und von `place-boundary.ts`.
 */

export type Position = [number, number];
/** Geschlossene Linie: der letzte Punkt gleicht dem ersten. */
export type Ring = Position[];
/** Fläche: der erste Ring ist der Rand, weitere sind Löcher. */
export type Polygon = Ring[];
export type MultiPolygon = Polygon[];

/** Liegt der Punkt im Ring (Strahl nach Osten, gerade/ungerade)? */
export function pointInRing(lng: number, lat: number, ring: Ring): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i];
    const [xj, yj] = ring[j];
    if (yi > lat !== yj > lat && lng < ((xj - xi) * (lat - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

/** Liegt der Punkt in der Fläche (im Rand eines Polygons, aber in keinem Loch)? */
export function pointInMultiPolygon(lng: number, lat: number, polygons: MultiPolygon): boolean {
  return polygons.some(([outer, ...holes]) => pointInRing(lng, lat, outer) && !holes.some(hole => pointInRing(lng, lat, hole)));
}

/** Fläche eines Rings in Quadratgrad, ohne Vorzeichen (nur zum Vergleichen und Aussieben). */
export function ringArea(ring: Ring): number {
  let sum = 0;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    sum += (ring[j][0] - ring[i][0]) * (ring[j][1] + ring[i][1]);
  }
  return Math.abs(sum) / 2;
}

/** Rahmen einer Fläche: West, Süd, Ost, Nord. */
export function boundsOf(polygons: MultiPolygon): [number, number, number, number] {
  let west = Infinity;
  let south = Infinity;
  let east = -Infinity;
  let north = -Infinity;
  for (const polygon of polygons) {
    for (const [lng, lat] of polygon[0]) {
      if (lng < west) west = lng;
      if (lng > east) east = lng;
      if (lat < south) south = lat;
      if (lat > north) north = lat;
    }
  }
  return [west, south, east, north];
}

/**
 * Abstand eines Punkts von der Strecke a–b, in Grad Breite. Die Länge wird
 * mit dem Kosinus der Breite gestaucht, damit Ost-West und Nord-Süd gleich
 * zählen (in Österreich ist ein Längengrad rund zwei Drittel so breit).
 */
function distanceToSegment(p: Position, a: Position, b: Position, scale: number): number {
  const px = p[0] * scale;
  const ax = a[0] * scale;
  const bx = b[0] * scale;
  const dx = bx - ax;
  const dy = b[1] - a[1];
  const length = dx * dx + dy * dy;
  const t = length === 0 ? 0 : Math.max(0, Math.min(1, ((px - ax) * dx + (p[1] - a[1]) * dy) / length));
  return Math.hypot(px - (ax + t * dx), p[1] - (a[1] + t * dy));
}

/** Douglas-Peucker über eine offene Linie: Punkte, die näher als `tolerance` an der Sehne liegen, fallen weg. */
function simplifyLine(points: Position[], tolerance: number, scale: number): Position[] {
  if (points.length <= 2) return points;
  const keep = new Uint8Array(points.length);
  keep[0] = 1;
  keep[points.length - 1] = 1;
  const stack: [number, number][] = [[0, points.length - 1]];
  while (stack.length > 0) {
    const [from, to] = stack.pop()!;
    let worst = -1;
    let worstDistance = tolerance;
    for (let i = from + 1; i < to; i++) {
      const d = distanceToSegment(points[i], points[from], points[to], scale);
      if (d > worstDistance) {
        worstDistance = d;
        worst = i;
      }
    }
    if (worst < 0) continue;
    keep[worst] = 1;
    stack.push([from, worst], [worst, to]);
  }
  return points.filter((_, i) => keep[i] === 1);
}

/**
 * Ring vereinfachen (`tolerance` in Grad Breite, 0.0001 sind rund 11 m). Der
 * Ring wird an seinem Anfang und am davon fernsten Punkt geteilt und beide
 * Hälften einzeln vereinfacht; so bleibt er geschlossen. null, wenn weniger
 * als ein Dreieck übrig bleibt.
 */
export function simplifyRing(ring: Ring, tolerance: number): Ring | null {
  const open = ring.slice(0, -1);
  if (open.length < 3) return null;
  const scale = Math.cos((open[0][1] * Math.PI) / 180);
  let far = 0;
  let farDistance = -1;
  for (let i = 1; i < open.length; i++) {
    const d = Math.hypot((open[i][0] - open[0][0]) * scale, open[i][1] - open[0][1]);
    if (d > farDistance) {
      farDistance = d;
      far = i;
    }
  }
  const first = simplifyLine(open.slice(0, far + 1), tolerance, scale);
  const second = simplifyLine([...open.slice(far), open[0]], tolerance, scale);
  const out = [...first, ...second.slice(1)];
  return out.length >= 4 ? out : null;
}

/**
 * Fläche vereinfachen: jeder Ring für sich; Ringe, die zu klein werden
 * (unter `minArea` Quadratgrad) oder zusammenfallen, entfallen. Fällt der
 * Rand eines Polygons weg, entfällt es mit seinen Löchern.
 */
export function simplifyMultiPolygon(polygons: MultiPolygon, tolerance: number, minArea = 0): MultiPolygon {
  const out: MultiPolygon = [];
  for (const [outer, ...holes] of polygons) {
    const edge = simplifyRing(outer, tolerance);
    if (!edge || ringArea(edge) < minArea) continue;
    const kept = holes
      .map(hole => simplifyRing(hole, tolerance))
      .filter((hole): hole is Ring => hole !== null && ringArea(hole) >= minArea);
    out.push([edge, ...kept]);
  }
  return out;
}

const key = (p: Position) => `${p[0]},${p[1]}`;

/**
 * Nachbarflächen zu einer verschmelzen (Bezirk aus Gemeinden, Wien aus
 * seinen Bezirken). Voraussetzung: gemeinsame Grenzen haben in beiden
 * Flächen dieselben Stützpunkte, wie in einem amtlichen Datensatz aus einer
 * Topologie. Eine Kante, die in zwei Flächen vorkommt, ist dann eine innere
 * Grenze und fällt weg; die übrigen Kanten werden zu Ringen verkettet und
 * nach ihrer Schachtelung zu Rändern und Löchern geordnet.
 *
 * Gezählt wird gerade/ungerade: außen ist eine Kante, die ungerade oft
 * vorkommt. Auf zehn Meter gerundete Grenzen laufen stellenweise auf
 * derselben Kante hin und zurück (ein „Stachel", Kante doppelt im selben
 * Ring); solche Paare heben sich auf wie eine gemeinsame Grenze.
 */
export function dissolve(parts: MultiPolygon[]): MultiPolygon {
  // Kanten zählen, ohne Richtung.
  const count = new Map<string, number>();
  const edgeKey = (a: Position, b: Position) => (key(a) < key(b) ? `${key(a)}|${key(b)}` : `${key(b)}|${key(a)}`);
  const edges: [Position, Position][] = [];
  for (const polygons of parts) {
    for (const polygon of polygons) {
      for (const ring of polygon) {
        for (let i = 0; i < ring.length - 1; i++) {
          const a = ring[i];
          const b = ring[i + 1];
          if (a[0] === b[0] && a[1] === b[1]) continue;
          const k = edgeKey(a, b);
          count.set(k, (count.get(k) ?? 0) + 1);
          edges.push([a, b]);
        }
      }
    }
  }

  // Außenkanten (ungerade oft vorhanden) je Endpunkt merken, jede einmal.
  const neighbours = new Map<string, Position[]>();
  const link = (from: Position, to: Position) => {
    const list = neighbours.get(key(from));
    if (list) list.push(to);
    else neighbours.set(key(from), [to]);
  };
  for (const [a, b] of edges) {
    const k = edgeKey(a, b);
    if ((count.get(k) ?? 0) % 2 === 0) continue;
    count.set(k, 0);
    link(a, b);
    link(b, a);
  }

  // Kanten zu geschlossenen Ringen verketten; jede Kante wird einmal verbraucht.
  const take = (from: Position, to: Position) => {
    const list = neighbours.get(key(from))!;
    list.splice(list.findIndex(p => p[0] === to[0] && p[1] === to[1]), 1);
  };
  const rings: Ring[] = [];
  for (const [startKey, list] of neighbours) {
    while (list.length > 0) {
      const start = startKey.split(',').map(Number) as Position;
      const ring: Ring = [start];
      let current = start;
      for (;;) {
        const next = neighbours.get(key(current))?.[0];
        if (!next) break;
        take(current, next);
        take(next, current);
        ring.push(next);
        current = next;
        if (key(current) === startKey) break;
      }
      if (ring.length >= 4 && key(ring[ring.length - 1]) === startKey) rings.push(ring);
    }
  }

  // Schachtelung: ein Ring in ungerade vielen anderen ist ein Loch und gehört
  // zum kleinsten Rand, der ihn umschließt.
  const depthOf = (ring: Ring) => rings.filter(other => other !== ring && pointInRing(ring[0][0], ring[0][1], other));
  const outers = rings.filter(ring => depthOf(ring).length % 2 === 0);
  const polygons = new Map<Ring, Polygon>(outers.map(ring => [ring, [ring]]));
  for (const ring of rings) {
    const around = depthOf(ring);
    if (around.length % 2 === 0) continue;
    const parent = around.filter(other => polygons.has(other)).sort((a, b) => ringArea(a) - ringArea(b))[0];
    if (parent) polygons.get(parent)!.push(ring);
  }
  return [...polygons.values()].sort((a, b) => ringArea(b[0]) - ringArea(a[0]));
}
