/**
 * Saison-Liste neben dem Tipp des Tages, ohne Kasten. Zeigt, was gerade
 * Saison hat: erst die im Admin gepinnten Events (/admin/boost, Tabelle
 * landing_features, `kind = 'editorial'`), dann die stündlich rotierende
 * Auswahl aus getLandingData(). Sechs Picks, die Liste füllt die Karte
 * (space-evenly), Titel und Zeile mit Ellipsis (min-width 0), das
 * „Tipp"-Badge nur für editorial-Pins (`featured`). Die Wetterzeile kommt
 * client-seitig dazu (SeasonWeather), der Rest ist statisches HTML.
 */

import Link from 'next/link';
import { useLocale, useTranslations } from 'next-intl';
import { Link as LocaleLink } from '@/i18n/navigation';
import { EventImage } from '@/components/Events/EventImage';
import { buildEventUrlV2 } from '@/lib/utils/slugify';
import { formatEventDate } from '@/lib/utils/event-time';
import type { LandingSeason } from '@/lib/v4/get-landing-data';
import { SeasonWeather } from './SeasonWeather';
import { DE_LOCALE } from '@/lib/site/intl';

export function SeasonCard({ season, className }: { season: LandingSeason; className?: string }) {
  const t = useTranslations('Landing.Season');
  const locale = useLocale();
  const intl = locale === 'de' ? DE_LOCALE : 'en-GB';

  return (
    <aside
      className={`flex min-h-0 flex-col ${className ?? ''}`}
      data-testid="season-card"
    >
      <div className="flex flex-col gap-1">
        <h2 className="m-0 text-[25px] font-bold leading-[1.1] tracking-[-0.03em] md:text-[32px] text-[var(--v4-ink)]">
          {t(`${season.seasonId}.title`)}
        </h2>
        <SeasonWeather/>
      </div>

      {season.picks.length > 0 && (
        <ul className="mt-5 flex min-h-0 flex-1 flex-col justify-between gap-2">
          {season.picks.map(ev => {
            const { date, time } = formatEventDate(ev, intl, { weekday: 'short', day: 'numeric', month: 'short' });
            const meta = [time ? `${date} · ${time}` : date, ev.location_name].filter(Boolean).join(' · ');
            return (
              <li key={ev.id} className="min-w-0">
                <Link
                  href={buildEventUrlV2(ev)}
                  className="press-haptic -mx-2 grid grid-cols-[84px_minmax(0,1fr)] items-center gap-4 xl:grid-cols-[112px_minmax(0,1fr)] xl:gap-5 rounded-[12px] px-2 py-1.5 transition-colors hover:bg-[var(--v4-surface-elevated)]"
                  data-track={ev.featured ? 'landing_season_featured' : 'landing_season_pick'}
                  data-track-id={ev.id}
                >
                  <div className="relative h-[64px] w-[84px] xl:h-[80px] xl:w-[112px] flex-shrink-0 overflow-hidden rounded-[10px] bg-[var(--v4-surface)]">
                    <EventImage
                      src={ev.image_url}
                      category={ev.category}
                      title={ev.title}
                      bundesland={ev.bundesland}
                      imageWidth={ev.image_width}
                      alt={ev.title}
                      wrapperClassName="absolute inset-0"
                      sizes="112px"
                    />
                  </div>
                  <span className="min-w-0">
                    <span className="block truncate text-[16px] xl:text-[18px] font-semibold leading-[1.3] text-[var(--v4-ink)]" data-testid="season-pick-title">
                      {ev.title}
                    </span>
                    <span className="mt-0.5 block truncate text-[13.5px] text-[var(--v4-ink-70)]">
                      {ev.featured && (
                        <em className="mr-1.5 not-italic font-semibold text-[var(--v4-brand-soft)]" data-testid="season-featured">
                          {t('featured')}
                        </em>
                      )}
                      {meta}
                    </span>
                  </span>
                </Link>
              </li>
            );
          })}
        </ul>
      )}

      <LocaleLink
        href={`/entdecken?saison=${season.seasonId}`}
        className="pt-4 text-[15px] font-semibold text-[var(--v4-brand-soft)] hover:text-white"
        data-track="landing_season_more"
      >
        {t(`${season.seasonId}.more`)}
      </LocaleLink>
    </aside>
  );
}
