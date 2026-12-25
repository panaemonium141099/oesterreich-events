/**
 * Bezirk oder Gemeinde der Kartenfilter → Fläche aus den Gemeindegrenzen
 * (Statistik Austria, `place-boundary.ts`). Nur Server.
 *
 * Bezirke tragen im Filter die Werte von `events.district`; welche Gemeinden
 * dahinter stehen, sagt dieselbe Ableitung wie beim Schreiben
 * (`districtFromGemeinde`). „Eisenstadt" sind so drei amtliche Bezirke, „Graz
 * (Stadt)" eine Gemeinde. Wiener Bezirke haben keine eigene Fläche.
 */
import { allPlaces, type AppPlace } from '@/lib/app-api/places';
import { placeBoundary } from '@/lib/app-api/place-boundary';
import { loadGemeindenMaster } from '@/lib/gemeinden/data';
import { districtFromGemeinde } from '@/lib/plz-district';
import type { MultiPolygon } from '@/lib/geo/polygon';

function polygonsOf(ids: string[]): MultiPolygon | null {
  const parts = ids.map((id) => placeBoundary(id)?.geometry.coordinates);
  return parts.length > 0 && parts.every((p) => p != null) ? parts.flat() as MultiPolygon : null;
}

export function districtPolygons(district: string, bundeslandIds: string[] = []): MultiPolygon | null {
  const wanted = district.toLowerCase();
  const gemeinden = loadGemeindenMaster().filter((g) =>
    g.bundesland !== 'wien'
    && (bundeslandIds.length === 0 || bundeslandIds.includes(g.bundesland))
    && districtFromGemeinde(g.bezirk, g.bundesland, g.plz)?.toLowerCase() === wanted);
  const bezirke = new Map<string, AppPlace>();
  for (const p of allPlaces()) if (p.kind === 'bezirk') bezirke.set(`${p.bundesland}|${p.bezirk}`, p);
  // Bezirke aus einer einzigen Gemeinde (Statutarstädte) führt nur die Gemeinde.
  return polygonsOf([...new Set(gemeinden.map((g) => bezirke.get(`${g.bundesland}|${g.bezirk}`)?.id ?? `g:${g.gkz}`))]);
}

export function gemeindePolygons(name: string, bundesland: string, plz?: string | null): MultiPolygon | null {
  const hits = loadGemeindenMaster().filter((g) => g.name === name && g.bundesland === bundesland);
  const hit = hits.find((g) => g.plz === plz) ?? hits[0];
  return hit ? polygonsOf([`g:${hit.gkz}`]) : null;
}
