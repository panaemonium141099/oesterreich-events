/**
 * GET /api/app/v1/events — gefilterte Event-Liste der nativen App.
 *
 * Die Abfrage selbst stellt `/api/events` (derselbe Handler, dieselben
 * Filter, dieselbe Sortierung und derselbe Länderfilter wie die Liste der
 * Website); diese Route reicht die erlaubten Parameter durch und rechnet
 * die Zeilen in Karten um (`toAppEventCard`). So gibt es keine zweite
 * Filterlogik, die von der ersten abweichen könnte.
 *
 * Seitenweise über `cursor` (aus `nextCursor` der vorigen Antwort).
 * `countOnly=true` liefert nur `{ total }` für die Vorschau im Filter.
 *
 * Mehrere Kategorien: `categories=Musik,Sport & Bewegung` (Komma-getrennt,
 * ein Event passt, wenn es eine davon trägt); `category` bleibt für eine.
 *
 * In der Nähe (docs/app-api-personalisierung.md): `lat`, `lng`, optional
 * `radiusKm` (1 bis 100, Standard 15), `widen=false`, `sort=distance`. Die
 * Karten tragen `distanceKm` und `locationPrecision`, die Antwort `scope`
 * (wie weit der Server den Umkreis erweitert hat). Den Weg wählt
 * `src/lib/app-api/near-events.ts`: Filter, die der Karten-Snapshot kennt,
 * rechnet er dort (mit Erweiterung); mit Textsuche, Tags & Co. fragt die
 * Route `/api/events` mit dem Kreis (`near`/`radius`), ohne Erweiterung.
 * `bbox` geht nicht zusammen mit einer Position.
 *
 * Ältere Form: `near=<lat>,<lng>` und `radius=<km>` (1 bis 100, ohne
 * Angabe 25), reiner Filter ohne Erweiterung; `distanceKm` ist dort null,
 * wenn die Position des Events nur ungefähr bekannt ist.
 *
 * `ids=<Kurz-ID,…>` (1 bis 48 Kurz-IDs aus dem Karten-Snapshot, je 12 Hex)
 * liefert stattdessen genau diese Events als Karten, in der Reihenfolge der
 * IDs: die Karte der App füllt damit einen angetippten Punkt oder Cluster.
 *
 * Listen als Daten (docs/app-api-launch.md, „Listen“): `saison=<id>` und
 * `thema=dorffeste` (dieselbe Menge wie /entdecken auf der Website),
 * `placeId=<id aus /places>` (Gemeinde wie ihre Seite, Bezirk über
 * `district`). Übersetzt in `src/lib/app-api/list-filters.ts`.
 */
import { NextRequest, NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import { createTranslator } from 'next-intl';
import { GET as eventsGET } from '@/app/api/events/route';
import { toAppEventCard, type AppTranslate } from '@/lib/app-api/landing';
import { loadMessages } from '@/i18n/messages';
import { getSite, SITE_ORIGIN } from '@/lib/site';
import { parseNear } from '@/lib/geo/radius-filter';
import { distanceKm } from '@/lib/geolocation';
import { locationOutputs } from '@/lib/location/gating';
import type { Event } from '@/types/events';
import { nearConfig, radiusLabel, type NearConfig, type NearScope } from '@/lib/app-api/near';
import {
  NON_SNAPSHOT_PARAMS,
  decodeNearCursor,
  eventDistanceKm,
  eventPrecision,
  nearEligible,
  parseNearRequest,
  planNearPage,
  pointPrecision,
  roundKm,
  snapshotFilter,
  type NearRequest,
} from '@/lib/app-api/near-events';
import { hydratePoints, loadSnapshot } from '@/lib/app-api/snapshot';
import { resolveListFilters } from '@/lib/app-api/list-filters';

/** Parameter von /api/events, die die App setzen darf. */
const ALLOWED = [
  'bundesland', 'bundeslands', 'district', 'districts', 'category', 'categories', 'tags',
  'dateFrom', 'dateTo', 'priceMin', 'priceMax', 'priceTier', 'priceTiers', 'search',
  'placeName', 'placePostalCode', 'bbox', 'eveningOnly', 'studentFriendly', 'familyFriendly',
  'venue_id', 'city', 'sort', 'cursor', 'countOnly', 'near', 'radius',
] as const;

const DEFAULT_LIMIT = 30;
const MAX_LIMIT = 60;

const SHORT_ID = /^[0-9a-f]{12}$/;
/** Obergrenze der Details-RPC je Aufruf (wie /api/events/details). */
const MAX_IDS = 48;

async function cardContext() {
  const messages = await loadMessages('de', getSite());
  const t = createTranslator({ locale: 'de', messages }) as unknown as AppTranslate;
  return { t, locale: 'de' as const, origin: SITE_ORIGIN, mapboxToken: null };
}

/** Karten zu Kurz-IDs des Karten-Snapshots (RPC `get_event_details_by_short_ids`). */
async function eventsByShortIds(raw: string) {
  const ids = raw.toLowerCase().split(',').map(id => id.trim()).filter(Boolean);
  if (ids.length === 0 || ids.length > MAX_IDS || ids.some(id => !SHORT_ID.test(id))) {
    return NextResponse.json({ error: `ids: 1 bis ${MAX_IDS} Kurz-IDs (12 Hex) erwartet` }, { status: 400 });
  }
  const supabase = createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    { auth: { persistSession: false } },
  );
  const { data, error } = await supabase.rpc('get_event_details_by_short_ids', { short_ids: ids });
  if (error) {
    console.error('[app-api] events by ids:', error.message);
    return NextResponse.json(
      { error: 'Die Events sind gerade nicht verfügbar.' },
      { status: 503, headers: { 'Cache-Control': 'no-store' } },
    );
  }
  const ctx = await cardContext();
  const shortId = (id: string) => id.replace(/-/g, '').slice(0, 12).toLowerCase();
  const byShortId = new Map(((data ?? []) as Event[]).map(event => [shortId(event.id), event]));
  const events = ids.flatMap(id => {
    const event = byShortId.get(id);
    return event?.title ? [toAppEventCard(event, ctx)] : [];
  });
  return NextResponse.json(
    { events, total: events.length, nextCursor: null, hasMore: false },
    { headers: { 'Cache-Control': 'public, max-age=60, s-maxage=900, stale-while-revalidate=86400' } },
  );
}

/**
 * Luftlinie vom Standort zum Event in km, eine Nachkommastelle. Null, wenn
 * die Position keine Distanzangabe trägt (Gating wie auf der Website).
 * Nur für die ältere Form `near`/`radius`.
 */
function cardDistanceKm(event: Event, near: { lat: number; lng: number }): number | null {
  if (event.latitude == null || event.longitude == null) return null;
  if (!locationOutputs(event).distance) return null;
  return Math.round(distanceKm(near.lat, near.lng, event.latitude, event.longitude) * 10) / 10;
}

function pageLimit(source: URLSearchParams): number {
  const limit = Number.parseInt(source.get('limit') ?? '', 10);
  return Number.isFinite(limit) ? Math.min(Math.max(limit, 1), MAX_LIMIT) : DEFAULT_LIMIT;
}

const badRequest = (error: string) =>
  NextResponse.json({ error }, { status: 400, headers: { 'Cache-Control': 'no-store' } });

/** Umkreis über den Karten-Snapshot: exakte Zahl, Erweiterung, jede Sortierung. */
async function nearFromSnapshot(source: URLSearchParams, near: NearRequest, config: NearConfig) {
  const offset = decodeNearCursor(source.get('cursor'));
  if (offset == null) return badRequest('cursor gehört nicht zu dieser Liste');
  const countOnly = source.get('countOnly') === 'true';
  try {
    const { payload, stale } = await loadSnapshot();
    const page = planNearPage(payload, snapshotFilter(source), near, config, {
      offset,
      limit: countOnly ? 0 : pageLimit(source),
    });
    const headers = {
      'Cache-Control': stale ? 'no-store' : 'public, max-age=60, s-maxage=300, stale-while-revalidate=900',
    };
    if (countOnly) return NextResponse.json({ total: page.total, scope: page.scope }, { headers });

    const [hydrated, ctx] = await Promise.all([hydratePoints(payload, page.indices), cardContext()]);
    const events = hydrated.map(({ index, event }) => ({
      ...toAppEventCard(event, ctx),
      distanceKm: roundKm(page.dist[index]),
      locationPrecision: pointPrecision(payload, index),
    }));
    return NextResponse.json(
      { events, total: page.total, nextCursor: page.nextCursor, hasMore: page.hasMore, scope: page.scope },
      { headers },
    );
  } catch (err) {
    console.error('[app-api] events near:', err instanceof Error ? err.message : err);
    return NextResponse.json(
      { error: 'Die Liste ist gerade nicht verfügbar.' },
      { status: 503, headers: { 'Retry-After': '60', 'Cache-Control': 'no-store' } },
    );
  }
}

export async function GET(request: NextRequest) {
  const ids = request.nextUrl.searchParams.get('ids');
  if (ids !== null) return eventsByShortIds(ids);
  const listFilters = resolveListFilters(request.nextUrl.searchParams);
  if ('error' in listFilters) return badRequest(listFilters.error);
  const source = listFilters.params;

  const config = nearConfig();
  const parsed = parseNearRequest(source, config);
  if ('error' in parsed) return badRequest(parsed.error);
  const position = parsed.near;
  if (position && source.get('near')) return badRequest('lat/lng oder near, nicht beides');
  if (position && source.get('bbox')) return badRequest('bbox oder lat/lng, nicht beides');
  if (position && nearEligible(source)) return nearFromSnapshot(source, position, config);
  if (position && position.sort === 'distance') {
    const blocking = NON_SNAPSHOT_PARAMS.filter(key => source.get(key)).join(', ');
    return badRequest(`sort=distance geht nicht zusammen mit ${blocking}`);
  }

  const params = new URLSearchParams();
  for (const key of ALLOWED) {
    const value = source.get(key);
    if (value) params.set(key, value);
  }
  // Umkreis mit Filtern, die der Snapshot nicht kennt: der Kreisfilter von
  // /api/events (src/lib/geo/radius-filter.ts) zählt und blättert genau.
  if (position) {
    params.set('near', `${position.lat},${position.lng}`);
    params.set('radius', String(position.radiusKm));
  }
  if (!params.has('bundesland') && !params.has('bundeslands')) params.set('bundesland', 'all');
  params.set('slim', 'true');
  params.set('limit', String(pageLimit(source)));

  const inner = await eventsGET(new NextRequest(new URL(`/api/events?${params.toString()}`, request.nextUrl.origin)));
  if (!inner.ok) {
    return NextResponse.json(
      { error: 'Die Liste ist gerade nicht verfügbar.' },
      { status: inner.status === 400 ? 400 : 503, headers: { 'Cache-Control': 'no-store' } },
    );
  }

  const body = (await inner.json()) as {
    events?: Event[];
    total?: number;
    nextCursor?: string | null;
    hasMore?: boolean;
  };
  const cacheControl = inner.headers.get('Cache-Control') ?? 'public, max-age=60';

  const scope: NearScope | undefined = position
    ? {
        requestedKm: position.radiusKm,
        usedKm: position.radiusKm,
        widened: false,
        level: 'radius',
        bundesland: null,
        label: radiusLabel(position.radiusKm),
      }
    : undefined;

  if (params.get('countOnly') === 'true') {
    return NextResponse.json({ total: body.total ?? 0, ...(scope ? { scope } : {}) }, {
      headers: { 'Cache-Control': cacheControl },
    });
  }

  const ctx = await cardContext();
  const legacyNear = position ? null : parseNear(params.get('near'), params.get('radius'));

  return NextResponse.json(
    {
      events: (body.events ?? []).map(event => {
        const card = toAppEventCard(event, ctx);
        if (position) {
          return { ...card, distanceKm: eventDistanceKm(event, position.lat, position.lng), locationPrecision: eventPrecision(event) };
        }
        return legacyNear ? { ...card, distanceKm: cardDistanceKm(event, legacyNear) } : card;
      }),
      total: typeof body.total === 'number' ? body.total : null,
      nextCursor: body.nextCursor ?? null,
      hasMore: Boolean(body.hasMore),
      ...(scope ? { scope } : {}),
    },
    { headers: { 'Cache-Control': cacheControl } },
  );
}
