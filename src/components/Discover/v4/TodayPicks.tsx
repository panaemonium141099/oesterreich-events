'use client';

/**
 * Einstieg der Übersicht auf /entdecken: ein großer Tipp, daneben vier Events
 * als Zeilen. Zeit und Ort stehen neben dem Bild, nie darauf.
 */

import { useTranslations } from 'next-intl';
import { Link } from '@/i18n/navigation';
import type { Event } from '@/types/events';
import { buildEventUrlV2 } from '@/lib/utils/slugify';
import { toViennaDate, viennaToday } from '@/lib/utils/event-time';
import { CardTextSkeleton, EventSquare, useCardFields } from './shelf-ui';

interface TodayPicksProps {
  events: Event[];
  /** So viele Plätze warten noch auf ihre Details. */
  pending: number;
  onlyToday: boolean;
}

export function TodayPicks({ events, pending, onlyToday }: TodayPicksProps) {
  const t = useTranslations('Discover');
  const [lead, ...rest] = events;
  const waiting = lead ? pending : Math.max(0, pending - 1);
  return (
    <section aria-label={t('picksAria')} className="mt-7 grid gap-10 md:mt-[38px] md:grid-cols-[minmax(0,400px)_minmax(0,1fr)] md:gap-[52px]">
      {lead ? <LeadPick ev={lead} /> : <span className="block aspect-square rounded-[14px] bg-[var(--v4-surface-elevated)]" />}
      <div>
        <h2 className="m-0 mb-5 text-[25px] font-bold leading-[1.1] tracking-[-0.03em] text-[var(--v4-ink)] md:mb-[22px] md:text-[28px]">
          {t(onlyToday ? 'popularToday' : 'popularSoon')}
        </h2>
        <div className="grid gap-4 md:gap-5">
          {rest.map((e) => <EventRow key={e.id} ev={e} size="large" onlyTime={onlyToday} />)}
          {Array.from({ length: waiting }).map((_, i) => (
            <span key={`s${i}`} className="grid grid-cols-[76px_1fr] items-center gap-4 md:grid-cols-[104px_1fr]">
              <span className="block aspect-square rounded-[11px] bg-[var(--v4-surface-elevated)]" />
              <CardTextSkeleton />
            </span>
          ))}
        </div>
      </div>
    </section>
  );
}

function LeadPick({ ev }: { ev: Event }) {
  const t = useTranslations('Discover');
  const { title, time, place, price } = useCardFields(ev);
  const isToday = toViennaDate(new Date(ev.start_date)) === viennaToday();
  return (
    <Link href={buildEventUrlV2(ev)} className="press-haptic block">
      <EventSquare ev={ev} sizes="(max-width: 767px) 100vw, 400px" className="rounded-[14px]" priority />
      <p className="mt-4 mb-1 text-[16px] font-semibold text-[var(--v4-brand-soft)]">{t(isToday ? 'tipToday' : 'tipTomorrow')}</p>
      <h2 className="m-0 text-[30px] font-bold leading-[1.08] tracking-[-0.03em] text-[var(--v4-ink)] line-clamp-3 md:text-[34px]">{title}</h2>
      <p className="mt-1.5 mb-0 text-[16px] text-[var(--v4-ink-70)]">{[time, place, price].filter(Boolean).join(', ')}</p>
    </Link>
  );
}

/** Event als Zeile: Bild, Titel, Zeit und Ort, rechts der Preis. */
export function EventRow({ ev, size = 'normal', onlyTime = false }: {
  ev: Event;
  size?: 'normal' | 'large';
  /** Die Überschrift nennt den Tag schon, dann reicht die Uhrzeit. */
  onlyTime?: boolean;
}) {
  const { title, time, when, place, price } = useCardFields(ev);
  const large = size === 'large';
  const lead = onlyTime ? time : when;
  return (
    <Link
      href={buildEventUrlV2(ev)}
      className={'press-haptic grid grid-cols-[76px_minmax(0,1fr)_auto] items-center gap-3.5 md:gap-4 ' + (large ? 'md:grid-cols-[104px_minmax(0,1fr)_auto]' : 'md:grid-cols-[84px_minmax(0,1fr)_auto]')}
    >
      <EventSquare ev={ev} sizes={large ? '104px' : '84px'} small className="rounded-[11px]" />
      <span className="min-w-0">
        <span className={'block font-semibold leading-[1.25] text-[var(--v4-ink)] line-clamp-2 text-[16px] ' + (large ? 'md:text-[19px]' : 'md:text-[17px]')}>{title}</span>
        <span className="mt-1 block truncate text-[14.5px] text-[var(--v4-ink-70)]">
          {lead && <span className="mr-2 font-semibold text-[var(--v4-brand-soft)]">{lead}</span>}
          {place}
        </span>
      </span>
      {price ? <span className="whitespace-nowrap text-[14.5px] font-semibold text-[var(--v4-ink)]">{price}</span> : <span />}
    </Link>
  );
}
