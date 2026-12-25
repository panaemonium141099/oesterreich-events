'use client';

/**
 * EventListView — Variante A · Liste view for /map.
 *
 * Light-mode grouped list ("Heute / Morgen / Wochenende / Diese Woche /
 * Später"), 2-column on desktop, 1-column on mobile, with sort tabs
 * (Datum · Distanz · Score). Replaces the old dark Sidebar list.
 *
 * Renders the SAME `Event[]` set the map shows so toggling between
 * Karte/Liste is instant — no refetch, just a reflow.
 */
import { useMemo, useState, useEffect, useRef } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import type { Event } from '@/types/events';
import { CardTextSkeleton, ShelfCard } from '@/components/Discover/v4/shelf-ui';

/**
 * v4 dark-theme tokens — used since Phase 4.2 (after EventListView wandered
 * von /map nach /entdecken). EventListView wird nur noch auf /entdecken
 * gerendert, daher konnten die hellen MapV3-Tokens lokal auf v4 dark
 * umgemappt werden ohne andere MapV3-Konsumenten zu treffen.
 */
const T = {
  bg: 'transparent',                                  // page bg already var(--v4-surface)
  panel: 'var(--v4-surface-inset)',
  border: 'var(--v4-hairline-2)',
  ink: 'var(--v4-ink)',
  ink70: 'var(--v4-ink-70)',
  ink60: 'var(--v4-ink-50)',
  ink50: 'var(--v4-ink-50)',
  shadow: 'none',
} as const;
import { distanceKm } from '@/lib/geolocation';
import { locationOutputs } from '@/lib/location/gating';
import { useDetailHydration } from '@/lib/v4/use-detail-hydration';
import { EVENT_TZ, addViennaDays, toViennaDate, viennaDayStart, viennaToday, viennaWeekday } from '@/lib/utils/event-time';

import { DE_LOCALE } from '@/lib/site/intl';

export type ListSortMode = 'date' | 'distance' | 'score';

interface EventListViewProps {
  events: Event[];
  loading: boolean;
  /** User location for distance sort + km display. Null when not granted. */
  userLocation?: { lat: number; lng: number } | null;
  /** Total count from the API (may exceed loaded). Shown in the headline. */
  totalCount?: number | null;
  /** Subtitle shown next to "Liste" — e.g. "Heute · Burgenland". */
  scopeLabel?: string;
  /** Effektiv geboostete Event-IDs (frisch via useBoostedIds). Diese Events
   *  werden als "Anzeige"-Sektion ganz oben gepinnt. */
  boostedIds?: Set<string>;
}

const PAGE_SIZE = 30;

export function EventListView({
  events,
  loading,
  userLocation,
  totalCount,
  scopeLabel,
  boostedIds,
}: EventListViewProps) {
  const t = useTranslations('MapPage');
  const locale = useLocale();
  // de-AT bleibt das Zahlen-/Datumsformat auf Deutsch; EN nutzt en-GB.
  const fmt = locale === 'de' ? DE_LOCALE : 'en-GB';
  // Default to "Top" so the list opens with the highest-scored events
  // visible regardless of where the user came from. Datum/Distanz remain
  // one click away.
  const [sort, setSort] = useState<ListSortMode>('score');
  const [visibleCount, setVisibleCount] = useState(PAGE_SIZE);
  const loaderRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setVisibleCount(PAGE_SIZE);
  }, [events.length, sort]);

  // Intersection-observer based infinite scroll.
  // **Wichtig — `visibleCount` MUSS in den deps stehen.** Sonst bleibt der
  // Observer am alten Loader-DOM-Knoten kleben und feuert nach dem ersten
  // Increment nur dann wieder, wenn der User den Loader explizit raus- und
  // wieder reinscrollt. User-Symptom: „manchmal lädt's instant, manchmal
  // hängt es ewig". Mit visibleCount in den deps wird der Observer nach
  // jedem Increment neu attached und prüft direkt nochmal — wenn der
  // Loader immer noch in der Viewport ist (Page hat sich nur unten
  // verlängert), feuert er sofort weiter und lädt die nächsten PAGE_SIZE.
  // rootMargin: '200px' triggert leicht früher → kein „hängenbleiben am
  // letzten Pixel" wenn der User schnell scrollt.
  useEffect(() => {
    const loader = loaderRef.current;
    if (!loader) return;
    const obs = new IntersectionObserver(
      (entries) => {
        if (entries[0].isIntersecting) {
          setVisibleCount((c) => Math.min(c + PAGE_SIZE, events.length));
        }
      },
      { threshold: 0, rootMargin: '200px' },
    );
    obs.observe(loader);
    return () => obs.disconnect();
  }, [events.length, visibleCount]);

  const sorted = useMemo(() => {
    const list = [...events];
    if (sort === 'distance' && userLocation) {
      const withD = list.map((e) => ({
        e,
        d:
          e.latitude != null && e.longitude != null && locationOutputs(e).distance
            ? distanceKm(userLocation.lat, userLocation.lng, e.latitude, e.longitude)
            : Number.POSITIVE_INFINITY,
      }));
      withD.sort((a, b) => a.d - b.d);
      return withD.map((x) => x.e);
    }
    if (sort === 'score') {
      // "Top"-Sort = zweistufig nach wahrgenommener Qualität:
      //   Tier 1: Events mit echtem image_url (Scraper-Foto, kein Fallback)
      //   Tier 2: Events ohne image_url (Kategorie-Fallback im Card)
      // Innerhalb jedes Tiers nach start_date aufsteigend — das nächste
      // Datum oben. Vorher (in beiden Branches): rein/primär nach
      // event_score → textige Fallback-Events poppten zwischen Foto-
      // Events nur weil sie ein paar Score-Punkte mehr hatten. Hartes
      // Tier nach Bild + Datum aufsteigend gibt eine konsistent
      // hochwertige Wahrnehmung in den oberen Slots, und der User
      // sieht zuerst was demnächst passiert.
      const hasRealImage = (e: Event) => !!(e.image_url && e.image_url.trim());
      const byDateAsc = (a: Event, b: Event) =>
        new Date(a.start_date).getTime() - new Date(b.start_date).getTime();
      list.sort((a, b) => {
        const aHas = hasRealImage(a);
        const bHas = hasRealImage(b);
        if (aHas !== bHas) return aHas ? -1 : 1;
        return byDateAsc(a, b);
      });
      return list;
    }
    list.sort((a, b) => new Date(a.start_date).getTime() - new Date(b.start_date).getTime());
    return list;
  }, [events, sort, userLocation]);

  // Geboostete Events ("Anzeige") werden als eigene Sektion GANZ OBEN gepinnt
  // und aus den Datumsgruppen entfernt (kein Duplikat). Nur kommende Events
  // (Datum >= heute) — eine Anzeige für ein vergangenes Event macht keinen Sinn.
  const { ads, rest } = useMemo(() => {
    const isAd = (e: Event) => (boostedIds ? boostedIds.has(e.id) : !!e.is_boosted);
    const today = viennaToday();
    const ads = sorted.filter(
      (e) => isAd(e) && toViennaDate(new Date(e.start_date)) >= today,
    );
    const adIds = new Set(ads.map((e) => e.id));
    const rest = adIds.size ? sorted.filter((e) => !adIds.has(e.id)) : sorted;
    return { ads, rest };
  }, [sorted, boostedIds]);

  // fn-16 Option A: Punkte (title=null aus dem Snapshot) bekommen ihre
  // Anzeige-Felder erst hier, NACH Sortierung + Slicing — nur fürs
  // sichtbare Fenster, ohne die stabile Score-Reihenfolge anzufassen.
  const visibleRaw = rest.slice(0, visibleCount);
  const visible = useDetailHydration(visibleRaw);
  const grouped = useMemo(() => groupEvents(visible), [visible]);

  // API knows of more matches than the client has after dedup or progressive
  // loading — show both so the user sees that 14 duplicates were collapsed
  // (or that a few batches are still streaming in the background).
  const headingText = (loading && events.length === 0
    ? t('searching')
    : totalCount != null && totalCount > events.length
    ? t('eventsOf', { shown: events.length.toLocaleString(fmt), total: totalCount.toLocaleString(fmt) })
    : t('nEventsMany', { count: events.length.toLocaleString(fmt) }))
    + (scopeLabel ? ` · ${scopeLabel}` : '');

  // Phase 4.2: kein eigenes `position: absolute, inset: 0` mehr — EventListView
  // wird in /entdecken im normalen Flow-Layout unterhalb des V4EntdeckenHero
  // gemountet. Höhe ergibt sich aus dem Content (infinite-scroll im Page-Scroll
  // statt im Container-Scroll).
  return (
    <div className="thin-scroll" style={{ background: T.bg }}>
      <div style={{ maxWidth: 1200, margin: '0 auto', padding: '0 0 32px' }}>
        {/* Headline + sort tabs */}
        <div
          style={{
            display: 'flex',
            alignItems: 'flex-end',
            justifyContent: 'space-between',
            gap: 16,
            paddingBottom: 4,
            flexWrap: 'wrap',
          }}
        >
          <div>
            <h2
              style={{
                fontSize: 28,
                fontWeight: 700,
                lineHeight: 1.1,
                letterSpacing: '-0.03em',
                color: T.ink,
                margin: 0,
              }}
            >
              {/* key = Text: AdSense (Auto-Ads „google-anno") zerlegt Textknoten
                  und hängt Links ein; React schrieb danach in den abgehängten
                  Knoten und die Zahl blieb stehen (609 statt 77 nach
                  Filterwechsel, 2026-09-25). Neues Element je Text ersetzt
                  den eingefrorenen Knoten vollständig. */}
              <span key={headingText}>{headingText}</span>
            </h2>
          </div>

          <div style={{ display: 'flex', gap: 6 }}>
            {([
              { k: 'date', l: t('sortDate') },
              ...(userLocation ? ([{ k: 'distance', l: t('sortDistance') }] as const) : []),
              { k: 'score', l: t('sortTop') },
            ] as { k: ListSortMode; l: string }[]).map((o) => {
              const active = sort === o.k;
              return (
                <button
                  key={o.k}
                  type="button"
                  aria-pressed={active}
                  onClick={() => setSort(o.k)}
                  className="press-haptic"
                  style={{
                    padding: '8px 10px',
                    borderRadius: 9,
                    background: 'transparent',
                    color: active ? 'var(--v4-ink)' : 'var(--v4-ink-50)',
                    border: 'none',
                    fontSize: 15,
                    fontWeight: 600,
                    cursor: 'pointer',
                    fontFamily: 'inherit',
                  }}
                >
                  {o.l}
                </button>
              );
            })}
          </div>
        </div>

        {/* Loading skeletons — only on first load, otherwise keep stale */}
        {loading && events.length === 0 && (
          <div className="v4-poster-grid" style={{ marginTop: 22 }}>
            {Array.from({ length: 10 }).map((_, i) => (
              <SkeletonRow key={i} />
            ))}
          </div>
        )}

        {/* Empty state */}
        {!loading && events.length === 0 && (
          <div style={{ padding: '60px 0', textAlign: 'center', color: T.ink50 }}>
            <p style={{ fontSize: 16, fontWeight: 600, color: T.ink70, marginBottom: 8 }}>
              {t('noEventsTitle')}
            </p>
            <p style={{ fontSize: 13 }}>{t('noEventsHint')}</p>
          </div>
        )}

        {/* Groups */}
        <div style={{ paddingTop: 22 }}>
          {/* Anzeige — geboostete Events, ganz oben gepinnt + klar gekennzeichnet */}
          {ads.length > 0 && (
            <section style={{ marginBottom: 44 }}>
              <header style={{ display: 'flex', alignItems: 'baseline', gap: 10, marginBottom: 12 }}>
                <h2 style={{ fontSize: 21, fontWeight: 700, letterSpacing: '-0.02em', color: T.ink, margin: 0 }}>
                  {t('adSection')}
                </h2>
                <span style={{ fontSize: 15, color: T.ink60, fontWeight: 400 }}>{t('adSectionSub')}</span>
                <span style={{ marginLeft: 'auto', fontSize: 14, color: T.ink60 }}>
                  {t(ads.length === 1 ? 'nEventsOne' : 'nEventsMany', { count: ads.length })}
                </span>
              </header>
              <div className="v4-poster-grid">
                {ads.map((ev) => (
                  <BigRow key={ev.id} ev={ev} userLocation={userLocation} isAd />
                ))}
              </div>
            </section>
          )}

          {grouped.map((g) => (
            <section key={g.id} style={{ marginBottom: 44 }}>
              <header
                style={{
                  display: 'flex',
                  alignItems: 'baseline',
                  gap: 10,
                  marginBottom: 12,
                }}
              >
                <h2
                  style={{
                    fontSize: 21,
                    fontWeight: 700,
                    letterSpacing: '-0.02em',
                    color: T.ink,
                    margin: 0,
                  }}
                >
                  {t(GROUP_MESSAGE_KEYS[g.id])}
                </h2>
                {g.sub && (
                  <span style={{ fontSize: 15, color: T.ink60, fontWeight: 400 }}>{new Date(g.sub.getTime() + 12 * 3600_000).toLocaleDateString(fmt, { day: 'numeric', month: 'short', timeZone: EVENT_TZ })}</span>
                )}
                <span style={{ marginLeft: 'auto', fontSize: 14, color: T.ink60 }}>
                  {t(g.events.length === 1 ? 'nEventsOne' : 'nEventsMany', { count: g.events.length })}
                </span>
              </header>
              <div className="v4-poster-grid">
                {g.events.map((ev) => (
                  <BigRow
                    key={ev.id}
                    ev={ev}
                    userLocation={userLocation}
                  />
                ))}
              </div>
            </section>
          ))}

          {visibleCount < rest.length && (
            <div ref={loaderRef} style={{ padding: '16px 0', textAlign: 'center', fontSize: 12, color: T.ink50 }}>
              {t('shownOf', { shown: visible.length, total: rest.length })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

/* ─── Card ─────────────────────────────────────────────────────────────── */

/** Die Karte der Regale (shelf-ui.tsx), dazu Entfernung und Anzeigen-Kennzeichnung. */
function BigRow({
  ev,
  userLocation,
  isAd,
}: {
  ev: Event;
  userLocation?: { lat: number; lng: number } | null;
  isAd?: boolean;
}) {
  const t = useTranslations('MapPage');
  const locale = useLocale();
  const fmt = locale === 'de' ? DE_LOCALE : 'en-GB';
  // fn-25 C5: keine Kilometerangabe aus einem Gemeinde-Mittelpunkt.
  const km =
    userLocation && ev.latitude != null && ev.longitude != null && locationOutputs(ev).distance
      ? Math.round(distanceKm(userLocation.lat, userLocation.lng, ev.latitude, ev.longitude) * 10) / 10
      : null;
  return (
    <div className="relative min-w-0">
      <ShelfCard ev={ev} grid />
      {km != null && ev.title != null && (
        <p className="mt-0.5 mb-0 text-[14px] text-[var(--v4-ink-70)]">
          {t('kmAway', { km: km.toLocaleString(fmt), min: Math.round(km * 1.4) })}
        </p>
      )}
      {isAd && (
        <span className="pointer-events-none absolute left-2 top-2 rounded-[7px] bg-[#0a0a0c] px-2 py-1 text-[12px] font-semibold text-white">
          {t('adSection')}
        </span>
      )}
    </div>
  );
}

function SkeletonRow() {
  return (
    <div>
      <div className="aspect-square rounded-[12px] bg-[var(--v4-surface-elevated)]" />
      <CardTextSkeleton />
    </div>
  );
}

/* ─── Grouping helpers ─────────────────────────────────────────────────── */

type GroupId = 'heute' | 'morgen' | 'wochenende' | 'woche' | 'spaeter';

/** fn-17: Gruppen tragen stabile IDs; die Anzeige-Labels kommen aus dem
 *  MapPage-Namespace (DE byte-identisch: Heute/Morgen/Wochenende/…). */
const GROUP_MESSAGE_KEYS: Record<GroupId, string> = {
  heute: 'groupHeute',
  morgen: 'groupMorgen',
  wochenende: 'groupWochenende',
  woche: 'groupWoche',
  spaeter: 'groupSpaeter',
};

interface Group {
  id: GroupId;
  /** Datums-Zusatz (z. B. „19. Juli") — als Date, damit die Komponente
   *  locale-bewusst formatieren kann. */
  sub?: Date;
  events: Event[];
}

export function groupEvents(events: Event[]): Group[] {
  // Wien-Kalendertage (YYYY-MM-DD): SSR (UTC) und Browser gruppieren gleich.
  const today = viennaToday();
  const tomorrow = addViennaDays(today, 1);
  const dayAfter = addViennaDays(today, 2);
  // End-of-week (Sunday)
  const dow = viennaWeekday(today);
  const daysToSun = dow === 0 ? 0 : 7 - dow;
  const endOfWeek = addViennaDays(today, daysToSun);

  const buckets: Record<string, Event[]> = {
    heute: [],
    morgen: [],
    wochenende: [],
    woche: [],
    spaeter: [],
  };

  for (const e of events) {
    const d = toViennaDate(new Date(e.start_date));
    if (d < today) {
      // already started — vergangene Starttage landen unter "Später"
      buckets.spaeter.push(e);
    } else if (d === today) {
      buckets.heute.push(e);
    } else if (d === tomorrow) {
      buckets.morgen.push(e);
    } else if (d >= dayAfter && d <= endOfWeek && (viennaWeekday(d) === 6 || viennaWeekday(d) === 0)) {
      buckets.wochenende.push(e);
    } else if (d >= dayAfter && d <= endOfWeek) {
      buckets.woche.push(e);
    } else {
      buckets.spaeter.push(e);
    }
  }

  const groups: Group[] = [];
  if (buckets.heute.length) groups.push({ id: 'heute', sub: viennaDayStart(today), events: buckets.heute });
  if (buckets.morgen.length) groups.push({ id: 'morgen', sub: viennaDayStart(tomorrow), events: buckets.morgen });
  if (buckets.wochenende.length) groups.push({ id: 'wochenende', events: buckets.wochenende });
  if (buckets.woche.length) groups.push({ id: 'woche', events: buckets.woche });
  if (buckets.spaeter.length) groups.push({ id: 'spaeter', events: buckets.spaeter });
  return groups;
}

