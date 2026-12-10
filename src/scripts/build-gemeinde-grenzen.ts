/**
 * Baut `data/gemeinde-grenzen-at.json`: je Ort der Ortssuche (`/places`,
 * Gemeinde `g:<gkz>` und Bezirk `b:…`) eine vereinfachte Grenzfläche für die
 * Karte der App (`GET /api/app/v1/places/boundary`).
 *
 * Quelle: Statistik Austria, „Gliederung Österreichs in Gemeinden"
 * (data.statistik.gv.at, Datensatz OGDEXT_GEM_1, CC BY 4.0). Der Gebietsstand
 * muss zur Gemeinde-Stammdatei passen (`data/stammdaten/gemliste_knz.csv`).
 *
 * Aktualisieren (Jahr im Ebenennamen anpassen):
 *   curl -L -o gemeinden.geojson "https://www.statistik.at/gs-open/GEODATA/ows?service=WFS&version=1.1.0&request=GetFeature&typeName=GEODATA:STATISTIK_AUSTRIA_GEM_20260101&outputFormat=application/json&srsName=EPSG:4326"
 *   npx tsx src/scripts/build-gemeinde-grenzen.ts gemeinden.geojson 2026-01-01
 * Die Rohdatei (rund 100 MB) gehört nicht ins Repo.
 *
 * Regeln:
 *  - Eine Gemeinde nimmt ihre Fläche aus der Quelle. Wien steht dort als 23
 *    Gemeindebezirke und wird zu einer Fläche verschmolzen.
 *  - Ein Bezirk ist die verschmolzene Fläche seiner Gemeinden.
 *  - Verschmolzen wird vor dem Vereinfachen, solange die gemeinsamen Grenzen
 *    noch Punkt für Punkt gleich sind.
 *  - Fehlt einem Ort die Fläche, bricht der Build ab.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { allPlaces, gemeindenOfPlace } from '@/lib/app-api/places';
import { dissolve, pointInMultiPolygon, simplifyMultiPolygon, type MultiPolygon, type Position } from '@/lib/geo/polygon';

/** Toleranz beim Vereinfachen in Grad Breite: rund 30 m für Gemeinden, 80 m für Bezirke. */
const TOLERANCE = { gemeinde: 0.0003, bezirk: 0.0007 } as const;
/** Kleinere Splitter (rund 1 000 m²) entfallen. */
const MIN_AREA = 1e-7;
/** Stellen hinter dem Komma, wie die Quelle sie liefert (rund 10 m). */
const DECIMALS = 4;
/** Die Stammdatei führt Wien als eine Gemeinde, die Quelle als 23 Gemeindebezirke (9xxxx). */
const WIEN_GKZ = '90001';

interface SourceFeature {
  properties: { g_id: string; g_name: string };
  geometry: { type: 'Polygon' | 'MultiPolygon'; coordinates: unknown };
}

function main() {
  const [sourcePath, stand] = process.argv.slice(2);
  if (!sourcePath || !/^\d{4}-\d{2}-\d{2}$/.test(stand ?? '')) {
    console.error('Aufruf: tsx src/scripts/build-gemeinde-grenzen.ts <gemeinden.geojson> <Gebietsstand JJJJ-MM-TT>');
    process.exit(1);
  }

  const source = JSON.parse(readFileSync(sourcePath, 'utf8')) as { features: SourceFeature[] };
  const round = (n: number) => Number(n.toFixed(DECIMALS));
  const byGkz = new Map<string, MultiPolygon>();
  for (const feature of source.features) {
    const raw = (feature.geometry.type === 'Polygon' ? [feature.geometry.coordinates] : feature.geometry.coordinates) as number[][][][];
    const polygons = raw.map(polygon => polygon.map(ring => ring.map(([lng, lat]) => [round(lng), round(lat)] as Position)));
    byGkz.set(feature.properties.g_id, polygons);
  }

  const wien = [...byGkz.keys()].filter(gkz => gkz.startsWith('9') && gkz !== WIEN_GKZ);
  const sourceOf = (gkz: string): MultiPolygon[] => {
    if (gkz === WIEN_GKZ && !byGkz.has(gkz)) return wien.map(part => byGkz.get(part)!);
    const polygons = byGkz.get(gkz);
    return polygons ? [polygons] : [];
  };

  const grenzen: Record<string, MultiPolygon> = {};
  const missing: string[] = [];
  const outside: string[] = [];
  let points = 0;
  for (const place of allPlaces()) {
    const members = gemeindenOfPlace(place);
    const parts = members.flatMap(sourceOf);
    if (parts.length === 0 || (place.kind === 'bezirk' && members.some(gkz => sourceOf(gkz).length === 0))) {
      missing.push(`${place.id} (${place.name})`);
      continue;
    }
    const whole = parts.length === 1 ? parts[0] : dissolve(parts);
    const simple = simplifyMultiPolygon(whole, TOLERANCE[place.kind], MIN_AREA);
    if (simple.length === 0) {
      missing.push(`${place.id} (${place.name}, nach dem Vereinfachen leer)`);
      continue;
    }
    // Gegenprobe: der Mittelpunkt einer Gemeinde aus der Stammdatei liegt in ihrer Fläche.
    if (place.kind === 'gemeinde' && !pointInMultiPolygon(place.lng, place.lat, simple)) outside.push(`${place.id} (${place.name})`);
    grenzen[place.id] = simple;
    points += simple.reduce((sum, polygon) => sum + polygon.reduce((s, ring) => s + ring.length, 0), 0);
  }

  if (missing.length > 0) {
    console.error(`Ohne Grenze (${missing.length}): ${missing.join(', ')}`);
    process.exit(1);
  }

  // Eine Zeile je Ort: Änderungen bleiben im Diff lesbar.
  const lines = Object.entries(grenzen).map(([id, polygons]) => `${JSON.stringify(id)}:${JSON.stringify(polygons)}`);
  const out = `{"stand":${JSON.stringify(stand)},"grenzen":{\n${lines.join(',\n')}\n}}\n`;
  writeFileSync(join(process.cwd(), 'data', 'gemeinde-grenzen-at.json'), out);

  const rings = Object.values(grenzen).map(polygons => polygons.reduce((sum, polygon) => sum + polygon.length, 0));
  console.log(`${lines.length} Orte, ${points} Punkte, ${(out.length / 1e6).toFixed(2)} MB, höchstens ${Math.max(...rings)} Ringe je Ort.`);
  if (outside.length > 0) {
    console.log(`Mittelpunkt außerhalb der eigenen Fläche (${outside.length}, bitte prüfen): ${outside.join(', ')}`);
  }
}

main();
