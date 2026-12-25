/**
 * „Heute Abend": Programmheft der Events des heutigen Wiener Tags ab 17:00.
 * Die Beginnzeit steht einmal groß, daneben alle Events dieser Zeit mit Ort
 * und Preis. Ohne Bilder: in 46 px sah man vor allem Kategorie-Ersatzfotos.
 *
 * Server-Komponente: die Zeilen gehen fertig an die Client-Insel
 * `ProgramListIsland`, die abgelaufene Zeilen ausblendet, nach Zeit gruppiert
 * und den Abschnitt bei leer entfernt.
 */

import { useLocale, useTranslations } from 'next-intl';
import { Link } from '@/i18n/navigation';
import { bundeslandDisplayName } from '@/lib/i18n/bundesland-names';
import { districtDisplayName } from '@/lib/districtsAT';
import { decodeEntities } from '@/lib/utils/decode-entities';
import { formatEventDate } from '@/lib/utils/event-time';
import { buildEventUrlV2 } from '@/lib/utils/slugify';
import { priceBadge } from '@/lib/v4/price-badge';
import type { Event } from '@/types/events';
import { ProgramListIsland } from './ProgramListIsland';
import { DE_LOCALE } from '@/lib/site/intl';

const FREE = '\u0000free';

function ProgramRow({ ev }: { ev: Event }) {
  const t = useTranslations('Discover');
  const tMap = useTranslations('MapPage');
  const locale = useLocale();
  const intl = locale === 'de' ? DE_LOCALE : 'en-GB';
  const badge = priceBadge(ev, { free: FREE, from: p => tMap('priceFrom', { price: p }) }, intl);
  const free = badge === FREE;
  const region = ev.district
    ? districtDisplayName(ev.district)
    : ev.bundesland
      ? bundeslandDisplayName(ev.bundesland, locale)
      : '';
  const place = [ev.location_name, region].filter(Boolean).join(' · ');

  return (
    <Link
      href={buildEventUrlV2(ev)}
      className="press-haptic group grid grid-cols-[minmax(0,1fr)_auto] content-start items-baseline gap-x-4"
      data-track="landing_program_click"
      data-track-id={ev.id}
      data-testid="program-row"
    >
      <b className="line-clamp-2 text-[17px] font-semibold leading-[1.25] tracking-[-0.01em] text-[var(--v4-ink)] group-hover:text-[var(--v4-brand-soft)]">
        {decodeEntities(ev.title ?? '')}
      </b>
      <span className={`whitespace-nowrap text-[14.5px] font-semibold ${free ? 'text-[var(--v4-go)]' : 'text-[var(--v4-ink)]'}`}>
        {free ? t('chipFree') : badge ?? ''}
      </span>
      <small className="col-start-1 mt-0.5 block truncate text-[14px] text-[var(--v4-ink-70)]">{place}</small>
    </Link>
  );
}

/** Beginnzeit der Zeile („19:30"), Schlüssel der Gruppe. */
function programTime(ev: Event, locale: string): string {
  return formatEventDate(ev, locale === 'de' ? DE_LOCALE : 'en-GB').time ?? '';
}

export function ProgramList({ events, today, className }: { events: Event[]; today: string; className?: string }) {
  const locale = useLocale();
  if (events.length === 0) return null;
  const items = events.map(ev => ({ id: ev.id, start: ev.start_date, time: programTime(ev, locale), node: <ProgramRow key={ev.id} ev={ev}/> }));
  return <ProgramListIsland today={today} items={items} className={className}/>;
}
