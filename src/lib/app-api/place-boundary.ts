/**
 * Grenze eines Orts für die native App (`GET /api/app/v1/places/boundary`):
 * die Fläche einer Gemeinde oder eines Bezirks aus `/places`, damit die Karte
 * der App den gewählten Ort umrandet und nur seine Events zeigt.
 *
 * Quelle ist allein `data/gemeinde-grenzen-at.json`, gebaut von
 * `src/scripts/build-gemeinde-grenzen.ts` aus den Gemeindegrenzen der
 * Statistik Austria (CC BY 4.0, Namensnennung über `attribution`). Die Datei
 * führt je Orts-ID (`g:<gkz>`, `b:<…>`) eine vereinfachte Fläche; Bezirke und
 * Wien sind dort schon aus ihren Teilen verschmolzen.
 *
 * Die Datei hat rund 5 MB und eine Zeile je Ort. Im Speicher bleibt nur ihr
 * Text mit einem Verzeichnis der Zeilen; geparst wird allein die Zeile des
 * gefragten Orts.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { boundsOf, type MultiPolygon } from '@/lib/geo/polygon';

interface BoundaryIndex {
  /** Gebietsstand der Quelle (`2026-01-01`). */
  stand: string;
  /** Orts-ID → ihre Fläche als JSON-Text. */
  rows: Map<string, string>;
}

/** Namensnennung, die CC BY 4.0 verlangt; die App zeigt sie an der Karte. */
export const BOUNDARY_ATTRIBUTION = 'Verwaltungsgrenzen: Statistik Austria, data.statistik.gv.at';

export interface AppPlaceBoundary {
  placeId: string;
  /** Rahmen der Fläche: West, Süd, Ost, Nord. */
  bbox: [number, number, number, number];
  /** GeoJSON-Fläche, Koordinaten `[lng, lat]`. */
  geometry: { type: 'MultiPolygon'; coordinates: MultiPolygon };
  attribution: string;
  /** Gebietsstand der Grenzen. */
  stand: string;
}

let cache: BoundaryIndex | null = null;

/**
 * Verzeichnis der Zeilen. Das Format schreibt der Build fest: die Kopfzeile
 * mit `"stand"`, dann je Ort eine Zeile `"<id>":<Fläche>,`.
 */
function load(): BoundaryIndex {
  if (cache) return cache;
  const [head, ...lines] = readFileSync(join(process.cwd(), 'data', 'gemeinde-grenzen-at.json'), 'utf8').split('\n');
  const rows = new Map<string, string>();
  for (const line of lines) {
    if (!line.startsWith('"')) continue;
    const split = line.indexOf('":');
    rows.set(line.slice(1, split), line.endsWith(',') ? line.slice(split + 2, -1) : line.slice(split + 2));
  }
  cache = { stand: /"stand":"([^"]+)"/.exec(head)?.[1] ?? '', rows };
  return cache;
}

/** Grenze zu einer Orts-ID aus `/places`; null, wenn es zu ihr keine Fläche gibt. */
export function placeBoundary(placeId: string): AppPlaceBoundary | null {
  const file = load();
  const row = file.rows.get(placeId);
  if (!row) return null;
  const coordinates = JSON.parse(row) as MultiPolygon;
  if (coordinates.length === 0) return null;
  return {
    placeId,
    bbox: boundsOf(coordinates),
    geometry: { type: 'MultiPolygon', coordinates },
    attribution: BOUNDARY_ATTRIBUTION,
    stand: file.stand,
  };
}

/** Alle Orts-IDs mit Grenze (für Tests und den Abgleich mit `/places`). */
export function boundaryPlaceIds(): string[] {
  return [...load().rows.keys()];
}
