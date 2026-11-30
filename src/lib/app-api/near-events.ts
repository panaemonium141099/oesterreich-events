/**
 * `GET /api/app/v1/events` mit Position (`lat`, `lng`, `radiusKm`).
 *
 * Zwei Wege, je nach Filter:
 *
 *  - Snapshot (`nearEligible`): alle Filter, die der Karten-Snapshot kennt.
 *    Umkreis, Erweiterung (`scope`), `sort=distance` und die exakte Zahl
 *    kommen aus `near.ts`; nur die Karten der Seite holen Details.
 *  - Sonst (Textsuche, Tags, Uhrzeit, Preisbetrag, Venue, Ort): die Route
 *    fragt `/api/events` mit dem Kreisfilter (`near`/`radius`,
 *    `src/lib/geo/radius-filter.ts`). Keine Erweiterung, kein
 *    `sort=distance`.
 *
 * Diese Datei liest nur Parameter und rechnet die Antwort; die Abfragen
 * selbst liegen in `snapshot.ts` und `/api/events`.
 */
import { resolveCategoryParam } from '@/lib/category-classifier/taxonomy';
import { locationOutputs } from '@/lib/location/gating';
import type { Event } from '@/types/events';
import {
  MIN_RADIUS_KM,
  decodeNearCursor,
  distancesFrom,
  encodeNearCursor,
  filterPoints,
  haversineKm,
  isPlausibleAtPosition,
  pointPrecision,
  roundKm,
  sortPoints,
  widenScope,
  type LocationPrecision,
  type NearConfig,
  type NearFilter,
  type NearScope,
  type NearSort,
} from './near';
import { reversePlace } from './places';
import type { MapPointsPayload } from '@/lib/v4/map-points';

/** Parameter, die der Snapshot nicht beantworten kann. */
export const NON_SNAPSHOT_PARAMS = [
  'tags', 'search', 'placeName', 'placePostalCode', 'eveningOnly', 'venue_id', 'city', 'priceMin', 'priceMax',
] as const;

export interface NearRequest {
  lat: number;
  lng: number;
  radiusKm: number;
  widen: boolean;
  sort: NearSort;
}

export type ParsedNear = { near: NearRequest | null } | { error: string };

function num(raw: string | null): number | null {
  if (raw == null || raw.trim() === '') return null;
  const n = Number(raw);
  return Number.isFinite(n) ? n : null;
}

/**
 * Position und Umkreis aus der Anfrage. `{ near: null }` ohne Position;
 * `sort=distance` ohne Position ist ein Fehler.
 */
export function parseNearRequest(params: URLSearchParams, config: NearConfig): ParsedNear {
  const lat = num(params.get('lat'));
  const lng = num(params.get('lng'));
  const sortRaw = params.get('sort');
  if (lat == null && lng == null && !params.has('lat') && !params.has('lng')) {
    if (sortRaw === 'distance') return { error: 'sort=distance braucht lat und lng' };
    if (params.has('radiusKm')) return { error: 'radiusKm braucht lat und lng' };
    return { near: null };
  }
  if (lat == null || lng == null) return { error: 'lat und lng: beide als Zahl angeben' };
  if (!isPlausibleAtPosition(lat, lng)) return { error: 'lat/lng liegen nicht in Österreich' };

  const radiusRaw = num(params.get('radiusKm'));
  if (params.has('radiusKm') && (radiusRaw == null || radiusRaw < MIN_RADIUS_KM || radiusRaw > config.maxRadiusKm)) {
    return { error: `radiusKm: Zahl von ${MIN_RADIUS_KM} bis ${config.maxRadiusKm}` };
  }
  const sort: NearSort = sortRaw === 'distance' ? 'distance' : sortRaw === 'score' || sortRaw === 'relevance' ? 'score' : 'date';
  return {
    near: {
      lat,
      lng,
      radiusKm: radiusRaw ?? config.stepsKm[0],
      widen: params.get('widen') !== 'false',
      sort,
    },
  };
}

/** Kann der Snapshot die Anfrage allein beantworten? */
export function nearEligible(params: URLSearchParams): boolean {
  return NON_SNAPSHOT_PARAMS.every(key => !params.get(key));
}

const list = (raw: string | null) => (raw ? raw.split(',').map(s => s.trim()).filter(Boolean) : null);

/** Filter der Anfrage in der Form des Snapshots (gleiche Bedeutung wie /api/events). */
export function snapshotFilter(params: URLSearchParams): NearFilter {
  const categories = list(params.get('categories')) ?? list(params.get('category'));
  const bundeslands = list(params.get('bundeslands')) ?? list(params.get('bundesland'));
  const districts = list(params.get('districts')) ?? list(params.get('district'));
  const tiers = list(params.get('priceTiers')) ?? list(params.get('priceTier'));
  const bboxParts = params.get('bbox')?.split(',').map(Number);
  return {
    dateFrom: params.get('dateFrom'),
    dateTo: params.get('dateTo'),
    categories: categories?.map(c => resolveCategoryParam(c) ?? c) ?? null,
    bundeslands: bundeslands?.filter(b => b !== 'all') ?? null,
    districts,
    priceTiers: tiers,
    studentFriendly: params.get('studentFriendly') === 'true',
    familyFriendly: params.get('familyFriendly') === 'true',
    bbox: bboxParts?.length === 4 && bboxParts.every(Number.isFinite) ? (bboxParts as [number, number, number, number]) : null,
  };
}

/** Bundesland der Position (über die nächste Gemeinde). */
export function bundeslandAt(lat: number, lng: number): string | null {
  return reversePlace(lat, lng)?.bundesland ?? null;
}

export interface NearPage {
  indices: number[];
  /** Entfernung je Punkt (für die Karten). */
  dist: Float64Array;
  total: number;
  nextCursor: string | null;
  hasMore: boolean;
  scope: NearScope;
}

/**
 * Snapshot-Weg: filtern, Umfang wählen, sortieren, Seite schneiden.
 * `offset` aus `decodeNearCursor`.
 */
export function planNearPage(
  payload: MapPointsPayload,
  filter: NearFilter,
  near: NearRequest,
  config: NearConfig,
  page: { offset: number; limit: number },
): NearPage {
  const dist = distancesFrom(payload, near.lat, near.lng);
  const candidates = filterPoints(payload, filter);
  const { scope, indices } = widenScope(payload, candidates, dist, {
    config,
    requestedKm: near.radiusKm,
    widen: near.widen,
    homeBundesland: bundeslandAt(near.lat, near.lng),
    filteredCategoryCount: filter.categories?.length ?? null,
  });
  const sorted = sortPoints(payload, indices, near.sort, dist);
  const slice = sorted.slice(page.offset, page.offset + page.limit);
  const end = page.offset + slice.length;
  return {
    indices: slice,
    dist,
    total: sorted.length,
    nextCursor: end < sorted.length ? encodeNearCursor(end) : null,
    hasMore: end < sorted.length,
    scope,
  };
}

export { decodeNearCursor };

/** Genauigkeit der Position eines Events aus `/api/events` (Regel aus gating.ts, immer scharf). */
export function eventPrecision(ev: Event): LocationPrecision {
  return locationOutputs(ev, { enforce: true }).pin ? 'exact' : 'municipality';
}

/** Entfernung eines Events zur Position, null ohne Koordinaten. */
export function eventDistanceKm(ev: Event, lat: number, lng: number): number | null {
  if (ev.latitude == null || ev.longitude == null) return null;
  return roundKm(haversineKm(lat, lng, ev.latitude, ev.longitude));
}

export { pointPrecision, roundKm };
