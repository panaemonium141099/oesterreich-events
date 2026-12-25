/**
 * Tipp des Tages: genau ein Event, Bild oben, Text darunter. Der Text liegt
 * nie auf dem Bild: Veranstalter liefern oft Logos oder Plakate, darauf war
 * der Titel nicht lesbar (2026-12). Das größte Element der Seite ist die
 * Bühne (Masthead), das Bild hier lädt sofort, aber ohne Preload.
 *
 * Kennzeichnung: bei `kind = 'sponsored'` stehen „Anzeige" (§ 26 MedienG,
 * § 6 ECG) und der Sponsorname neben dem Label; die Ortszeile nennt dann den
 * Sponsor, sonst den Veranstaltungsort, nie die Quelle. Der Knopf führt zur
 * Detailseite (die TicketBox dort trägt den Affiliate-Link). Ohne Buchung
 * (`auto`) wirbt eine Zeile für den Platz (/fuer-firmen); sie steht unter dem
 * Event-Link, nicht darin (keine verschachtelten Links).
 */

import Link from 'next/link';
import { useLocale, useTranslations } from 'next-intl';
import { Link as LocaleLink } from '@/i18n/navigation';
import { EventImage } from '@/components/Events/EventImage';
import { buildEventUrlV2 } from '@/lib/utils/slugify';
import { formatEventDate } from '@/lib/utils/event-time';
import { priceBadge } from '@/lib/v4/price-badge';
import type { LandingTip } from '@/lib/v4/landing-picks';
import type { Event } from '@/types/events';
import { DE_LOCALE } from '@/lib/site/intl';
import { hasFeature } from '@/lib/site/features';

type Translate = (key: string, values?: Record<string, string | number>) => string;

const FREE = '\u0000free';
const FROM = '\u0000from:';

/** Knopftext: „Tickets ab 29 €", „Tickets 29 €", „Eintritt frei", sonst „Zum Event". */
export function tipCtaLabel(event: Event, t: Translate, fmt = DE_LOCALE): string {
  const badge = priceBadge(event, { free: FREE, from: p => FROM + p }, fmt);
  if (!badge) return t('toEvent');
  if (badge === FREE) return t('free');
  if (badge.startsWith(FROM)) return t('ticketsFrom', { price: badge.slice(FROM.length) });
  return t('tickets', { price: badge });
}

export function TipOfDay({ tip, className }: { tip: LandingTip; className?: string }) {
  const t = useTranslations('Landing.Tip');
  const locale = useLocale();
  const intl = locale === 'de' ? DE_LOCALE : 'en-GB';
  const ev = tip.event;
  const sponsored = tip.kind === 'sponsored';
  const when = formatEventDate(ev, intl, { weekday: 'short', day: 'numeric', month: 'short' }).label;
  const place = (sponsored ? tip.sponsorName : null) ?? ev.location_name ?? null;
  // Der Buchungsplatz gehört zu den Veranstalter-Paketen: ohne die Säule
  // führte der Link ins Leere (lasstreffen.de bis 12.12.2026).
  const showBook = !sponsored && hasFeature('business');

  const image = {
    src: ev.image_url,
    category: ev.category,
    title: ev.title,
    bundesland: ev.bundesland,
    imageWidth: ev.image_width,
    sourceId: ev.source_id,
    alt: '',
  };

  return (
    <article className={className} data-testid="tip-of-day">
      <Link
        href={buildEventUrlV2(ev)}
        className="press-haptic group block"
        data-track="landing_tip_click"
        data-track-id={ev.id}
        data-track-kind={tip.kind}
      >
        {/* Ganzes Bild statt Zuschnitt: Quellen liefern Quadrate, Hochformate
            und Logos. Die Ränder füllt eine kleine, weichgezeichnete Kopie. */}
        <span className="relative block aspect-[16/9] overflow-hidden rounded-[14px] bg-[var(--v4-surface-elevated)]">
          <EventImage
            {...image}
            wrapperClassName="absolute inset-0"
            className="scale-125 object-cover opacity-60 blur-2xl"
            sizes="64px"
          />
          <EventImage
            {...image}
            wrapperClassName="absolute inset-0"
            objectFit="contain"
            sizes="(max-width: 1023px) 100vw, 56vw"
            loading="eager"
          />
        </span>
        <p className="m-0 mt-5 flex flex-wrap items-baseline gap-x-3 text-[15px]">
          <b className="font-semibold text-[var(--v4-brand-soft)]">{t('label')}</b>
          {sponsored && <span className="rounded-[5px] border border-white/40 px-1.5 text-[12.5px] text-white">{t('ad')}</span>}
          {sponsored && tip.sponsorName && <span className="min-w-0 truncate text-[var(--v4-ink-70)]">{tip.sponsorName}</span>}
        </p>
        <h2 className="m-0 mt-2 line-clamp-3 max-w-[18em] pb-1 text-[28px] font-bold leading-[1.12] tracking-[-0.03em] text-[var(--v4-ink)] md:text-[38px] xl:text-[46px]">
          {ev.title}
        </h2>
        <p className="m-0 mt-1.5 line-clamp-1 text-[16px] text-[var(--v4-ink-70)]">
          {place ? `${when} · ${place}` : when}
        </p>
        <span className="mt-5 inline-block whitespace-nowrap rounded-[11px] bg-[var(--v4-brand)] px-5 py-3 text-[15.5px] font-bold text-[#0a0a0c] transition-colors group-hover:bg-[var(--v4-brand-soft)]">
          {tipCtaLabel(ev, t, intl)}
        </span>
      </Link>

      {showBook && (
        <LocaleLink
          href="/fuer-firmen"
          className="mt-4 inline-block text-[14px] text-[var(--v4-ink-70)] hover:text-white"
          data-track="landing_tip_book"
        >
          {t('bookHint')}{' '}
          <span className="font-semibold underline underline-offset-[3px]">{t('book')}</span>
        </LocaleLink>
      )}
    </article>
  );
}
