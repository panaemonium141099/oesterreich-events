'use client';

/**
 * Bausteine der Regale (Variante „Regale", 2026-10-22): Regal mit
 * Querscroll-Spur, Poster-Karte und Top-Pick-Kachel. Geteilt von
 * /entdecken (V4EntdeckenShelves, V4SmartPlanner), den SEO-Hubs
 * (HubShelves, HubEventGrid), /thema und /studenten, damit alle gleich
 * aussehen.
 *
 * Client-Komponenten wegen Scroll-Knöpfen und Bild-Fallback; sie rendern
 * trotzdem im Server-HTML, die Links bleiben für Google sichtbar.
 */

import { useCallback, useEffect, useRef, useState, useSyncExternalStore, type ReactNode, type RefObject } from 'react';
import Image from 'next/image';
import { useLocale, useTranslations } from 'next-intl';
import { Link } from '@/i18n/navigation';
import type { Event } from '@/types/events';
import { categoryLabel } from '@/lib/i18n/category-labels';
import { bundeslandDisplayName } from '@/lib/i18n/bundesland-names';
import { districtDisplayName } from '@/lib/districtsAT';
import { buildEventUrlV2 } from '@/lib/utils/slugify';
import { decodeEntities } from '@/lib/utils/decode-entities';
import { formatTime } from '@/lib/utils/date';
import { EVENT_TZ, addViennaDays, toViennaDate, viennaToday } from '@/lib/utils/event-time';
import { priceBadge } from '@/lib/v4/price-badge';
import { gradientFor } from './category-gradient';
import { DE_LOCALE } from '@/lib/site/intl';

/* ─── Regal mit horizontaler Spur ──────────────────────────────────────── */

/**
 * „Alle anzeigen" ist entweder ein Knopf (onAll, /entdecken setzt einen
 * Filter) oder ein echter Link (allHref, SEO-Hubs verlinken ihre
 * Unterseiten).
 */
export function Shelf({ title, sub, onAll, allHref, allLabel, children }: {
  title: string;
  sub?: string;
  onAll?: () => void;
  allHref?: string;
  allLabel?: string;
  children: ReactNode;
}) {
  const t = useTranslations('Discover');
  const track = useRef<HTMLDivElement>(null);
  const scroll = (dir: -1 | 1) => {
    const el = track.current;
    if (el) el.scrollBy({ left: dir * el.clientWidth * 0.8, behavior: 'smooth' });
  };
  const hasAll = !!(onAll || allHref);
  const allClass = 'press-haptic ml-auto whitespace-nowrap text-[15px] font-semibold text-[var(--v4-brand-soft)] hover:text-white';
  return (
    <section className="mt-12 md:mt-16">
      <div className="flex items-baseline gap-3.5 mb-[var(--shelf-head,14px)]">
        <h2 className="m-0 text-[25px] md:text-[length:var(--shelf-title,28px)] font-bold leading-[1.1] tracking-[-0.03em] text-[var(--v4-ink)]">{title}</h2>
        {sub && <span className="hidden md:inline text-[15px] text-[var(--v4-ink-50)]">{sub}</span>}
        {allHref ? (
          <Link href={allHref} className={allClass}>{allLabel ?? t('showAll')}</Link>
        ) : onAll ? (
          <button type="button" onClick={onAll} className={allClass}>{allLabel ?? t('showAll')}</button>
        ) : null}
        <div className={'hidden md:flex gap-1 ' + (hasAll ? '' : 'ml-auto')}>
          <button type="button" aria-label={t('scrollBack')} onClick={() => scroll(-1)} className="w-[30px] h-[30px] rounded-full border border-[var(--v4-hairline-3)] grid place-items-center text-[13px] text-[var(--v4-ink-70)] hover:text-[var(--v4-ink)]">‹</button>
          <button type="button" aria-label={t('scrollForward')} onClick={() => scroll(1)} className="w-[30px] h-[30px] rounded-full border border-[var(--v4-hairline-3)] grid place-items-center text-[13px] text-[var(--v4-ink-70)] hover:text-[var(--v4-ink)]">›</button>
        </div>
      </div>
      <ShelfTrack trackRef={track} label={title}>{children}</ShelfTrack>
    </section>
  );
}

/**
 * Querscroll-Spur eines Regals. Sie endet an der rechten Inhaltskante
 * (kein Überhang über den Seitenrahmen mehr, fn-30.8); die erste Karte
 * sitzt bündig links. Dass die Spur weiter scrollt, zeigen auf dem Desktop
 * die Pfeile und auf dem Handy ein Verlauf am rechten Rand: `data-more`
 * steht, solange rechts noch Karten liegen (CSS `.v4-shelf-track` in
 * globals.css, dort auch der innen liegende Fokusring, den die Spur sonst
 * am Rand abschneidet). Ohne JavaScript bleibt der Hinweis stehen.
 */
export function ShelfTrack({ trackRef, label, children }: {
  trackRef: RefObject<HTMLDivElement | null>;
  /** Regaltitel, benennt die Spur für Screenreader. */
  label: string;
  children: ReactNode;
}) {
  const [more, setMore] = useState(true);
  const update = useCallback(() => {
    const el = trackRef.current;
    if (el) setMore(el.scrollLeft + el.clientWidth < el.scrollWidth - 1);
  }, [trackRef]);
  // Neu messen, wenn andere Karten in der Spur liegen (Filterwechsel,
  // Skeleton gegen Inhalt) oder die Spur selbst breiter wird.
  useEffect(() => { update(); }, [children, update]);
  useEffect(() => {
    const el = trackRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(update);
    observer.observe(el);
    return () => observer.disconnect();
  }, [trackRef, update]);
  return (
    <div
      ref={trackRef}
      role="region"
      aria-label={label}
      data-more={more || undefined}
      onScroll={update}
      className="v4-shelf-track flex gap-3.5 md:gap-[var(--shelf-gap,20px)] overflow-x-auto thin-scroll snap-x pt-1 pb-1.5"
    >
      {children}
    </div>
  );
}

/** Bundesland- oder Ortskachel mit Bild und Zähler für das Regal „Nach Region". */
export function RegionTile({ href, name, image, count }: {
  href: string;
  name: string;
  /** Ohne Bild zeigt die Kachel nur den Namen auf dunklem Grund. */
  image: string | null;
  count?: number;
}) {
  const locale = useLocale();
  const fmt = locale === 'de' ? DE_LOCALE : 'en-GB';
  return (
    <Link
      href={href}
      className="press-haptic relative shrink-0 snap-start w-[150px] h-[96px] rounded-xl overflow-hidden bg-[var(--v4-surface-elevated)]"
    >
      {image && <Image src={image} alt="" fill sizes="150px" className="object-cover opacity-75" />}
      <div className="absolute inset-0 bg-gradient-to-b from-black/5 to-[#050506]/85" />
      <b className="absolute left-3 bottom-2.5 text-[14px] font-extrabold tracking-[-0.01em] text-white">{name}</b>
      {count != null && (
        // Oben rechts: unten kollidierte die Zahl mit langen Namen („Niederösterreich").
        <span className="absolute right-2.5 top-2 text-[11px] font-semibold text-white/80">
          {count.toLocaleString(fmt)}
        </span>
      )}
    </Link>
  );
}

/** Kategorie- oder Themen-Chip am Ende der Regale. */
export function ShelfChip({ label, count, href, onClick }: {
  label: string;
  count?: number;
  href?: string;
  onClick?: () => void;
}) {
  const locale = useLocale();
  const fmt = locale === 'de' ? DE_LOCALE : 'en-GB';
  const className = 'press-haptic shrink-0 snap-start rounded-full bg-[var(--v4-surface-elevated)] border border-[var(--v4-hairline-2)] hover:border-[var(--v4-hairline-4)] px-4 py-2.5 text-[13px] font-semibold text-[var(--v4-ink)] transition-colors';
  const body = (
    <>
      {label}
      {count != null && <span className="ml-2 text-[var(--v4-ink-50)] font-medium">{count.toLocaleString(fmt)}</span>}
    </>
  );
  return href
    ? <Link href={href} className={className}>{body}</Link>
    : <button type="button" onClick={onClick} className={className}>{body}</button>;
}

/* ─── Karten ───────────────────────────────────────────────────────────── */

/** „Do 22. Okt." (de) bzw. „Thu 22 Oct" (en). */
function shortDay(d: Date, fmt: string): string {
  const parts = new Intl.DateTimeFormat(fmt, { weekday: 'short', day: 'numeric', month: 'short', timeZone: EVENT_TZ }).formatToParts(d);
  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? '';
  const weekday = get('weekday').replace(/\.$/, '');
  const month = get('month');
  return fmt.startsWith('de') ? `${weekday} ${get('day')}. ${month}` : `${weekday} ${get('day')} ${month}`;
}

const noSubscription = () => () => {};

/**
 * „Heute" und „Morgen" kennt nur der Browser: das Server-HTML (ISR) kann von
 * gestern sein und nennt deshalb das Datum. null = noch Server-Stand.
 */
export function useToday(): string | null {
  return useSyncExternalStore(noSubscription, () => viennaToday(), () => null);
}

/** Anzeige-Felder einer Karte; `when` ist „Heute, 20:30" oder „Sa 26. Dez., 20:30". */
export function useCardFields(ev: Event) {
  const t = useTranslations('Discover');
  const tMap = useTranslations('MapPage');
  const locale = useLocale();
  const fmt = locale === 'de' ? DE_LOCALE : 'en-GB';
  const today = useToday();
  const title = ev.title != null ? decodeEntities(ev.title) : null;
  const time = ev.title != null ? formatTime(ev.start_date) : null;
  const start = new Date(ev.start_date);
  const isoDay = toViennaDate(start);
  const day = today != null && isoDay === today
    ? tMap('groupHeute')
    : today != null && isoDay === addViennaDays(today, 1)
      ? tMap('groupMorgen')
      : shortDay(start, fmt);
  const price = ev.title != null
    ? priceBadge(ev, { free: t('chipFree'), from: (p) => tMap('priceFrom', { price: p }) }, fmt)
    : null;
  const region = ev.district
    ? districtDisplayName(ev.district)
    : ev.bundesland
      ? bundeslandDisplayName(ev.bundesland, locale)
      : '';
  const place = [ev.location_name, region].filter(Boolean).join(', ');
  return { title, time, day, when: time ? `${day}, ${time}` : day, price, place };
}

/**
 * Event-Bild als Quadrat ohne Aufschrift. Ohne Bild (oder wenn es nicht lädt)
 * steht die Kategorie auf ihrem Farbverlauf.
 */
export function EventSquare({ ev, sizes, className = '', small = false, priority = false }: {
  ev: Event;
  sizes: string;
  className?: string;
  /** Kleine Kachel einer Zeile: zu schmal für den Kategorienamen. */
  small?: boolean;
  priority?: boolean;
}) {
  const [imgFailed, setImgFailed] = useState(false);
  const tCat = useTranslations('Categories');
  const showImage = !!ev.image_url && !imgFailed;
  const [g1, g2] = gradientFor(ev.category);
  return (
    <span
      className={'relative block aspect-square overflow-hidden rounded-[12px] ' + className}
      style={{ background: showImage ? 'var(--v4-surface-elevated)' : `linear-gradient(135deg, ${g1}, ${g2})` }}
    >
      {showImage ? (
        <Image src={ev.image_url!} alt="" fill sizes={sizes} unoptimized priority={priority} onError={() => setImgFailed(true)} className="object-cover" />
      ) : !small && ev.title != null && (
        <span className="absolute inset-0 flex items-center justify-center p-3 text-center text-[15px] font-semibold leading-tight text-white">
          {categoryLabel(tCat, ev.category || 'Sonstiges')}
        </span>
      )}
    </span>
  );
}

/**
 * Event-Karte: Bild ohne Aufschrift, darunter Zeit, Titel, Ort und Preis.
 * `grid` füllt die Rasterzelle (.v4-poster-grid), sonst feste Breite für die
 * Regal-Spur (fünf Karten je Zeile auf dem Desktop).
 */
export function ShelfCard({ ev, grid = false }: { ev: Event; grid?: boolean }) {
  const { title, when, price, place } = useCardFields(ev);
  const pending = title == null;
  return (
    <Link
      href={pending ? '#' : buildEventUrlV2(ev)}
      aria-disabled={pending || undefined}
      className={'press-haptic block ' + (grid ? 'min-w-0' : 'shrink-0 snap-start w-[190px] md:w-[var(--shelf-card,197px)]')}
    >
      <EventSquare ev={ev} sizes={grid ? '(max-width: 720px) 50vw, 220px' : '197px'} />
      {pending ? <CardTextSkeleton /> : (
        <>
          <p className="mt-3 mb-0.5 text-[14px] font-semibold text-[var(--v4-brand-soft)]">{when}</p>
          <h3 className="m-0 text-[16px] font-semibold leading-[1.25] text-[var(--v4-ink)] line-clamp-2">{title}</h3>
          <p className="mt-0.5 mb-0 text-[14px] text-[var(--v4-ink-70)] truncate">{place}</p>
          {price && <p className="mt-0.5 mb-0 text-[14px] font-semibold text-[var(--v4-ink)]">{price}</p>}
        </>
      )}
    </Link>
  );
}

export function CardTextSkeleton() {
  return (
    <span className="mt-3 block space-y-2 animate-pulse motion-reduce:animate-none">
      <span className="block h-[13px] w-2/5 rounded bg-[var(--v4-surface-elevated)]" />
      <span className="block h-[15px] w-4/5 rounded bg-[var(--v4-surface-elevated)]" />
      <span className="block h-[13px] w-3/5 rounded bg-[var(--v4-surface-elevated)]" />
    </span>
  );
}

export function PickTile({ ev, big }: { ev: Event; big: boolean }) {
  const [imgFailed, setImgFailed] = useState(false);
  const t = useTranslations('Discover');
  const tMap = useTranslations('MapPage');
  const locale = useLocale();
  const fmt = locale === 'de' ? DE_LOCALE : 'en-GB';
  const { title, time, price, place } = useCardFields(ev);
  const [g1, g2] = gradientFor(ev.category);
  const dayLabel = formatRelativeDay(ev.start_date, fmt, tMap('groupHeute'), tMap('groupMorgen'));
  const meta = [`${dayLabel}${time ? `, ${time}` : ''}`, place, price].filter(Boolean).join(' · ');
  return (
    <Link
      href={buildEventUrlV2(ev)}
      className={'press-haptic relative rounded-2xl overflow-hidden block ' + (big ? 'col-span-2 md:col-span-1 md:row-span-2' : '')}
      style={{ background: imgFailed ? `linear-gradient(135deg, ${g1}, ${g2})` : 'var(--v4-surface-elevated)' }}
    >
      {!imgFailed && (
        <Image src={ev.image_url!} alt="" fill sizes={big ? '(max-width: 768px) 100vw, 560px' : '(max-width: 768px) 50vw, 270px'} unoptimized onError={() => setImgFailed(true)} className="object-cover" />
      )}
      <div className="absolute inset-0 bg-gradient-to-b from-transparent via-transparent to-[#050506]/95" />
      <div className="absolute left-[18px] right-[18px] bottom-4">
        {big && <span className="inline-block rounded-md bg-[var(--v4-match)] text-[#0a0a0c] px-2 py-1 text-[11.5px] font-bold mb-2">{t('topPick')}</span>}
        <h3 className={'m-0 font-extrabold tracking-[-0.02em] leading-[1.2] text-white ' + (big ? 'text-[22px] md:text-[28px]' : 'text-[16px] md:text-[17px]')}>{title}</h3>
        {/* „Heute"/„Morgen" hängt an der Uhr: ISR-HTML und Browser können
            um Mitternacht verschiedene Tage sehen. */}
        <p suppressHydrationWarning className="mt-1.5 mb-0 text-[13px] text-white/70 truncate">{meta}</p>
      </div>
    </Link>
  );
}

/** Raster der Top-Picks: eine große Kachel, vier kleine. */
export const PICKS_GRID_CLASS = 'grid gap-3 mb-2 grid-cols-2 [grid-template-rows:260px_160px] md:grid-cols-[2fr_1fr_1fr] md:[grid-template-rows:220px_220px]';

function formatRelativeDay(dateStr: string, fmt: string, todayLabel: string, tomorrowLabel: string): string {
  const d = new Date(dateStr);
  const day = toViennaDate(d);
  const today = viennaToday();
  if (day === today) return todayLabel;
  if (day === addViennaDays(today, 1)) return tomorrowLabel;
  return d.toLocaleDateString(fmt, { weekday: 'short', day: 'numeric', month: 'short', timeZone: EVENT_TZ });
}
