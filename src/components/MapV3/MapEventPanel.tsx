'use client';

/**
 * Liste neben der Karte (am Handy darunter): dieselben Events wie auf der
 * Karte, nach Tag sortiert, Anzeigen zuerst und gekennzeichnet. Titel und
 * Bilder kommen seitenweise nach (useDetailHydration).
 */

import { useEffect, useMemo, useRef, useState } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import type { Event } from '@/types/events';
import { EventRow } from '@/components/Discover/v4/TodayPicks';
import { CardTextSkeleton } from '@/components/Discover/v4/shelf-ui';
import { useDetailHydration } from '@/lib/v4/use-detail-hydration';
import { toViennaDate, viennaToday } from '@/lib/utils/event-time';
import { DE_LOCALE } from '@/lib/site/intl';

/** = Chunk von useDetailHydration: eine Seite, eine Anfrage. */
const PAGE = 24;

/** Anzeigen zuerst, dann nach Tag (Laufendes zählt für heute), am selben Tag das Beliebtere. */
export function sortForPanel(events: Event[], isAd: (e: Event) => boolean, today: string): Event[] {
  return events
    .map((e) => {
      const day = toViennaDate(new Date(e.start_date));
      return { e, ad: isAd(e) ? 0 : 1, day: day < today ? today : day, score: e.event_score ?? 0 };
    })
    .sort((a, b) => a.ad - b.ad || (a.day < b.day ? -1 : a.day > b.day ? 1 : b.score - a.score))
    .map((x) => x.e);
}

interface MapEventPanelProps {
  title: string;
  /** „am Samstag und Sonntag" */
  when: string;
  events: Event[];
  loading: boolean;
  boostedIds: Set<string>;
  selected: { id: string; event: Event } | null;
  onHover: (id: string | null) => void;
}

export function MapEventPanel({ title, when, events, loading, boostedIds, selected, onHover }: MapEventPanelProps) {
  const t = useTranslations('MapPage');
  const locale = useLocale();
  const [shown, setShown] = useState(PAGE);
  const more = useRef<HTMLDivElement>(null);
  const isAd = useMemo(() => (e: Event) => boostedIds.has(e.id) || !!e.is_boosted, [boostedIds]);
  const sorted = useMemo(() => sortForPanel(events, isAd, viennaToday()), [events, isAd]);

  const [seen, setSeen] = useState(events);
  if (seen !== events) {
    setSeen(events);
    setShown(PAGE);
  }

  useEffect(() => {
    const el = more.current;
    if (!el) return;
    const io = new IntersectionObserver(([entry]) => { if (entry.isIntersecting) setShown((n) => n + PAGE); }, { rootMargin: '300px' });
    io.observe(el);
    return () => io.disconnect();
  }, [shown, sorted]);

  // Die Auswahl steht oben, auch wenn sie weit unten in der Liste käme.
  const visible = useMemo(() => {
    const page = sorted.slice(0, shown);
    return selected ? [selected.event.title ? { ...selected.event, id: selected.id } : sorted.find((e) => e.id === selected.id) ?? selected.event, ...page.filter((e) => e.id !== selected.id)] : page;
  }, [sorted, shown, selected]);
  const rows = useDetailHydration(visible);

  const count = events.length;
  const line = loading && count === 0
    ? t('searching')
    : [t(count === 1 ? 'nEventsOne' : 'nEventsMany', { count: count.toLocaleString(locale === 'de' ? DE_LOCALE : 'en-GB') }), when].filter(Boolean).join(' ');

  return (
    <div>
      <h2 className="m-0 text-[23px] font-bold leading-[1.1] tracking-[-0.03em] text-[var(--v4-ink)] md:text-[28px]">{title}</h2>
      <p className="m-0 mt-1 text-[16px] text-[var(--v4-ink-70)]" aria-live="polite">{line}</p>
      {!loading && count === 0 && <p className="m-0 mt-5 text-[16px] leading-[1.5] text-[var(--v4-ink-70)]">{t('noEventsHint')}</p>}
      <div className="mt-3 pb-6" onMouseLeave={() => onHover(null)}>
        {rows.map((ev) => (
          <div
            key={ev.id}
            onMouseEnter={() => onHover(ev.id)}
            onFocus={() => onHover(ev.id)}
            className={'-mx-2.5 rounded-[14px] p-2.5 transition-colors ' + (selected?.id === ev.id ? 'bg-[#1c1c20]' : 'hover:bg-white/[0.05]')}
          >
            {isAd(ev) && <p className="m-0 mb-1.5 text-[13px] text-[var(--v4-ink-50)]">{t('adSection')}</p>}
            {ev.title != null ? <EventRow ev={ev}/> : <RowSkeleton/>}
          </div>
        ))}
        {loading && count === 0 && Array.from({ length: 6 }).map((_, i) => <div key={i} className="py-2.5"><RowSkeleton/></div>)}
        {shown < sorted.length && <div ref={more} className="h-8" aria-hidden="true"/>}
      </div>
    </div>
  );
}

function RowSkeleton() {
  return (
    <span className="grid grid-cols-[76px_1fr] items-center gap-3.5 md:grid-cols-[84px_1fr] md:gap-4">
      <span className="block aspect-square rounded-[11px] bg-[var(--v4-surface-elevated)]"/>
      <CardTextSkeleton/>
    </span>
  );
}
