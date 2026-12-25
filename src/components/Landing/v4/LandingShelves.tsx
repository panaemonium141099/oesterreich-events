/**
 * Regale der Tagesausgabe (fn-30.6): „Dieses Wochenende", „Dorffeste" und
 * „Nach Region". Die ersten beiden nutzen die Bausteine von /entdecken
 * (`Shelf`, `ShelfCard`), die Regionen ein eigenes Raster. Server-Komponenten;
 * die Regal-Bausteine sind Client-Komponenten und rendern im Server-HTML.
 */

import Image from 'next/image';
import { useLocale, useTranslations } from 'next-intl';
import { Link } from '@/i18n/navigation';
import { Shelf, ShelfCard } from '@/components/Discover/v4/shelf-ui';
import { SITE_REGIONS, siteRegionImage } from '@/lib/site/regions';
import { bundeslandDisplayName } from '@/lib/i18n/bundesland-names';
import { shortViennaDay } from '@/lib/landing/day-labels';
import { DORFFESTE_DAYS, DORFFESTE_HREF } from '@/lib/landing/dorffeste';
import type { Event } from '@/types/events';

/** Abstand der geteilten Regale auf der Startseite. */
export const LANDING_SHELF = 'mt-20 md:mt-28 xl:mt-36 [&>section]:mt-0';
/** Abstand jeder anderen Sektion der Startseite, gleich dem der Regale. */
export const LANDING_SECTION = 'mt-20 md:mt-28 xl:mt-36';

/** Link auf die Liste eines Tagesbereichs. */
export function rangeHref(range: { from: string; to: string }): string {
  return `/entdecken?von=${range.from}&bis=${range.to}`;
}

export function WeekendShelf({ events, range }: { events: Event[]; range: { from: string; to: string } }) {
  const t = useTranslations('Landing.Shelves');
  const locale = useLocale();
  if (events.length === 0) return null;
  const sub = range.from === range.to
    ? shortViennaDay(range.from, locale)
    : t('range', { from: shortViennaDay(range.from, locale), to: shortViennaDay(range.to, locale) });
  return (
    <div className={LANDING_SHELF} data-testid="weekend-shelf">
      <Shelf title={t('weekend')} sub={sub} allHref={rangeHref(range)} allLabel={t('showAll')}>
        {events.map(ev => <ShelfCard key={ev.id} ev={ev}/>)}
      </Shelf>
    </div>
  );
}

/** Dorffeste der nächsten 30 Tage; Liste über /entdecken?thema=dorffeste. */
export function DorffesteShelf({ events }: { events: Event[] }) {
  const t = useTranslations('Landing.Shelves');
  if (events.length === 0) return null;
  return (
    <div className={LANDING_SHELF} data-testid="dorffeste-shelf">
      <Shelf title={t('dorffeste')} sub={t('dorffesteSub', { days: DORFFESTE_DAYS })} allHref={DORFFESTE_HREF} allLabel={t('showAll')}>
        {events.map(ev => <ShelfCard key={ev.id} ev={ev}/>)}
      </Shelf>
    </div>
  );
}

/**
 * Alle Regionen als Raster statt als Querspur: man sieht sofort, dass jede
 * dabei ist. In Österreich steht Wien in vierfacher Größe (neun Regionen
 * füllen so genau drei Zeilen zu vier Feldern), in Deutschland sind alle 16
 * gleich groß.
 */
export function RegionShelf() {
  const t = useTranslations('Landing.Shelves');
  const locale = useLocale();
  const regions = SITE_REGIONS.filter(b => b.id !== 'all');
  const lead = (regions.length + 3) % 4 === 0 ? regions.find(b => b.id === 'wien')?.id : undefined;
  const ordered = [...regions].sort((a, b) => Number(b.id === lead) - Number(a.id === lead));
  return (
    <section className={LANDING_SECTION} data-testid="region-shelf">
      <h2 className="m-0 mb-5 text-[25px] font-bold tracking-[-0.03em] text-[var(--v4-ink)] md:mb-6 md:text-[32px] xl:text-[36px]">{t('region')}</h2>
      <div className="grid auto-rows-[120px] grid-cols-2 gap-3 md:auto-rows-[164px] md:grid-cols-4 md:gap-4 xl:auto-rows-[204px] xl:gap-5 2xl:auto-rows-[232px]">
        {ordered.map(b => {
          const big = b.id === lead;
          const image = siteRegionImage(b.id);
          return (
            <Link
              key={b.id}
              href={`/${b.id}`}
              className={`press-haptic group relative overflow-hidden rounded-[12px] bg-[var(--v4-surface-elevated)] ${big ? 'col-span-2 row-span-2' : ''}`}
              data-track="landing_region_click"
              data-track-id={b.id}
            >
              {image && (
                <Image
                  src={image}
                  alt=""
                  fill
                  sizes={big ? '(max-width: 767px) 100vw, 46vw' : '(max-width: 767px) 50vw, 23vw'}
                  className="object-cover transition-transform duration-500 group-hover:scale-[1.04] motion-reduce:transition-none motion-reduce:group-hover:scale-100"
                />
              )}
              <span className="absolute inset-x-0 bottom-0 h-3/5 bg-[linear-gradient(transparent,rgba(10,10,12,0.85))]" aria-hidden="true"/>
              <b className={`absolute bottom-3 left-3.5 xl:bottom-5 xl:left-5 font-bold leading-none tracking-[-0.02em] text-white ${big ? 'text-[28px] md:text-[34px] xl:text-[44px]' : 'text-[16px] md:text-[18px] xl:text-[21px]'}`}>
                {bundeslandDisplayName(b.id, locale)}
              </b>
            </Link>
          );
        })}
      </div>
    </section>
  );
}
