'use client';

/**
 * Datumszeile des Zeitungskopfs (fn-30.5): Wiener Tag, Wetter heute in
 * Wien, gerundete Zahl der kommenden Events in Österreich.
 *
 * Client-Insel aus zwei Gründen: das Wetter kommt erst im Browser
 * (Open-Meteo, keyless), und der Tag wird nach Mitternacht neu gerechnet,
 * weil die Seite als ISR-Shell bis zu einer Stunde alt sein kann. Der
 * erste Client-Render zeigt exakt den Server-Tag (Prop), erst der Effekt
 * korrigiert; der neue Tag geht über `announceViennaDay` an die
 * Programmliste. Für das Wetter ist der Platz reserviert (min-width), die
 * Zeile springt beim Laden nicht.
 */

import { useEffect, useState } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { loadTodayWeather, RAIN_MM, type TodayWeather } from '@/lib/landing/weekend-weather';
import { announceViennaDay } from '@/lib/landing/vienna-day';
import { EVENT_TZ, viennaDayRange, viennaToday } from '@/lib/utils/event-time';
import { DE_LOCALE } from '@/lib/site/intl';

/** „über 88.000": auf volle Tausender abgerundet, unter 1.000 keine Zahl. */
export function roundCountryTotal(n: number | null | undefined): number | null {
  if (n == null || !Number.isFinite(n)) return null;
  const rounded = Math.floor(n / 1000) * 1000;
  return rounded > 0 ? rounded : null;
}

/**
 * „88.000" bzw. „88,000": Tausenderpunkt wie im Mockup und auf der Seite.
 * Nicht über Intl: ICU setzt für de-AT ein geschütztes Leerzeichen.
 */
export function formatThousands(n: number, locale: string): string {
  return String(n).replace(/\B(?=(\d{3})+(?!\d))/g, locale === 'de' ? '.' : ',');
}

/** „Freitag, 30. Oktober" für einen Wiener Kalendertag (YYYY-MM-DD). */
export function formatViennaDay(day: string, locale: string): string {
  return new Date(`${day}T12:00:00Z`).toLocaleDateString(
    locale === 'de' ? DE_LOCALE : 'en-GB',
    { weekday: 'long', day: 'numeric', month: 'long', timeZone: EVENT_TZ },
  );
}

/** Wettersymbol in der Schriftfarbe: Sonne, Wolke (etwas Niederschlag) oder Regen. */
function WeatherIcon({ precipMm }: { precipMm: number }) {
  const icon = precipMm >= RAIN_MM ? 'rain' : precipMm > 0 ? 'cloud' : 'sun';
  return (
    <svg
      viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2.2"
      strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" data-icon={icon}
      className="inline-block align-[-4px] text-[var(--v4-ink)]"
    >
      {icon === 'sun' ? (
        <>
          <circle cx="12" cy="12" r="4.4" fill="currentColor"/>
          <path d="M12 2.2v2M12 19.8v2M2.2 12h2M19.8 12h2M5.1 5.1l1.4 1.4M17.5 17.5l1.4 1.4M5.1 18.9l1.4-1.4M17.5 6.5l1.4-1.4"/>
        </>
      ) : (
        <>
          <path d="M7 16.5a4.2 4.2 0 0 1 .3-8.4 5.4 5.4 0 0 1 10.3 1.3 3.6 3.6 0 0 1-.6 7.1Z" fill="currentColor"/>
          {icon === 'rain' && <path d="M8.5 19.5l-.8 2M12.5 19.5l-.8 2M16.5 19.5l-.8 2"/>}
        </>
      )}
    </svg>
  );
}

const SEPARATOR = <span aria-hidden="true" className="px-1.5">·</span>;

export function DateLine({ today, countryTotal }: { today: string; countryTotal: number | null }) {
  const t = useTranslations('Landing.Masthead');
  const locale = useLocale();
  const [day, setDay] = useState(today);
  const [weather, setWeather] = useState<TodayWeather | null>(null);

  // Mitternacht: Tag neu rechnen, sobald der Wiener Tag wechselt. Der erste
  // Durchlauf gleicht eine ältere Ausgabe sofort ab (Seite von gestern).
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const sync = () => {
      const now = new Date();
      const current = viennaToday(now);
      setDay(current);
      announceViennaDay(current);
      const wait = viennaDayRange(current).next.getTime() - now.getTime();
      timer = setTimeout(sync, Math.max(1_000, wait + 500));
    };
    sync();
    return () => { if (timer) clearTimeout(timer); };
  }, []);

  useEffect(() => {
    let alive = true;
    loadTodayWeather().then(w => { if (alive) setWeather(w); });
    return () => { alive = false; };
  }, []);

  const count = roundCountryTotal(countryTotal);

  return (
    <p className="m-0 flex flex-wrap items-baseline justify-between gap-x-6 text-[14.5px] font-medium leading-snug text-[var(--v4-ink-50)] md:text-[16px]" data-testid="date-line">
      <span>
        <b className="font-semibold text-[var(--v4-ink)]" data-testid="date-line-day">
          {formatViennaDay(day, locale)}
        </b>
        <span className="inline-block min-w-[9ch] whitespace-nowrap" data-testid="date-line-weather">
          {weather && (
            <>
              {SEPARATOR}
              <WeatherIcon precipMm={weather.precipMm}/>{' '}
              {t('weatherVienna', { temp: weather.tempMax })}
            </>
          )}
        </span>
      </span>
      {count != null && (
        <span className="whitespace-nowrap" data-testid="date-line-count">
          <b className="font-semibold text-[var(--v4-ink)]">{t('over', { count: formatThousands(count, locale) })}</b>
          {' '}
          {t('eventsCount')}
        </span>
      )}
    </p>
  );
}
