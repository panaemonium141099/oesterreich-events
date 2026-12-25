'use client';

/**
 * Region und Tagesleiste im Kopf von /entdecken. Beide schreiben in den
 * Filterstand der Liste (useFilteredEvents); mehrere Regionen, Bereiche und
 * alles Weitere stellt der FilterDrawer ein, die Leiste zeigt es an.
 */

import { useMemo, useRef } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { SITE_REGIONS } from '@/lib/site/regions';
import { bundeslandDisplayName } from '@/lib/i18n/bundesland-names';
import { DE_LOCALE } from '@/lib/site/intl';
import { EVENT_TZ, addViennaDays, viennaDayStart, viennaToday } from '@/lib/utils/event-time';

const STRIP_DAYS = 10;
const MANY = '__many';

export interface DayRange { from?: string; to?: string }

interface V4EntdeckenControlsProps {
  bundeslandIds: string[];
  onRegion: (id: string) => void;
  range: DayRange;
  /** Übersicht ohne Filter: sie beginnt mit heute, also ist heute markiert. */
  overview: boolean;
  onDay: (day: string) => void;
}

/** Liegt der Tag im gewählten Bereich? Offene Bereiche markieren keinen Tag. */
export function isDaySelected(day: string, range: DayRange, overview: boolean, today: string): boolean {
  if (range.from && range.to) return day >= range.from && day <= range.to;
  return overview && day === today;
}

export function V4EntdeckenControls({ bundeslandIds, onRegion, range, overview, onDay }: V4EntdeckenControlsProps) {
  const t = useTranslations('Discover');
  const tMap = useTranslations('MapPage');
  const locale = useLocale();
  const fmt = locale === 'de' ? DE_LOCALE : 'en-GB';
  const dateInput = useRef<HTMLInputElement>(null);
  const today = viennaToday();
  const days = useMemo(() => Array.from({ length: STRIP_DAYS }, (_, i) => addViennaDays(today, i)), [today]);
  const part = (day: string, opts: Intl.DateTimeFormatOptions) =>
    viennaDayStart(day).toLocaleDateString(fmt, { ...opts, timeZone: EVENT_TZ }).replace(/\.$/, '');

  const concrete = bundeslandIds.filter((b) => b !== 'all');
  const region = concrete.length === 0 ? 'all' : concrete.length === 1 ? concrete[0] : MANY;
  // Ein gewählter Tag außerhalb der Leiste steht in der letzten Kachel.
  const outside = range.from && range.from === range.to && !days.includes(range.from) ? range.from : null;

  const tile = (on: boolean) =>
    'press-haptic relative shrink-0 min-w-[62px] md:min-w-[70px] rounded-[12px] px-2.5 md:px-3 pt-2 pb-2.5 text-left text-[23px] font-bold leading-[1.1] tracking-[-0.02em] transition-colors ' +
    (on ? 'bg-[#0a0a0c] text-white' : 'text-[#0a0a0c] hover:bg-[rgba(10,10,12,0.1)]');
  const small = 'block mb-0.5 text-[13px] font-semibold tracking-normal';

  return (
    <>
      <div className="lt-disc-where relative">
        <select
          aria-label={t('regionAria')}
          value={region}
          onChange={(e) => onRegion(e.target.value)}
          className="h-[50px] w-full cursor-pointer appearance-none truncate rounded-[12px] border-0 bg-white pl-4 pr-11 text-[16.5px] font-semibold text-[#0a0a0c] outline-none focus-visible:ring-[3px] focus-visible:ring-[#0a0a0c]"
        >
          {region === MANY && <option value={MANY} className="bg-white text-[#0a0a0c]">{tMap('scopeRegions', { count: concrete.length })}</option>}
          {SITE_REGIONS.map((b) => (
            <option key={b.id} value={b.id} className="bg-white text-[#0a0a0c]">
              {b.id === 'all' ? t('allRegions') : bundeslandDisplayName(b.id, locale)}
            </option>
          ))}
        </select>
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className="pointer-events-none absolute right-3.5 top-[15px]">
          <path d="m6 9 6 6 6-6"/>
        </svg>
      </div>

      <div role="group" aria-label={t('daysAria')} className="lt-disc-days no-scrollbar flex gap-1 md:gap-2 overflow-x-auto">
        {days.map((day, i) => {
          const on = isDaySelected(day, range, overview, today);
          return (
            <button key={day} type="button" aria-pressed={on} aria-label={part(day, { weekday: 'long', day: 'numeric', month: 'long' })} onClick={() => onDay(day)} className={tile(on)}>
              <span className={small}>{i === 0 ? tMap('presetHeute') : i === 1 ? tMap('presetMorgen') : part(day, { weekday: 'short' })}</span>
              {part(day, { day: 'numeric' })}
            </button>
          );
        })}
        <label className={tile(!!outside) + ' cursor-pointer focus-within:ring-[3px] focus-within:ring-[#0a0a0c]'}>
          <span className={small}>{outside ? part(outside, { weekday: 'short' }) : t('pickDate')}</span>
          <span className="block whitespace-nowrap text-[16px] leading-[1.6]">
            {outside ? part(outside, { day: 'numeric', month: 'short' }) : t('pickDateAction')}
          </span>
          <input
            ref={dateInput}
            type="date"
            aria-label={tMap('presetCustom')}
            min={today}
            value={range.from && range.from === range.to ? range.from : ''}
            onClick={() => { try { dateInput.current?.showPicker?.(); } catch { /* öffnet dann das Feld selbst */ } }}
            onChange={(e) => { if (e.target.value) onDay(e.target.value); }}
            className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
          />
        </label>
      </div>
    </>
  );
}
