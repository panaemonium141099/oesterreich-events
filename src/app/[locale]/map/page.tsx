'use client';

/**
 * /map: helle Karte mit Liste (docs/design/seiten-2026-12/karte-hell.jpg).
 * Desktop: Suche, Filter und Liste links, die Karte rechts. Handy: Karte oben,
 * die Liste darunter lässt sich hochziehen. Der gefilterte Bereich (Land,
 * Bundesland, Bezirk, Gemeinde) ist umrandet, wie in der App.
 *
 * Daten und Filter kommen aus useFilteredEvents (auch für /entdecken). Ohne
 * gewählten Bereich folgt die Liste dem Kartenausschnitt.
 *
 * Event-Details öffnen über router.push auf der Event-Adresse: die abfangende
 * Route @modal/(.)events zeigt das Sheet, die Karte bleibt darunter stehen.
 */
import { useState, useEffect, useCallback, useMemo, useRef, Suspense } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { useSearchParams, useRouter } from 'next/navigation';
import dynamic from 'next/dynamic';
import type { EventFilters } from '@/types/events';
import { MapTopBar } from '@/components/MapV3/MapTopBar';
import { FilterDrawer } from '@/components/MapV3/FilterDrawer';
import { MapFilterChips, districtLabel } from '@/components/MapV3/MapFilterChips';
import { MapEventPanel } from '@/components/MapV3/MapEventPanel';
import { dayRange } from '@/components/MapV3/dayRange';
import { T } from '@/components/MapV3/tokens';
import { MapLoadingOverlay } from '@/components/Map/MapLoadingOverlay';
import { LocationBanner } from '@/components/Map/LocationBanner';
import { type Bundesland } from '@/lib/bundeslaender';
import { SITE_REGIONS } from '@/lib/site/regions';
import { useAuth } from '@/lib/supabase/auth-context';
import { storeLocation } from '@/lib/geolocation';
import type { MapView } from '@/components/Map/EventMap';
import { loadPlacePolygons, useMapArea } from '@/lib/map/use-map-area';
import { makeArea } from '@/lib/map/area';
import { addViennaDays, viennaDayDiff, viennaWeekday } from '@/lib/utils/event-time';
import type { Event } from '@/types/events';
import { useFilteredEvents } from '@/lib/v4/use-filtered-events';
import { useBoostedIds } from '@/lib/hooks/useBoostedIds';

/** Eigene Komponente statt Inline-JSX im dynamic()-loading-Slot, damit
 *  useTranslations greift (Hooks brauchen einen Komponenten-Kontext). */
function MapLoadingFallback() {
  const t = useTranslations('MapPage');
  return (
    <div className="absolute inset-0 flex items-center justify-center" style={{ background: T.panel }}>
      <div className="text-center">
        <div className="animate-spin rounded-full h-10 w-10 border-2 border-neutral-300 border-t-neutral-900 mx-auto mb-3" />
        <p style={{ color: T.ink60, fontSize: 13, fontWeight: 500 }}>{t('loadingMap')}</p>
      </div>
    </div>
  );
}

const EventMap = dynamic(() => import('@/components/Map/EventMap'), {
  ssr: false,
  loading: () => <MapLoadingFallback />,
});

const NO_ARTISTS = new Set<string>();

export default function MapPage() {
  const t = useTranslations('MapPage');
  return (
    <Suspense
      fallback={
        <div className="h-[calc(100vh-4rem)] flex items-center justify-center" style={{ background: T.panel }}>
          <div className="animate-spin rounded-full h-10 w-10 border-2 border-neutral-300 border-t-neutral-900" />
        </div>
      }
    >
      {/* SR-only H1 — keeps the SEO check green; visible H1 lives in
          EventListView when list-view is active. */}
      <h1 className="sr-only">
        {t('srTitle')}
      </h1>
      <MapPageInner />
    </Suspense>
  );
}

/** Ab dieser Zoomstufe meint ein Ausschnitt ohne Filter eine Gegend, nicht das Land. */
const VIEW_ZOOM = 8.5;

/** Höhe der Liste am Handy: nur die Überschrift, die Hälfte oder fast alles. */
const SHEETS = { low: '172px', half: '52%', high: 'calc(100% - 136px)' } as const;
type Sheet = keyof typeof SHEETS;
const SHEET_ORDER: Sheet[] = ['low', 'half', 'high'];

function MapPageInner() {
  const t = useTranslations('MapPage');
  const locale = useLocale();
  const router = useRouter();
  const searchParams = useSearchParams();
  const { user, profile, loading: authLoading, profileComplete } = useAuth();

  // Hydrate state from URL on mount
  const initialSearch = searchParams.get('search') || '';
  // Multi takes precedence over single, mirrors the API contract.
  // Without this, "?bundeslands=wien" silently fell back to the default
  // 'all' because the init reader only knew the legacy singular param,
  // so the map rendered every Austria event instead of just Wien.
  const initialBundeslandsParam = searchParams.get('bundeslands');
  const initialBundeslandIds = initialBundeslandsParam
    ? initialBundeslandsParam.split(',').map((s) => s.trim()).filter(Boolean)
    : (() => {
        const single = searchParams.get('bundesland');
        return single && single !== 'all' ? [single] : ['all'];
      })();
  const initialBundeslandId = initialBundeslandIds[0] ?? 'all';
  const initialCategory = searchParams.get('category') || '';
  const initialCategoriesParam = searchParams.get('categories');
  const initialCategories = initialCategoriesParam
    ? initialCategoriesParam.split(',').map((s) => s.trim()).filter(Boolean)
    : null;
  const initialDistrictsParam = searchParams.get('districts');
  const initialDistricts = initialDistrictsParam
    ? initialDistrictsParam.split(',').map((s) => s.trim()).filter(Boolean)
    : null;
  const initialSortParam = searchParams.get('sort');
  const initialSort: 'date' | 'score' | 'relevance' | undefined =
    initialSortParam === 'score' || initialSortParam === 'relevance' || initialSortParam === 'date'
      ? initialSortParam
      : undefined;
  const initialLat = searchParams.get('lat') ? parseFloat(searchParams.get('lat')!) : null;
  const initialLng = searchParams.get('lng') ? parseFloat(searchParams.get('lng')!) : null;
  const initialZoom = searchParams.get('zoom') ? parseFloat(searchParams.get('zoom')!) : null;

  const hasUrlContext =
    !initialBundeslandIds.includes('all') ||
    initialCategory !== '' ||
    !!initialCategories ||
    !!initialDistricts ||
    initialSearch !== '' ||
    (initialLat !== null && initialLng !== null);

  // initialBundeslandId used only for flyTo fallback below (unused variable suppressed by usage)
  void initialBundeslandId;
  const flyToCoords =
    initialLat && initialLng ? { lat: initialLat, lng: initialLng, zoom: initialZoom || 13 } : null;

  // Redirect to complete-profile if logged in but profile incomplete
  useEffect(() => {
    if (!authLoading && user && profile && !profileComplete) {
      router.replace('/auth/complete-profile');
    }
  }, [authLoading, user, profile, profileComplete, router]);

  // ── Page-local state ───────────────────────────────────────────────────
  const [filterOpen, setFilterOpen] = useState(false);
  const [hoveredEventId, setHoveredEventId] = useState<string | null>(null);
  const [selected, setSelected] = useState<{ id: string; event: Event } | null>(null);
  const [view, setView] = useState<MapView | null>(null);
  const [sheet, setSheet] = useState<Sheet>('half');
  const [dynamicFlyTo, setDynamicFlyTo] = useState<{ lat: number; lng: number; zoom: number } | null>(null);

  // ── Phase 4.1: Data-pipeline lebt jetzt in einem geteilten Hook (auch
  // von /entdecken konsumiert). Map-spezifischer State (userLocation,
  // flyto, hoveredEventId, view, mapChips, filterOpen) bleibt in der Page.
  const initialFilters: Partial<EventFilters> = {
    ...(initialSearch ? { search: initialSearch } : {}),
    ...(initialCategory ? { category: initialCategory } : {}),
    ...(initialCategories ? { categories: initialCategories } : {}),
    ...(initialDistricts ? { districts: initialDistricts } : {}),
    ...(initialSort ? { sort: initialSort } : {}),
  };

  const {
    filters, setFilters,
    bundeslandIds, setBundeslandIds,
    finalEvents, loading,
    categoryCounts, scopeLabel,
    bundesland, previewCount,
  } = useFilteredEvents(initialBundeslandIds, initialFilters, {
    // fn-16: Karte konsumiert den kompakten Points-Snapshot (ein Request
    // statt ~30 Batches); Marker-Popups laden das volle Event lazy nach.
    mapPoints: true,
  });

  // Paid-boosted events → rendered unclustered + highlighted on the map.
  // Aus dem frischen /api/events/boosted (siehe useBoostedIds), NICHT aus dem
  // 2 h edge-gecachten /api/events-Payload — so verschwindet ein beendeter
  // Boost quasi sofort von der Karte.
  const boostedIds = useBoostedIds();

  // Old single-state shim so child components that still take a `Bundesland`
  // prop keep working unchanged.
  const setBundesland = useCallback((bl: Bundesland) => {
    setBundeslandIds(bl.id === 'all' ? ['all'] : [bl.id]);
  }, [setBundeslandIds]);

  // page_view wird jetzt global vom PageviewTracker (Root-Layout) erfasst.

  // Phase 4.1: legacy /map?view=list redirects to /entdecken?mode=list.
  // The EventListView lives on /entdecken now.
  useEffect(() => {
    if (searchParams.get('view') === 'list') {
      router.replace('/entdecken?mode=list');
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const area = useMapArea(filters, bundeslandIds);

  // Nur die letzte Ortswahl zählt, wenn zwei Flächen gleichzeitig laden.
  const placeRequest = useRef(0);
  const handleGemeindeSelect = async (g: { name: string; bundeslandId: string; lat: number; lng: number; postalCode?: string }) => {
    const request = ++placeRequest.current;
    const cleared = { district: undefined, districts: undefined, search: undefined, bbox: undefined, bboxLabel: undefined, area: undefined, placeName: undefined, placePostalCode: undefined };
    const bl = SITE_REGIONS.find((b) => b.id === g.bundeslandId);
    // Wien ist Stadt und Bundesland in einem.
    if (g.bundeslandId === 'wien') {
      if (bl) setBundesland(bl);
      setFilters((prev) => ({ ...prev, ...cleared }));
      return;
    }
    const polygons = await loadPlacePolygons({ gemeinde: g.name, bundesland: g.bundeslandId, ...(g.postalCode ? { plz: g.postalCode } : {}) });
    if (request !== placeRequest.current) return;
    if (bl) setBundesland(bl);
    if (polygons) {
      const { key, bbox } = makeArea(`${g.bundeslandId}:${g.name}:${g.postalCode ?? ''}`, polygons);
      setFilters((prev) => ({ ...prev, ...cleared, area: { key, label: g.name, bbox, polygons } }));
      return;
    }
    // Ohne Fläche (Deutschland): Umkreis um den Mittelpunkt, Städte etwas weiter.
    const CAPITALS = /^(graz|linz|salzburg|innsbruck|klagenfurt|bregenz|eisenstadt|st\.?\s*p[oö]lten)$/i;
    const radiusKm = CAPITALS.test(g.name) ? 12 : 6;
    const dLat = radiusKm / 111;
    const dLng = radiusKm / (111 * Math.cos((g.lat * Math.PI) / 180));
    setFilters((prev) => ({ ...prev, ...cleared, bbox: [g.lat - dLat, g.lng - dLng, g.lat + dLat, g.lng + dLng], bboxLabel: g.name }));
    setTimeout(() => setDynamicFlyTo({ lat: g.lat, lng: g.lng, zoom: 13 }), 300);
  };

  // Bei jeder neuen Auswahl der Filter passt das markierte Event nicht mehr.
  useEffect(() => { setSelected(null); }, [filters, bundeslandIds]);

  // Ohne Ort im Filter zeigt die Liste, was auf der Karte zu sehen ist.
  const scoped = !!(filters.area || filters.bbox || filters.search || filters.districts?.length || filters.district)
    || !bundeslandIds.includes('all');
  const inView = !scoped && view != null && view.zoom >= VIEW_ZOOM;
  const listed = useMemo(() => {
    if (!inView || !view) return finalEvents;
    const [west, south, east, north] = view.bbox;
    return finalEvents.filter((e) => e.longitude != null && e.latitude != null
      && e.longitude >= west && e.longitude <= east && e.latitude >= south && e.latitude <= north);
  }, [finalEvents, inView, view]);

  const { dateFrom, dateTo } = filters;
  const districts = filters.districts?.length ? filters.districts : filters.district ? [filters.district] : [];
  const title = inView ? t('inView')
    : filters.bboxLabel ?? (!filters.area && !filters.search && districts.length === 1 ? districtLabel(t, districts[0]) : scopeLabel);
  const when = !dateFrom && !dateTo ? ''
    : dateFrom && dateTo && viennaWeekday(dateFrom) === 6 && addViennaDays(dateFrom, 1) === dateTo ? t('onWeekend')
    : dateFrom && dateFrom === dateTo ? t('onDay', { day: dayRange(dateFrom, dateTo, locale, 'long') })
    : dayRange(dateFrom, dateTo, locale, 'long');
  // Mehr als ein Wochenende: die Uhrzeit allein sagt nicht mehr, an welchem Tag.
  const showDates = !dateFrom || !dateTo || viennaDayDiff(dateFrom, dateTo) > 1;

  const listRef = useRef<HTMLDivElement>(null);
  const onSelect = useCallback((picked: { id: string; event: Event } | null) => {
    setSelected(picked);
    if (!picked) return;
    setSheet((s) => (s === 'low' ? 'half' : s));
    listRef.current?.scrollTo({ top: 0, behavior: 'smooth' });
  }, []);

  // Griff der Liste am Handy: ziehen oder antippen.
  const dragFrom = useRef<number | null>(null);
  const step = (by: -1 | 1) => setSheet((s) => SHEET_ORDER[Math.min(2, Math.max(0, SHEET_ORDER.indexOf(s) + by))]);
  const endDrag = (y: number) => {
    const moved = dragFrom.current == null ? 0 : dragFrom.current - y;
    dragFrom.current = null;
    if (Math.abs(moved) > 24) step(moved > 0 ? 1 : -1);
    else setSheet((s) => (s === 'high' ? 'half' : s === 'half' ? 'high' : 'half'));
  };

  return (
    // Höhe = Viewport minus globale V4TopNav (h-16). dvh für die Adressleiste
    // mobiler Browser, vh für ältere.
    <div
      data-map-page
      className="relative h-[calc(100vh-4rem)] overflow-hidden bg-[var(--v4-surface)] supports-[height:100dvh]:h-[calc(100dvh-4rem)] md:grid md:grid-cols-[minmax(340px,460px)_minmax(0,1fr)]"
      style={{ '--map-sheet': SHEETS[sheet], '--map-below': SHEETS[sheet === 'high' ? 'half' : sheet] } as React.CSSProperties}
    >
      {/* Links im dunklen Teil; am Handy liegen Suche und Filter über der Karte, die Liste darunter. */}
      <div className="contents md:col-start-1 md:row-start-1 md:flex md:min-h-0 md:flex-col md:px-6 md:pt-[22px]">
      <div className="absolute inset-x-3 top-3 z-20 grid gap-2.5 md:static md:gap-3">
        <MapTopBar
          filters={filters}
          onFiltersChange={setFilters}
          bundesland={bundesland}
          onGemeindeSelect={handleGemeindeSelect}
          onBundeslandFilter={(id) => {
            // Replace the active bundesland selection — same UX as picking
            // the chip in the FilterDrawer. Clear district + search + bbox
            // so a stale narrow scope doesn't shadow the new bundesland.
            // Single setFilters so MapTopBar doesn't have to do a second
            // call (and reintroduce stale state via the spread).
            setBundeslandIds([id]);
            setFilters((prev) => ({
              ...prev,
              district: undefined,
              districts: undefined,
              search: undefined,
              bbox: undefined,
              bboxLabel: undefined,
              area: undefined,
            }));
            setDynamicFlyTo(null);
          }}
          onDistrictFilter={(blId, district) => {
            // Same as above — replace bundesland + districts, clear search/bbox.
            setBundeslandIds([blId]);
            setFilters((prev) => ({
              ...prev,
              districts: [district],
              district: undefined,
              search: undefined,
              bbox: undefined,
              bboxLabel: undefined,
              area: undefined,
            }));
            setDynamicFlyTo(null);
          }}
          onKeywordSearch={(q) => {
            // Reset the active scope so the keyword runs against all of
            // Austria, then apply the search. Without the reset a leftover
            // Wien-scope from a previous query would silently narrow the
            // new keyword (e.g. "kirtag" → only Wien kirtage).
            setBundeslandIds(['all']);
            setFilters((prev) => ({
              ...prev,
              search: q,
              districts: undefined,
              district: undefined,
              categories: undefined,
              category: undefined,
              bbox: undefined,
              bboxLabel: undefined,
              area: undefined,
              placeName: undefined,
              placePostalCode: undefined,
            }));
            setDynamicFlyTo(null);
          }}
        />

        <MapFilterChips
          filters={filters}
          setFilters={setFilters}
          bundeslandIds={bundeslandIds}
          setBundeslandIds={setBundeslandIds}
          onOpenFilter={() => setFilterOpen(true)}
        />
      </div>
        <div className="absolute inset-x-0 bottom-0 z-10 flex h-[var(--map-sheet)] flex-col rounded-t-[18px] bg-[var(--v4-surface)] transition-[height] duration-300 motion-reduce:transition-none md:static md:mt-5 md:h-auto md:min-h-0 md:flex-1 md:rounded-none">
          <button
            type="button"
            aria-label={t(sheet === 'high' ? 'listLess' : 'listMore')}
            aria-expanded={sheet === 'high'}
            onPointerDown={(e) => { dragFrom.current = e.clientY; e.currentTarget.setPointerCapture(e.pointerId); }}
            onPointerUp={(e) => endDrag(e.clientY)}
            onPointerCancel={() => { dragFrom.current = null; }}
            onKeyDown={(e) => {
              if (e.key === 'ArrowUp') step(1);
              else if (e.key === 'ArrowDown') step(-1);
              else if (e.key === 'Enter' || e.key === ' ') setSheet((s) => (s === 'high' ? 'half' : 'high'));
              else return;
              e.preventDefault();
            }}
            className="flex h-7 w-full shrink-0 touch-none items-center justify-center md:hidden"
          >
            <span className="h-[5px] w-11 rounded-full bg-white/30"/>
          </button>
          <div ref={listRef} className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-[18px] pb-[76px] md:-mx-6 md:px-6 md:pb-0">
            <MapEventPanel
              title={title}
              when={when}
              events={listed}
              loading={loading}
              boostedIds={boostedIds}
              selected={selected}
              onHover={setHoveredEventId}
            />
          </div>
        </div>
      </div>

      <div className="absolute inset-x-0 top-0 bottom-[var(--map-below)] z-0 md:relative md:inset-auto md:col-start-2 md:row-start-1 md:h-full">
        <EventMap
          events={finalEvents}
          hoveredEventId={hoveredEventId}
          selectedEventId={selected?.id ?? null}
          onSelect={onSelect}
          onView={setView}
          area={area}
          showDates={showDates}
          flyToCoords={dynamicFlyTo || flyToCoords}
          bundesland={bundesland}
          artistEventIds={NO_ARTISTS}
          boostedEventIds={boostedIds}
        />
        <MapLoadingOverlay loading={loading}/>
        <LocationBanner
          onLocationFound={(lat, lng) => {
            storeLocation(lat, lng);
            setDynamicFlyTo({ lat, lng, zoom: 12 });
          }}
          suppressAutoFly={hasUrlContext}
        />
      </div>

      {/* Filter drawer */}
      <FilterDrawer
        open={filterOpen}
        onClose={() => setFilterOpen(false)}
        previewCount={previewCount}
        filters={filters}
        onFiltersChange={(f) => {
          setFilters(f);
        }}
        bundeslandIds={bundeslandIds}
        onBundeslandIdsChange={(ids) => {
          setBundeslandIds(ids);
          // Switching the bundesland set invalidates any district pick —
          // a "Graz (Stadt)" chip while jumping to "Wien only" would just
          // produce zero hits.
          setFilters((prev) => (prev.district || prev.districts
            ? { ...prev, district: undefined, districts: undefined }
            : prev));
          setDynamicFlyTo(null);
        }}
        resultCount={finalEvents.length}
        categoryCounts={categoryCounts}
      />
    </div>
  );
}
