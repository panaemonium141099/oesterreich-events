'use client';

/**
 * Kopf der Event-Seite (2026-12, docs/design/seiten-2026-12/event-2.jpg):
 * Datum und Uhrzeit in Plakatschrift auf der Markenfarbe, darunter Ort und
 * Titel, das Bild ragt in den schwarzen Teil.
 *
 * Das Bild ist quadratisch beschnitten; nur Hochformate (Plakate, Flyer)
 * stehen ganz im Quadrat, weil am Rand der Text liegt. next/image mit
 * `priority`, das Bild ist das LCP-Element.
 */

import { useState } from 'react';
import Image from 'next/image';
import { useLocale, useTranslations } from 'next-intl';
import { useToday } from '@/components/Discover/v4/shelf-ui';
import { anton } from '@/lib/fonts-landing';
import { DE_LOCALE } from '@/lib/site/intl';
import { EVENT_TZ, addViennaDays, formatEventDate, parseEventDate, toViennaDate, viennaDayDiff, viennaEndDate } from '@/lib/utils/event-time';
import { V4BackButton } from './V4BackButton';
import { V4HeroSlideshow } from './V4HeroSlideshow';

interface V4EventDetailHeroProps {
  title: string;
  startDate: string;
  /** Mehrtägige Events nennen auch ihren letzten Tag. */
  endDate?: string | null;
  locationName: string | null;
  city: string | null;
  imageUrl?: string | null;
  /** Mehrere Bilder → Diashow. */
  images?: string[] | null;
  /** Bildnachweis, nur wenn das gezeigte Bild von der Quelle stammt:
   *  Urheber bzw. Website und der Link auf die Seite des Termins. */
  imageCredit?: { credit: string; sourceUrl?: string | null } | null;
}

/** Quellpfad zum Anzeigen: Host und Pfad ohne Protokoll, „www." und Query. */
function sourcePath(url: string): string | null {
  try {
    const u = new URL(url);
    return `${u.host.replace(/^www\./, '')}${decodeURI(u.pathname).replace(/\/$/, '')}`;
  } catch {
    return null;
  }
}

/** Länger als eine Nacht: ein Fest bis vier Uhr früh ist kein zweitägiges. */
function lastDay(start: Date, end: Date | null): string | null {
  if (!end || end.getTime() - start.getTime() < 20 * 3_600_000) return null;
  const day = viennaEndDate(end);
  return day > toViennaDate(start) ? day : null;
}

export function V4EventDetailHero({ title, startDate, endDate, locationName, city, imageUrl, images, imageCredit }: V4EventDetailHeroProps) {
  const t = useTranslations('EventDetail');
  const locale = useLocale();
  const fmt = locale === 'de' ? DE_LOCALE : 'en-GB';
  const today = useToday();

  // Wiener Zeit; Platzhalter-Uhrzeiten liefert formatEventDate als null (fn-23).
  const { date, time } = formatEventDate({ start_date: startDate }, fmt, { day: 'numeric', month: 'short' });
  const start = parseEventDate(startDate);
  const day = start ? toViennaDate(start) : null;
  const away = today && day ? viennaDayDiff(today, day) : null;
  const weekday = start?.toLocaleDateString(fmt, { weekday: 'long', timeZone: EVENT_TZ }) ?? '';
  const until = start ? lastDay(start, parseEventDate(endDate)) : null;
  const dayWord = [
    away === 0 ? t('today') : today && day === addViennaDays(today, 1) ? t('tomorrow') : weekday,
    until && t('until', { day: new Date(`${until}T12:00:00Z`).toLocaleDateString(fmt, { day: 'numeric', month: 'long', timeZone: EVENT_TZ }) }),
    // Das Jahr nur, wo „12. März" missverständlich wäre.
    away != null && day && (away < 0 || away > 300) && day.slice(0, 4),
  ].filter(Boolean).join(' ');
  const venue = locationName?.trim() || null;
  const place = [dayWord, venue, city && !venue?.includes(city) ? city : null].filter(Boolean).join(', ');

  const slides = (images ?? []).filter((s): s is string => typeof s === 'string' && s.trim().length > 0);
  const hasImage = slides.length > 1 || Boolean(imageUrl);
  const creditPath = imageCredit?.sourceUrl ? sourcePath(imageCredit.sourceUrl) : null;

  return (
    <section className="relative bg-[var(--v4-brand)] text-[#0a0a0c]">
      <V4BackButton className="top-3 left-4 md:top-5 md:left-5"/>
      <div className={'mx-auto max-w-[1180px] px-5 pt-[68px] md:px-14 md:pt-[46px] ' + (hasImage ? 'md:grid md:grid-cols-[minmax(0,1fr)_260px] md:items-end md:gap-14 lg:grid-cols-[minmax(0,1fr)_330px]' : '')}>
        <div className="pb-6 md:pb-10">
          <p className={`${anton.className} m-0 mb-3.5 flex flex-wrap gap-x-4 gap-y-2 text-[64px] leading-none md:mb-[22px] md:gap-x-7 md:text-[92px]`}>
            <span>{date}</span>
            {time && <span>{time}</span>}
          </p>
          <p className="m-0 mb-2 text-[17px] font-semibold leading-snug md:mb-3 md:text-[20px]">{place}</p>
          <h1 className="m-0 text-[31px] font-bold leading-[1.06] tracking-[-0.035em] text-[#0a0a0c] [overflow-wrap:anywhere] md:text-[48px] lg:text-[56px]">{title}</h1>
        </div>

        {hasImage && (
          // Am Handy liegt die untere Hälfte des Bildes schon auf Schwarz.
          <figure className="relative z-[2] m-0 -mx-5 bg-[linear-gradient(var(--v4-brand)_55%,var(--v4-surface)_55%)] px-5 md:mx-0 md:-mb-[58px] md:bg-none md:px-0">
            <div className="relative aspect-square overflow-hidden rounded-[14px] bg-[var(--v4-surface-elevated)]">
              {slides.length > 1
                ? <V4HeroSlideshow images={slides} title={title}/>
                : <HeroImage key={imageUrl} src={imageUrl!} title={title}/>}
            </div>
            {imageCredit && (
              <figcaption data-testid="hero-image-credit" className="truncate pt-2 text-[12px] leading-[1.4] text-[var(--v4-ink-50)] md:absolute md:inset-x-0 md:top-full">
                {t('imageCredit')} {imageCredit.credit}
                {creditPath && (
                  <>
                    {', '}
                    <a href={imageCredit.sourceUrl!} target="_blank" rel="noopener nofollow" className="text-[var(--v4-ink-70)] underline underline-offset-2 hover:text-white">
                      {creditPath}
                    </a>
                  </>
                )}
              </figcaption>
            )}
          </figure>
        )}
      </div>
    </section>
  );
}

function HeroImage({ src, title }: { src: string; title: string }) {
  const [portrait, setPortrait] = useState(false);
  return (
    <Image
      src={src}
      alt={title}
      fill
      priority
      sizes="(max-width: 767px) 92vw, 330px"
      onLoad={(e) => { const i = e.currentTarget; setPortrait(i.naturalWidth > 0 && i.naturalHeight / i.naturalWidth > 1.2); }}
      className={portrait ? 'object-contain' : 'object-cover'}
    />
  );
}
