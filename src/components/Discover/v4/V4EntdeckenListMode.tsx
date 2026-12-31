'use client';

/**
 * V4EntdeckenListMode — Default-Tab auf /entdecken (Phase 4.1).
 *
 * Verwendet die EXAKT gleichen Komponenten wie /map heute:
 *   - useFilteredEvents() — Daten + Filter-State (Phase-4.1 extract aus map/page.tsx)
 *   - <EventListView/>    — Liste mit Sort + Infinite-Scroll
 *   - <FilterDrawer/>     — Wann / Region / Kategorie / Mit wem / Preis
 *
 * Region und Tage stehen im Kopf der Seite (V4EntdeckenControls per Portal),
 * die Kategorien als Textreihe darunter; alle schreiben in denselben Stand.
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useTranslations } from 'next-intl';
import { EventListView } from '@/components/MapV3/EventListView';
import { FilterDrawer } from '@/components/MapV3/FilterDrawer';
import { applyDatePreset } from '@/components/MapV3/datePresets';
import { countActiveFilters } from '@/components/MapV3/tokens';
import { V4EntdeckenControls } from '@/components/Discover/v4/V4EntdeckenControls';
import { V4EntdeckenShelves, type ShelfPreset } from '@/components/Discover/v4/V4EntdeckenShelves';
import { hasNarrowing } from '@/components/Discover/v4/shelves-select';
import { useFilteredEvents } from '@/lib/v4/use-filtered-events';
import { CATEGORIES } from '@/lib/categories';
import { categoryLabel } from '@/lib/i18n/category-labels';
import { useBoostedIds } from '@/lib/hooks/useBoostedIds';
import type { EventFilters } from '@/types/events';
import { AdSlot } from '@/components/Ads/AdSlot';
import { AD_MIN_ITEMS } from '@/lib/ads/ad-units';

interface V4EntdeckenListModeProps {
  /** Optional starting bundesland id ('burgenland', 'wien', etc.) from URL */
  initialBundeslandIds?: string[];
  /** Optional starting filter set from URL (district, search, etc.) */
  initialFilters?: Partial<EventFilters>;
  /** Platz für Region und Tage im Kopf der Seite. */
  controlsSlot?: HTMLElement | null;
}

export function V4EntdeckenListMode({
  initialBundeslandIds,
  initialFilters,
  controlsSlot,
}: V4EntdeckenListModeProps) {
  const t = useTranslations('Discover');
  const tCat = useTranslations('Categories');
  const {
    filters, setFilters,
    bundeslandIds, setBundeslandIds,
    finalEvents, loading,
    totalMatchCount, categoryCounts, scopeLabel,
    loadMore, hasMoreBatches, loadingMore, previewCount,
  } = useFilteredEvents(initialBundeslandIds, initialFilters, {
    // fn-16 Option A (User-Go 2026-07-16): die Liste läuft wie die Karte
    // über den Points-Snapshot — exakter Zähler, global korrekte
    // Sortierung, Filter ohne Netzwerk. Anzeige-Details hydratisiert
    // EventListView fürs sichtbare Fenster (useDetailHydration).
    mapPoints: true,
    // Fallback-Pfad für Volltext/Tags (nicht snapshot-fähig): Batches
    // lazy statt Hintergrund-Vollschleife.
    lazyBatches: true,
  });

  const [filterOpen, setFilterOpen] = useState(false);
  const boostedIds = useBoostedIds();

  // Regale (Variante „Regale", 2026-10-22) nur ohne Einschränkung: eine
  // Suche, ein Deep-Link oder „Alle anzeigen" blendet zur reinen Liste um.
  const curated = !hasNarrowing(filters as Record<string, unknown>, bundeslandIds);
  const onPreset = useCallback((preset: ShelfPreset) => {
    const r = applyDatePreset(preset);
    if (r) setFilters((f) => ({ ...f, dateFrom: r.dateFrom, dateTo: r.dateTo }));
  }, [setFilters]);
  const onCategory = useCallback((category: string) => {
    setFilters((f) => ({ ...f, category, categories: undefined, tags: undefined }));
  }, [setFilters]);
  const onRegion = useCallback((id: string) => {
    setBundeslandIds([id]);
    // Bezirk und Ort gehören zur alten Region.
    setFilters((f) => ({ ...f, district: undefined, districts: undefined, placeName: undefined, placePostalCode: undefined }));
  }, [setBundeslandIds, setFilters]);
  const onDay = useCallback((day: string) => {
    setFilters((f) => ({ ...f, dateFrom: day, dateTo: day }));
  }, [setFilters]);
  const onFree = useCallback(() => {
    setFilters((f) => ({ ...f, priceTier: 'gratis' }));
  }, [setFilters]);

  // Ein Batch Vorsprung: der erste Cursor-Batch (10-13 s Micro-DB, nie im
  // Edge-Cache) startet direkt nach dem Erst-Paint im Hintergrund, damit
  // der User beim Durchscrollen der ersten 3000 nicht sichtbar wartet.
  // Bewusst NUR einer (Ref-Guard) — mehr wäre wieder die alte Vollschleife.
  const prefetchedRef = useRef(false);
  useEffect(() => {
    if (hasMoreBatches && !prefetchedRef.current) {
      prefetchedRef.current = true;
      loadMore();
    }
  }, [hasMoreBatches, loadMore]);

  // Daten nachladen erst am ECHTEN Listenende (rootMargin 0): EventListView
  // expandiert ihr internes Render-Fenster selbst gierig bis Viewport+200px
  // — mit Vorlauf würde dieser Sentinel dauerfeuern und de facto wieder
  // alle Batches durchladen. So schiebt die interne Expansion den Sentinel
  // beim Scrollen vor sich her; er feuert nur, wenn die GELADENEN Daten
  // wirklich durchgescrollt sind.
  const sentinelRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = sentinelRef.current;
    if (!el || !hasMoreBatches) return;
    const io = new IntersectionObserver(
      (entries) => { if (entries[0].isIntersecting) loadMore(); },
      { rootMargin: '0px' },
    );
    io.observe(el);
    return () => io.disconnect();
  }, [hasMoreBatches, loadMore]);

  // FilterDrawer.resultCount is typed `number` (not nullable).
  // totalMatchCount is null when a client narrower is active — fall back
  // to the length of the post-filter list so the CTA always has a value.
  const resultCount = totalMatchCount ?? finalEvents.length;

  const selectedCategories = filters.categories ?? (filters.category ? [filters.category] : []);
  // Häufigste zuerst; bis die Zahlen da sind, in der Reihenfolge der Taxonomie.
  const categories = useMemo(
    () => CATEGORIES.filter((c) => c !== 'Sonstiges')
      .map((c, i) => ({ c, i, n: categoryCounts[c] ?? 0 }))
      .sort((a, b) => b.n - a.n || a.i - b.i)
      .map(({ c }) => c),
    [categoryCounts],
  );
  const activeFilters = countActiveFilters(filters) + (filters.categories?.length ? 1 : 0) + (filters.districts?.length ? 1 : 0);
  const catClass = (on: boolean) =>
    'press-haptic shrink-0 py-2 text-[15.5px] font-semibold whitespace-nowrap transition-colors ' +
    (on ? 'text-[var(--v4-ink)]' : 'text-[var(--v4-ink-70)] hover:text-[var(--v4-ink)]');

  return (
    <div className="max-w-[1180px] mx-auto px-5 md:px-14 pb-20">
      {controlsSlot && createPortal(
        <V4EntdeckenControls
          bundeslandIds={bundeslandIds}
          onRegion={onRegion}
          range={{ from: filters.dateFrom, to: filters.dateTo }}
          overview={curated}
          onDay={onDay}
        />,
        controlsSlot,
      )}

      <div className="flex items-center gap-5 pt-3">
        <div role="group" aria-label={t('categoriesAria')} className="no-scrollbar flex min-w-0 flex-1 gap-6 md:gap-[30px] overflow-x-auto">
          <button
            type="button"
            aria-pressed={selectedCategories.length === 0}
            onClick={() => setFilters((f) => ({ ...f, category: undefined, categories: undefined }))}
            className={catClass(selectedCategories.length === 0)}
          >
            {t('allCategories')}
          </button>
          {categories.map((c) => (
            <button key={c} type="button" aria-pressed={selectedCategories.includes(c)} onClick={() => onCategory(c)} className={catClass(selectedCategories.includes(c))}>
              {categoryLabel(tCat, c)}
            </button>
          ))}
        </div>
        <button
          type="button"
          onClick={() => setFilterOpen(true)}
          className="press-haptic inline-flex h-[44px] shrink-0 items-center gap-2 rounded-[11px] border border-white/30 px-3.5 text-[15px] font-semibold text-[var(--v4-ink)] transition-colors hover:border-white/60"
        >
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
            <path d="M4 7h16M7 12h10M10 17h4"/>
          </svg>
          {t('filter')}
          {activeFilters > 0 && <span className="text-[var(--v4-brand-soft)]">{activeFilters}</span>}
        </button>
      </div>

      {curated && (
        <V4EntdeckenShelves
          events={finalEvents}
          loading={loading}
          onPreset={onPreset}
          onCategory={onCategory}
          onFree={onFree}
        />
      )}

      {/* Nur in der Übersicht, nie zwischen Filter und Ergebnis. */}
      {curated && <AdSlot unit="uebersicht" eligible={!loading && finalEvents.length >= AD_MIN_ITEMS} />}

      {!curated && (
        <button
          type="button"
          onClick={() => { setFilters({}); setBundeslandIds(['all']); }}
          className="press-haptic mt-5 inline-flex items-center gap-1.5 text-[15px] font-semibold text-[var(--v4-brand-soft)] hover:text-white"
        >
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M15 5l-7 7 7 7"/></svg>
          {t('backToOverview')}
        </button>
      )}

      <div className={curated ? 'mt-14 md:mt-[72px]' : 'mt-3'}>
      {/* Liste — same component as /map */}
      <EventListView
        events={finalEvents}
        loading={loading}
        totalCount={totalMatchCount}
        scopeLabel={scopeLabel}
        boostedIds={boostedIds}
      />
      </div>

      {/* Lazy-Batches-Sentinel (fn-16): triggert loadMore am Listenende. */}
      {hasMoreBatches && (
        <div ref={sentinelRef} className="py-8 flex justify-center">
          {loadingMore ? (
            <span className="inline-flex items-center gap-2 text-[13px] text-[var(--v4-ink-50)]">
              <span className="animate-spin rounded-full h-4 w-4 border-2 border-[var(--v4-hairline-3)] border-t-[var(--v4-ink)]" />
              {t('loadingMore')}
            </span>
          ) : (
            <span className="text-[13px] text-[var(--v4-ink-50)]">{t('scrollForMore')}</span>
          )}
        </div>
      )}

      {/* Filter-Drawer — same component as /map */}
      <FilterDrawer
        open={filterOpen}
        onClose={() => setFilterOpen(false)}
        filters={filters}
        onFiltersChange={setFilters}
        bundeslandIds={bundeslandIds}
        onBundeslandIdsChange={setBundeslandIds}
        resultCount={resultCount}
        categoryCounts={categoryCounts}
        previewCount={previewCount}
      />

    </div>
  );
}
