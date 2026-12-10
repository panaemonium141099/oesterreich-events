import { describe, expect, it } from 'vitest';
import {
  boundsOf,
  dissolve,
  pointInMultiPolygon,
  ringArea,
  simplifyMultiPolygon,
  simplifyRing,
  type MultiPolygon,
  type Ring,
} from '@/lib/geo/polygon';

/** Rechteck als geschlossener Ring, gegen den Uhrzeigersinn. */
const rect = (west: number, south: number, east: number, north: number): Ring => [
  [west, south],
  [east, south],
  [east, north],
  [west, north],
  [west, south],
];

describe('pointInMultiPolygon', () => {
  const withHole: MultiPolygon = [[rect(0, 0, 10, 10), rect(4, 4, 6, 6)]];

  it('innen ja, außen nein', () => {
    expect(pointInMultiPolygon(1, 1, withHole)).toBe(true);
    expect(pointInMultiPolygon(11, 1, withHole)).toBe(false);
  });

  it('ein Loch gehört nicht zur Fläche', () => {
    expect(pointInMultiPolygon(5, 5, withHole)).toBe(false);
  });

  it('mehrere Teilflächen zählen einzeln', () => {
    const two: MultiPolygon = [[rect(0, 0, 1, 1)], [rect(5, 5, 6, 6)]];
    expect(pointInMultiPolygon(5.5, 5.5, two)).toBe(true);
    expect(pointInMultiPolygon(3, 3, two)).toBe(false);
  });
});

describe('boundsOf und ringArea', () => {
  it('Rahmen über alle Teilflächen: West, Süd, Ost, Nord', () => {
    expect(boundsOf([[rect(2, 3, 4, 5)], [rect(-1, 0, 1, 1)]])).toEqual([-1, 0, 4, 5]);
  });

  it('Fläche ohne Vorzeichen', () => {
    expect(ringArea(rect(0, 0, 2, 3))).toBe(6);
    expect(ringArea([...rect(0, 0, 2, 3)].reverse())).toBe(6);
  });
});

describe('simplifyRing', () => {
  it('Punkte auf einer Geraden fallen weg, die Ecken bleiben', () => {
    const ring: Ring = [
      [0, 0], [1, 0], [2, 0], [3, 0], [4, 0],
      [4, 1], [4, 2], [4, 3], [4, 4],
      [2, 4.00001], [0, 4],
      [0, 2], [0, 0],
    ];
    const simple = simplifyRing(ring, 0.001)!;
    expect(simple).toHaveLength(5);
    expect(simple[0]).toEqual(simple[simple.length - 1]);
    expect(ringArea(simple)).toBeCloseTo(16, 3);
  });

  it('eine Ausbuchtung über der Toleranz bleibt', () => {
    const ring: Ring = [[0, 0], [2, 0], [2, 1], [3, 1], [2, 1.2], [2, 2], [0, 2], [0, 0]];
    expect(simplifyRing(ring, 0.01)!.some(([lng]) => lng === 3)).toBe(true);
  });

  it('fällt ein Ring zusammen, gibt es keinen', () => {
    expect(simplifyRing([[0, 0], [1, 0.00001], [2, 0], [0, 0]], 0.01)).toBeNull();
  });
});

describe('simplifyMultiPolygon', () => {
  it('Splitter unter der Mindestfläche entfallen, Löcher bleiben beim Rand', () => {
    const simple = simplifyMultiPolygon([[rect(0, 0, 10, 10), rect(4, 4, 6, 6)], [rect(20, 20, 20.001, 20.001)]], 0.0001, 0.01);
    expect(simple).toHaveLength(1);
    expect(simple[0]).toHaveLength(2);
  });
});

describe('dissolve', () => {
  it('zwei Nachbarn mit gemeinsamer Kante werden eine Fläche', () => {
    const merged = dissolve([[[rect(0, 0, 1, 1)]], [[rect(1, 0, 2, 1)]]]);
    expect(merged).toHaveLength(1);
    expect(merged[0]).toHaveLength(1);
    expect(ringArea(merged[0][0])).toBeCloseTo(2);
    expect(pointInMultiPolygon(1, 0.5, [[simplifyRing(merged[0][0], 0.0001)!]])).toBe(true);
  });

  it('die gemeinsame Grenze darf in beiden Flächen verschieden beginnen und laufen', () => {
    // Rechts die Kante von oben nach unten, mit einem Zwischenpunkt in beiden.
    const left: Ring = [[0, 0], [1, 0], [1, 0.5], [1, 1], [0, 1], [0, 0]];
    const right: Ring = [[1, 1], [1, 0.5], [1, 0], [2, 0], [2, 1], [1, 1]];
    const merged = dissolve([[[left]], [[right]]]);
    expect(merged).toHaveLength(1);
    expect(ringArea(merged[0][0])).toBeCloseTo(2);
  });

  it('ein Ring aus Gemeinden lässt die Mitte als Loch', () => {
    // 3 × 3 Felder ohne das mittlere.
    const parts: MultiPolygon[] = [];
    for (let x = 0; x < 3; x++) for (let y = 0; y < 3; y++) if (x !== 1 || y !== 1) parts.push([[rect(x, y, x + 1, y + 1)]]);
    const merged = dissolve(parts);
    expect(merged).toHaveLength(1);
    expect(merged[0]).toHaveLength(2);
    expect(pointInMultiPolygon(1.5, 1.5, merged)).toBe(false);
    expect(pointInMultiPolygon(0.5, 0.5, merged)).toBe(true);
  });

  it('ein Stachel (Kante hin und zurück im selben Ring) hebt sich auf', () => {
    // Der linke Ring läuft von (1,1) kurz nach (1,2) und zurück; rechts ebenso ein Stachel auf der gemeinsamen Kante.
    const left: Ring = [[0, 0], [1, 0], [1, 0.5], [1, 1], [1, 2], [1, 1], [0, 1], [0, 0]];
    const right: Ring = [[1, 0], [2, 0], [2, 1], [1, 1], [1, 0.5], [1, 1], [1, 0.5], [1, 0]];
    const merged = dissolve([[[left]], [[right]]]);
    expect(merged).toHaveLength(1);
    expect(merged[0]).toHaveLength(1);
    expect(ringArea(merged[0][0])).toBeCloseTo(2);
  });

  it('getrennte Flächen bleiben getrennt', () => {
    expect(dissolve([[[rect(0, 0, 1, 1)]], [[rect(5, 5, 6, 6)]]])).toHaveLength(2);
  });

  it('eine umschlossene Gemeinde füllt das Loch ihres Nachbarn', () => {
    const merged = dissolve([[[rect(0, 0, 10, 10), rect(4, 4, 6, 6)]], [[rect(4, 4, 6, 6)]]]);
    expect(merged).toHaveLength(1);
    expect(merged[0]).toHaveLength(1);
    expect(pointInMultiPolygon(5, 5, merged)).toBe(true);
  });
});
