'use client';

/** Umrandeter Bereich zur Auswahl auf /map: Gemeinde vor Bezirk vor Bundesland vor Land. */

import { useEffect, useMemo, useState } from 'react';
import type { EventFilters } from '@/types/events';
import type { MultiPolygon } from '@/lib/geo/polygon';
import { getSite } from '@/lib/site';
import { SITE_OVERVIEW, SITE_REGIONS } from '@/lib/site/regions';
import { featurePolygons, makeArea, type MapArea } from './area';

export const STATISTIK_AUSTRIA = 'Grenzen: <a href="https://data.statistik.gv.at" target="_blank" rel="noopener">Statistik Austria</a>';
/** Die Länderflächen auf .de stammen aus dem BKG-Datensatz VG250. */
const REGION_ATTRIBUTION = getSite().country === 'DE' ? 'Grenzen: © BKG, dl-de/by-2-0' : undefined;

const cache = new Map<string, Promise<unknown>>();

/** Je Adresse einmal laden; ein Fehlschlag darf es später noch einmal versuchen. */
function load(url: string): Promise<unknown> {
  let p = cache.get(url);
  if (!p) {
    p = fetch(url).then((r) => (r.ok ? r.json() : null)).catch(() => null);
    p.then((v) => { if (v == null) cache.delete(url); });
    cache.set(url, p);
  }
  return p;
}

export async function loadPlacePolygons(params: Record<string, string>): Promise<MultiPolygon | null> {
  const data = await load(`/api/map/area?${new URLSearchParams(params)}`) as { polygons?: MultiPolygon } | null;
  return data?.polygons ?? null;
}

async function regionPolygons(file: string): Promise<MultiPolygon | null> {
  const data = await load(file) as Parameters<typeof featurePolygons>[0] | null;
  return data ? featurePolygons(data) : null;
}

async function resolveArea(districts: string[], regions: string[]): Promise<MapArea | null> {
  if (districts.length > 0) {
    const parts = await Promise.all(districts.map((bezirk) =>
      loadPlacePolygons({ bezirk, ...(regions.length > 0 ? { bundesland: regions.join(',') } : {}) })));
    if (parts.every((p) => p != null)) {
      return makeArea(`bezirk:${districts.join('|')}`, parts.flat() as MultiPolygon, { attribution: STATISTIK_AUSTRIA });
    }
  }
  const files = regions.map((id) => SITE_REGIONS.find((r) => r.id === id)?.geojsonFile).filter((f): f is string => !!f);
  const overview = files.length === 0;
  const parts = await Promise.all((overview ? [SITE_OVERVIEW.geojsonFile] : files).map(regionPolygons));
  const polygons = parts.filter((p) => p != null).flat() as MultiPolygon;
  if (polygons.length === 0) return null;
  return makeArea(overview ? 'land' : `region:${regions.join('|')}`, polygons, { attribution: REGION_ATTRIBUTION, overview });
}

export function useMapArea(filters: EventFilters, bundeslandIds: string[]): MapArea | null {
  const [area, setArea] = useState<MapArea | null>(null);
  const districts = (filters.districts?.length ? filters.districts : filters.district ? [filters.district] : []).join('|');
  const regions = bundeslandIds.filter((b) => b !== 'all').join('|');
  useEffect(() => {
    let live = true;
    resolveArea(districts ? districts.split('|') : [], regions ? regions.split('|') : [])
      .then((a) => { if (live) setArea(a); });
    return () => { live = false; };
  }, [districts, regions]);

  const place = filters.area;
  const placeArea = useMemo(
    () => (place ? makeArea(`gemeinde:${place.key}`, place.polygons, { attribution: STATISTIK_AUSTRIA }) : null),
    [place],
  );
  return placeArea ?? area;
}
