'use client';

/**
 * useFilteredEvents — 1:1 extract aus /map/page.tsx Phase 4.1
 *
 * Enthält die komplette Daten-Pipeline aus MapPageInner:
 *   - State: filters, bundeslandIds, allEvents, loading, backgroundLoading, apiTotalCount
 *   - buildParams (Callback)
 *   - fetchEventsProgressive (Callback + AbortController + generation guard)
 *   - useEffect-Trigger für fetchEventsProgressive
 *   - Memos: bundeslandEvents, dedupedEvents, finalEvents, categoryCounts,
 *     totalMatchCount, scopeLabel
 *   - Computed: bundesland (primary)
 *
 * Map-spezifischer State (selectedEvent, hoveredEventId, userLocation,
 * dynamicFlyTo, hasUrlContext, filterOpen, view, mapChips) bleibt auf der
 * jeweiligen Page — dieser Hook kennt ihn nicht.
 *
 * Verhalten unverändert; nur Container.
 */

import { useState, useEffect, useCallback, useRef, useMemo } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import type { Event, EventFilters } from '@/types/events';
import { readCache, writeCache } from '@/components/MapV3/eventsCache';
import { bundeslandToId, type Bundesland } from '@/lib/bundeslaender';
import { SITE_REGIONS, SITE_OVERVIEW, isSiteRegion } from '@/lib/site/regions';
import { getSite } from '@/lib/site';
import { displayDistrictName } from '@/lib/districtsAT';
import { bundeslandDisplayName } from '@/lib/i18n/bundesland-names';
import { fetchMapPointEvents, pointsEligible } from '@/lib/v4/map-points';
import { parseEventDate, toViennaDate } from '@/lib/utils/event-time';
import { inArea } from '@/lib/map/area';

export interface UseFilteredEventsOptions {
  /**
   * fn-16: Points-Modus für /map — wenn die Filter es erlauben
   * (pointsEligible), kommt der komplette AT-Bestand als EIN kompakter
   * Snapshot statt der ~30 limit=3000-Batches. Die Punkte haben KEINE
   * title/image-Felder (Popup lädt lazy via /api/events/[id]) — deshalb
   * darf NUR die Karte das aktivieren, nie die Liste (/entdecken).
   */
  mapPoints?: boolean;
  /**
   * fn-16 (Liste): Nach dem ersten Batch NICHT im Hintergrund alle
   * weiteren Cursor-Batches durchladen (die Cursor-URLs sind nie im
   * Edge-Cache vorgewärmt → je 10–13 s Micro-DB-Zeit), sondern erst
   * auf loadMore() — der Konsument triggert das per
   * IntersectionObserver am Listenende.
   */
  lazyBatches?: boolean;
}

// ── Public contract ───────────────────────────────────────────────────────

export interface EventPreview {
  count: number;
  /** Kategorie-Zähler für den Entwurf, nur wenn exakt berechenbar. */
  categoryCounts?: Record<string, number>;
  /** Serverzählung ohne die Titel-Zusammenfassung der Liste. */
  approximate?: boolean;
}

export interface UseFilteredEventsReturn {
  // ── State ────────────────────────────────────────────────────────────
  filters: EventFilters;
  setFilters: React.Dispatch<React.SetStateAction<EventFilters>>;
  bundeslandIds: string[];
  setBundeslandIds: React.Dispatch<React.SetStateAction<string[]>>;

  // ── Data ─────────────────────────────────────────────────────────────
  allEvents: Event[];           // pre-filter (from API)
  finalEvents: Event[];          // post-filter (final list shown)
  loading: boolean;
  backgroundLoading: boolean;

  // ── Counts ───────────────────────────────────────────────────────────
  apiTotalCount: number | null;  // server-reported total for current bundesland+filters
  totalMatchCount: number | null; // displayed count (null = trust apiTotalCount when no client narrower)
  categoryCounts: Record<string, number>;

  // ── Vorschau für den FilterDrawer ──────────────────────────────────
  /**
   * Trefferzahl für einen noch NICHT übernommenen Filterstand. Nutzt die
   * gleiche Rechnung wie die Liste: Punkte-Snapshot client-seitig, sonst
   * die erste Listenseite; nur bei mehr als einer Seite die Serverzählung
   * (approximate). null = unbekannt (Fehler/Abbruch).
   */
  previewCount: (draft: EventFilters, blIds: string[], signal?: AbortSignal) => Promise<EventPreview | null>;

  // ── Lazy-Batches (nur mit options.lazyBatches, sonst inert) ─────────
  loadMore: () => void;
  hasMoreBatches: boolean;
  loadingMore: boolean;

  // ── Context ──────────────────────────────────────────────────────────
  scopeLabel: string;              // "Heute · Burgenland"
  bundesland: Bundesland;          // current bundesland object (primary)
}

/** Rahmen der gewählten Fläche in der Reihenfolge der API: Süd, West, Nord, Ost. */
function areaBbox({ area }: EventFilters): EventFilters['bbox'] {
  return area && [area.bbox[1], area.bbox[0], area.bbox[3], area.bbox[2]];
}

// ── Reine Helfer (Liste und Vorschau teilen sie) ─────────────────────────

/** Seitengröße der Liste (Edge-Cache-Parität mit warm-cache, siehe unten). */
const LIST_BATCH_SIZE = 3000;

/**
 * URL-Parameter für /api/events aus Filtern + Bundesland-Auswahl. Rein, damit
 * Liste und Vorschau-Zählung (FilterDrawer) exakt dieselbe Abfrage stellen.
 */
export function buildEventParams(filters: EventFilters, blIds: string[]): URLSearchParams {
  const params = new URLSearchParams();
  // Multi-bundesland: send `bundeslands` (comma-separated) when the user
  // picked >1 region; otherwise the single `bundesland` param so the
  // server can short-circuit and use its idx_events_bundesland_start_date
  // single-eq path.
  const concrete = blIds.filter((b) => b !== 'all');
  if (concrete.length > 1) params.set('bundeslands', concrete.join(','));
  else params.set('bundesland', concrete[0] ?? 'all');
  // Slim payload — list + markers only need ~17 fields.
  params.set('slim', 'true');
  if (filters.tags && filters.tags.length > 0) params.set('tags', filters.tags.join(','));
  else if (filters.categories && filters.categories.length > 0) params.set('categories', filters.categories.join(','));
  else if (filters.category) params.set('category', filters.category);
  if (filters.districts && filters.districts.length > 0) params.set('districts', filters.districts.join(','));
  if (filters.dateFrom) params.set('dateFrom', filters.dateFrom);
  if (filters.dateTo) params.set('dateTo', filters.dateTo);
  if (filters.priceMin !== undefined) params.set('priceMin', String(filters.priceMin));
  if (filters.priceMax !== undefined) params.set('priceMax', String(filters.priceMax));
  if (filters.search) params.set('search', filters.search);
  // Die Fläche selbst filtert narrowEvents; der Server bekommt ihren Rahmen.
  const bbox = filters.bbox ?? areaBbox(filters);
  if (bbox) params.set('bbox', bbox.join(','));
  if (filters.placeName) params.set('placeName', filters.placeName);
  if (filters.placePostalCode) params.set('placePostalCode', filters.placePostalCode);
  if (filters.eveningOnly) params.set('eveningOnly', 'true');
  if (filters.sourceName) params.set('sourceName', filters.sourceName);
  if (filters.studentFriendly) params.set('studentFriendly', 'true');
  if (filters.familyFriendly) params.set('familyFriendly', 'true');
  if (filters.priceTiers && filters.priceTiers.length > 0) params.set('priceTiers', filters.priceTiers.join(','));
  else if (filters.priceTier) params.set('priceTier', filters.priceTier);
  // Sort signal — keyword search benefits from sort=relevance so the
  // best title/location matches surface first instead of by date.
  if (filters.sort) params.set('sort', filters.sort);
  return params;
}

/**
 * Regions-ID eines Kartenpunkts. lasstreffen.at führt Schreibvarianten der
 * neun Bundesländer zusammen; andere Seiten kennen nur die IDs ihrer Regionen
 * (der Karten-Snapshot liefert dort `region_id`).
 */
function regionIdOf(raw: string | null | undefined): string | null {
  if (getSite().country === 'AT') return bundeslandToId(raw);
  return raw && isSiteRegion(raw) ? raw : null;
}

/** Auswahl nach Bundesländern (client-seitig, ['all'] = alle). */
export function filterByBundesland(events: Event[], blIds: string[]): Event[] {
  const concrete = blIds.filter((b) => b !== 'all');
  if (concrete.length === 0) return events;
  const targets = new Set(concrete);
  return events.filter((e) => {
    const id = regionIdOf(e.bundesland);
    return id != null && targets.has(id);
  });
}

/** Gleicher Titel am gleichen Tag = ein Eintrag (Punkte haben keinen Titel). */
export function dedupeEvents(events: Event[]): Event[] {
  const seen = new Set<string>();
  return events.filter((e) => {
    // Points-Modus: Punkte haben KEINEN Titel — der Key wäre '::datum'
    // und würde alle Events eines Tages zu einem kollabieren. Punkte
    // sind serverseitig schon eindeutig (MV, ein Row pro Event).
    if (!e.title) return true;
    const key = `${e.title.trim().toLowerCase()}::${(e.start_date || '').split('T')[0]}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

/** Bezirk, Kategorie, Preisstufe, Datum, Zielgruppe (client-seitig). */
export function narrowEvents(events: Event[], filters: EventFilters): Event[] {
  let out = events;
  const { area } = filters;
  if (area) out = out.filter((e) => inArea(area, e.longitude, e.latitude));
  // Multi-district takes precedence; fall back to legacy single field.
  const districtList = filters.districts && filters.districts.length > 0
    ? filters.districts
    : filters.district ? [filters.district] : null;
  if (districtList) {
    const targets = new Set(districtList.map((d) => d.toLowerCase()));
    out = out.filter((e) => targets.has((e.district ?? '').toLowerCase()));
  }
  // Multi-category client-side filter (server already filtered, but
  // belt-and-suspenders for cache hits where the request shape differs).
  const catList = filters.categories && filters.categories.length > 0
    ? filters.categories
    : filters.category ? [filters.category] : null;
  if (catList) {
    const targets = new Set(catList);
    out = out.filter((e) => e.category != null && targets.has(e.category));
  }
  // Multi-priceTier client-side
  const ptList = filters.priceTiers && filters.priceTiers.length > 0
    ? filters.priceTiers
    : filters.priceTier ? [filters.priceTier] : null;
  if (ptList) {
    const targets = new Set<string>(ptList);
    out = out.filter((e) => {
      // Slim payload (CachedEvent) doesn't include price_tier — keep
      // the row when missing instead of dropping. Server-side filter
      // is the authoritative one for this field.
      const pt = (e as { price_tier?: string }).price_tier;
      return pt == null || targets.has(pt);
    });
  }
  // fn-16: Datum + Student/Family client-seitig. Im Batch-Modus hat der
  // Server das schon gefiltert (belt-and-suspenders, gleiche Semantik:
  // Tagesvergleich auf YYYY-MM-DD); im Points-Modus ist DAS der Filter.
  // Felder, die der Payload nicht kennt (undefined), lassen die Zeile
  // durch — Muster wie bei price_tier oben.
  // Tag = Wien-Kalendertag des Instants, nicht der UTC-Prefix des Strings:
  // 00:30 Wien steht als 22:30Z am Vortag in der DB. Punkte tragen
  // T00:00Z des Wien-Tags (dayToIso), das ergibt denselben Tag.
  const viennaDay = (iso: string) => {
    const d = parseEventDate(iso);
    return d ? toViennaDate(d) : iso.slice(0, 10);
  };
  if (filters.dateFrom) {
    const from = filters.dateFrom.slice(0, 10);
    out = out.filter((e) => !e.start_date || viennaDay(e.start_date) >= from);
  }
  if (filters.dateTo) {
    const to = filters.dateTo.slice(0, 10);
    out = out.filter((e) => !e.start_date || viennaDay(e.start_date) <= to);
  }
  if (filters.studentFriendly) {
    out = out.filter((e) => {
      const v = (e as { is_student_friendly?: boolean }).is_student_friendly;
      return v == null || v === true;
    });
  }
  if (filters.familyFriendly) {
    out = out.filter((e) => {
      const v = (e as { is_family_friendly?: boolean }).is_family_friendly;
      return v == null || v === true;
    });
  }
  return out;
}

// ── Hook ─────────────────────────────────────────────────────────────────

/**
 * @param initialBundeslandIds  Initial bundesland selection, e.g. ['burgenland'] or ['all'].
 *                              Defaults to ['all'] (whole Austria).
 * @param initialFilters        Initial filter values, e.g. from URL params parsed on the
 *                              calling page. The hook does NOT call useSearchParams itself —
 *                              it stays page-agnostic.
 */
export function useFilteredEvents(
  initialBundeslandIds: string[] = ['all'],
  initialFilters: Partial<EventFilters> = {},
  options: UseFilteredEventsOptions = {},
): UseFilteredEventsReturn {
  const { mapPoints = false, lazyBatches = false } = options;
  // fn-17: Locale-bewusstes scopeLabel — Bausteine kommen aus dem
  // MapPage-Namespace (DE byte-identisch), Bundesland-Namen als Exonyme.
  const locale = useLocale();
  const tScope = useTranslations('MapPage');
  // Multi-bundesland selection. Source of truth — `primaryBundesland` is
  // the derived single value used for map bbox / flyTo / scope label.
  // ['all'] = no filter; ['wien','steiermark'] = both; etc.
  const [bundeslandIds, setBundeslandIds] = useState<string[]>(initialBundeslandIds);
  const primaryBundesland = useMemo(
    () => SITE_REGIONS.find((b) => b.id === bundeslandIds[0]) ?? SITE_OVERVIEW,
    [bundeslandIds],
  );

  // No default dateTo — load EVERYTHING. The progressive batch loader
  // pages through cursor-based pagination so a few extra months of
  // events won't slow the first paint, and users were missing winter
  // events that fell outside the old 6-month horizon.
  const [filters, setFilters] = useState<EventFilters>({ ...initialFilters });

  // Single-state shim for child components taking a `Bundesland` prop.
  const bundesland = primaryBundesland;

  const [allEvents, setAllEvents] = useState<Event[]>([]);
  const [loading, setLoading] = useState(true);
  const [backgroundLoading, setBackgroundLoading] = useState(false);
  const [apiTotalCount, setApiTotalCount] = useState<number | null>(null);
  // Daten stammen aus dem Punkte-Snapshot (kompletter Bestand) statt aus Seiten.
  const [pointsMode, setPointsMode] = useState(false);
  const abortRef = useRef<AbortController | null>(null);

  // Lazy-Batches-Zustand (fn-16 Liste): Cursor + Akkumulator überleben
  // zwischen loadMore()-Aufrufen; Filterwechsel setzt alles zurück.
  const [hasMoreBatches, setHasMoreBatches] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const lazyRef = useRef<{
    cursor: string;
    seen: Set<string>;
    acc: Event[];
    filtersWithBl: EventFilters;
    controller: AbortController;
  } | null>(null);

  // ── Data fetch (progressive batches, same shape as the old page) ───────
  const buildParams = useCallback(
    () => buildEventParams(filters, bundeslandIds),
    [filters, bundeslandIds],
  );

  const fetchEventsProgressive = useCallback(async () => {
    if (abortRef.current) abortRef.current.abort();
    const controller = new AbortController();
    abortRef.current = controller;

    // Filter-/Scope-Wechsel invalidiert eine laufende Lazy-Pagination.
    lazyRef.current = null;
    setHasMoreBatches(false);
    setPointsMode(false);

    // Sync the parent-state bundesland selection into filters for cache+API
    // parity. Single concrete pick → use legacy `bundesland`; multi → use
    // `bundeslands`. Empty / 'all' → no filter (the cache key handles both).
    const concrete = bundeslandIds.filter((b) => b !== 'all');
    const filtersWithBl: EventFilters = {
      ...filters,
      ...(concrete.length === 1 ? { bundesland: concrete[0] } : {}),
      ...(concrete.length > 1 ? { bundeslands: concrete } : {}),
    };
    const cachedRaw = readCache(filtersWithBl);
    const cached = cachedRaw && cachedRaw.events.length > 0 ? cachedRaw : null;

    // Hard reset on cache miss — the previous "stale-while-revalidate"
    // approach left allEvents from the OLD bundesland in state, which
    // when combined with an aborted-mid-flight new fetch could leave
    // the page on "Keine Events gefunden" indefinitely. Clear instead
    // so the skeleton renders cleanly until the new fetch resolves.
    if (cached) {
      setAllEvents(cached.events as unknown as Event[]);
      setApiTotalCount(cached.total);
      setLoading(false);
    } else {
      setLoading(true);
      setAllEvents([]);
      setApiTotalCount(null);
    }

    // Expose state to the console for live debugging when "0 Events"
    // shows up unexpectedly. Type window.__lasstreffenDebug in console.
    if (typeof window !== 'undefined') {
      (window as unknown as { __lasstreffenDebug?: unknown }).__lasstreffenDebug = {
        bundeslandIds,
        primaryBundesland: bundesland.id,
        filters,
        filtersWithBl,
        cacheHit: !!cached,
        controllerId: controller,
      };
    }

    // fn-16 Points-Modus (nur Karte): ein kompakter Snapshot deckt den
    // kompletten AT-Bestand ab — Bundesland/District/Kategorie/Datum/
    // Tier/Flags filtern die Memos unten client-seitig, Filterwechsel
    // kostet daher KEINEN Netzwerk-Roundtrip (Modul-Cache 15 min).
    // Fehler/leerer Snapshot → weiter unten regulärer Batch-Pfad.
    if (mapPoints && pointsEligible(filters)) {
      const points = await fetchMapPointEvents();
      if (controller.signal.aborted || abortRef.current !== controller) return;
      if (points && points.length > 0) {
        setAllEvents(points);
        setApiTotalCount(points.length);
        setPointsMode(true);
        setLoading(false);
        return;
      }
    }

    // MUSS mit warm-cache cron's limit param matchen — sonst hat das UI
    // einen anderen Edge-Cache-Key als der gewärmte Cache und jeder
    // Request triggert eine Cold-Path-DB-Query. 3000 deckt alle aktuell
    // gemessenen (bundesland × category) Counts ab; größere Kombis
    // paginieren via cursor in den Background-Batches unten weiter.
    const BATCH_SIZE = LIST_BATCH_SIZE;
    let acc: Event[] = [];
    let finalTotal: number | null = null;

    try {
      const firstParams = buildParams();
      firstParams.set('limit', String(BATCH_SIZE));
      // Default cache mode → Browser/CDN dürfen die Server-Edge-Cache-Header
      // (s-maxage=60, stale-while-revalidate=300) respektieren. AbortController
      // + Generation-Guard unten verhindern stale-state-overwrites; der Cache
      // ist nur eine Liefer-Optimierung, kein Konsistenz-Mechanismus.
      const firstRes = await fetch(`/api/events?${firstParams.toString()}`, {
        signal: controller.signal,
      });
      // Generation guard: if the user changed filters during the await,
      // abortRef now points at a NEW controller. This response is stale
      // — bail before touching state so we don't overwrite the new
      // fetch's results with old-bundesland events.
      if (controller.signal.aborted || abortRef.current !== controller) return;
      if (!firstRes.ok) throw new Error(`HTTP ${firstRes.status}`);
      const firstData = await firstRes.json();
      if (controller.signal.aborted || abortRef.current !== controller) return;
      const firstEvents: Event[] = firstData.events || [];

      setAllEvents(firstEvents);
      if (typeof firstData.total === 'number') {
        setApiTotalCount(firstData.total);
        finalTotal = firstData.total;
      }
      setLoading(false);

      // Write cache after the very first batch too — that way a quick
      // navigate-away-and-back hits the cache for the first 10k events
      // instead of restarting the 30s+ batch loop. The background loop
      // below will overwrite with the full set when it completes.
      writeCache(filtersWithBl, firstEvents, finalTotal);

      // Ende nur über den Cursor erkennen: die API liefert pro Seite weniger
      // als BATCH_SIZE (PostgREST-Deckel), eine kurze Seite heißt nicht Ende.
      if (!firstData.nextCursor) {
        return;
      }

      // fn-16 Lazy-Modus (Liste): NICHT alle Batches durchladen — Cursor
      // merken, loadMore() holt den nächsten erst am Listenende. Die
      // Hintergrund-Vollschleife unten bleibt der Pfad für Konsumenten
      // ohne lazyBatches.
      if (lazyBatches) {
        const cursor0: string | null = firstData.nextCursor || null;
        if (cursor0) {
          lazyRef.current = {
            cursor: cursor0,
            seen: new Set(firstEvents.map((e) => e.id)),
            acc: [...firstEvents],
            filtersWithBl,
            controller,
          };
          setHasMoreBatches(true);
        }
        return;
      }

      setBackgroundLoading(true);

      const seen = new Set(firstEvents.map((e) => e.id));
      acc = [...firstEvents];
      let cursor: string | null = firstData.nextCursor || null;

      while (cursor) {
        if (controller.signal.aborted || abortRef.current !== controller) break;

        const params = buildParams();
        params.set('limit', String(BATCH_SIZE));
        params.set('cursor', cursor);

        const res = await fetch(`/api/events?${params.toString()}`, {
          signal: controller.signal,
        });
        if (controller.signal.aborted || abortRef.current !== controller) break;
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const data = await res.json();
        if (controller.signal.aborted || abortRef.current !== controller) break;

        const batch: Event[] = data.events || [];
        if (batch.length === 0) break;

        const unique = batch.filter((e) => !seen.has(e.id));
        for (const e of unique) seen.add(e.id);
        acc = [...acc, ...unique];
        setAllEvents(acc);

        cursor = data.nextCursor || null;
      }

      // Persist the full freshly-loaded set so the next navigation hits
      // the cache instead of waiting on the network.
      writeCache(filtersWithBl, acc, finalTotal);
    } catch (err) {
      if ((err as Error).name !== 'AbortError') {
        if (process.env.NODE_ENV === 'development') console.error('Fehler beim Laden der Events:', err);
      }
    } finally {
      setLoading(false);
      setBackgroundLoading(false);
    }
  }, [buildParams, filters, bundeslandIds, bundesland.id, mapPoints, lazyBatches]);

  useEffect(() => {
    fetchEventsProgressive();
    return () => {
      if (abortRef.current) abortRef.current.abort();
    };
  }, [fetchEventsProgressive]);

  // fn-16 Lazy-Modus: EINEN weiteren Batch holen (IntersectionObserver am
  // Listenende triggert das). Generation-Guard wie im Haupt-Fetch — nach
  // Filterwechsel zeigt abortRef auf einen neuen Controller und der
  // Aufruf verpufft.
  const loadMore = useCallback(async () => {
    const ctx = lazyRef.current;
    if (!ctx || loadingMore) return;
    if (ctx.controller.signal.aborted || abortRef.current !== ctx.controller) return;
    setLoadingMore(true);
    try {
      const params = buildParams();
      params.set('limit', '3000'); // = BATCH_SIZE des Erst-Fetches (Edge-Cache-Key-Parität)
      params.set('cursor', ctx.cursor);
      const res = await fetch(`/api/events?${params.toString()}`, { signal: ctx.controller.signal });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();
      if (ctx.controller.signal.aborted || abortRef.current !== ctx.controller) return;
      const batch: Event[] = data.events || [];
      const unique = batch.filter((e) => !ctx.seen.has(e.id));
      for (const e of unique) ctx.seen.add(e.id);
      ctx.acc = [...ctx.acc, ...unique];
      setAllEvents(ctx.acc);
      writeCache(ctx.filtersWithBl, ctx.acc, null);
      const next: string | null = data.nextCursor || null;
      if (!next || batch.length === 0) {
        lazyRef.current = null;
        setHasMoreBatches(false);
      } else {
        ctx.cursor = next;
      }
    } catch {
      // Abbruch/Netzfehler — Sentinel triggert bei Bedarf erneut.
    } finally {
      setLoadingMore(false);
    }
  }, [buildParams, loadingMore]);

  // ── Client-side filtering pipeline ────────────────────────────────────
  const bundeslandEvents = useMemo(() => filterByBundesland(allEvents, bundeslandIds), [allEvents, bundeslandIds]);

  const dedupedEvents = useMemo(() => dedupeEvents(bundeslandEvents), [bundeslandEvents]);

  const finalEvents = useMemo(() => narrowEvents(dedupedEvents, filters), [dedupedEvents, filters]);

  // Category counts for the FilterDrawer — fed off the post-deduplication,
  // pre-category-filter set so each chip shows its own contribution.
  const categoryCounts = useMemo(() => {
    const m: Record<string, number> = {};
    for (const e of dedupedEvents) {
      const c = e.category;
      if (c) m[c] = (m[c] || 0) + 1;
    }
    return m;
  }, [dedupedEvents]);

  // Trust the API count only when neither client-side narrower (district
  // multi or single, category multi) is active.
  const hasClientNarrower =
    !!filters.district ||
    (filters.districts && filters.districts.length > 0) ||
    (filters.categories && filters.categories.length > 0);
  // Punkte-Snapshot = kompletter Bestand: finalEvents IST die exakte Zahl.
  // points.length zu zeigen hieß bei aktivem Datum „609 von 80.000“.
  const totalMatchCount = pointsMode
    ? finalEvents.length
    : bundeslandIds.includes('all') && !hasClientNarrower ? apiTotalCount : null;

  // Scope label priority — show the most specific dimension the user
  // narrowed by, falling back outward:
  //   1. Free-text search → quote the term ("kirtag")
  //   2. District(s) selection → "Graz (Stadt)" / "2 Bezirke"
  //   3. Bundesland(s) selection → "Wien" / "2 Regionen"
  //   4. default → "Österreich"
  // Without (1) the headline of a kirtag-search read "Niederösterreich"
  // because of a stale scope — confusing.
  const scopeLabel = useMemo(() => {
    if (filters.area) return filters.area.label;
    if (filters.search && filters.search.trim()) return tScope('scopeSearch', { term: filters.search.trim() });
    if (filters.topicLabel && filters.tags && filters.tags.length > 0) return tScope('scopeSearch', { term: filters.topicLabel });
    const districtList = filters.districts && filters.districts.length > 0
      ? filters.districts
      : filters.district ? [filters.district] : [];
    if (districtList.length === 1) return displayDistrictName(districtList[0]);
    if (districtList.length > 1) return tScope('scopeDistricts', { count: districtList.length });
    const concrete = bundeslandIds.filter((b) => b !== 'all');
    if (concrete.length === 0) return tScope('austria');
    if (concrete.length === 1) {
      const name = SITE_REGIONS.find((b) => b.id === concrete[0])?.name ?? concrete[0];
      return locale === 'de' ? name : bundeslandDisplayName(concrete[0], locale);
    }
    return tScope('scopeRegions', { count: concrete.length });
  }, [bundeslandIds, filters.area, filters.search, filters.topicLabel, filters.tags, filters.districts, filters.district, locale, tScope]);

  const previewCount = useCallback(
    async (draft: EventFilters, blIds: string[], signal?: AbortSignal): Promise<EventPreview | null> => {
      try {
        // Punkte-Snapshot (Modul-Cache): dieselbe client-seitige Rechnung
        // wie finalEvents, also exakt die Zahl, die die Liste danach zeigt.
        if (mapPoints && pointsEligible(draft)) {
          const points = await fetchMapPointEvents();
          if (signal?.aborted) return null;
          if (points && points.length > 0) {
            const deduped = dedupeEvents(filterByBundesland(points, blIds));
            const counts: Record<string, number> = {};
            for (const e of deduped) if (e.category) counts[e.category] = (counts[e.category] || 0) + 1;
            return { count: narrowEvents(deduped, draft).length, categoryCounts: counts };
          }
        }
        // Server-Pfad (Tags, Suche, Ort …): dieselbe erste Seite, die die
        // Liste nach dem Übernehmen lädt (gleiche URL, also Cache-Treffer),
        // mit derselben client-seitigen Zusammenfassung.
        const params = buildEventParams(draft, blIds);
        params.set('limit', String(LIST_BATCH_SIZE));
        const res = await fetch(`/api/events?${params.toString()}`, { signal });
        if (!res.ok) return null;
        const json = await res.json();
        const deduped = dedupeEvents(filterByBundesland((json.events ?? []) as Event[], blIds));
        if (!json.nextCursor) {
          const counts: Record<string, number> = {};
          for (const e of deduped) if (e.category) counts[e.category] = (counts[e.category] || 0) + 1;
          return { count: narrowEvents(deduped, draft).length, categoryCounts: counts };
        }
        // Mehr als eine Seite: Zählung am Server (ohne Titel-Zusammenfassung).
        const countParams = buildEventParams(draft, blIds);
        countParams.set('countOnly', 'true');
        const countRes = await fetch(`/api/events?${countParams.toString()}`, { signal });
        if (!countRes.ok) return null;
        const countJson = await countRes.json();
        return typeof countJson.total === 'number' ? { count: countJson.total, approximate: true } : null;
      } catch {
        return null;
      }
    },
    [mapPoints],
  );

  return {
    filters,
    setFilters,
    previewCount,
    bundeslandIds,
    setBundeslandIds,
    allEvents,
    finalEvents,
    loading,
    backgroundLoading,
    apiTotalCount,
    totalMatchCount,
    categoryCounts,
    scopeLabel,
    bundesland,
    loadMore,
    hasMoreBatches,
    loadingMore,
  };
}
