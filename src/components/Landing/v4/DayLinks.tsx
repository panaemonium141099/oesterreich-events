'use client';

/**
 * Schnelleinstiege unter der Suche: Heute, Morgen, Wochenende, Karte. Client-
 * Insel wegen Mitternacht: die Tage folgen der DateLine (`useViennaDay`), das
 * HTML kann bis zu einer Stunde alt sein.
 */

import { useTranslations } from 'next-intl';
import { Link } from '@/i18n/navigation';
import { useViennaDay } from '@/lib/landing/vienna-day';
import { addViennaDays } from '@/lib/utils/event-time';
import { weekendWindow } from '@/lib/v4/landing-picks';

const LINK = 'press-haptic whitespace-nowrap rounded-[9px] bg-[rgba(10,10,12,0.72)] px-2.5 py-2.5 text-[14px] md:px-3.5 md:text-[14.5px] font-semibold text-white hover:bg-white hover:text-[#0a0a0c]';

export function DayLinks({ today }: { today: string }) {
  const t = useTranslations('Landing.Masthead');
  const day = useViennaDay(today);
  const range = (from: string, to: string) => `/entdecken?von=${from}&bis=${to}`;
  const tomorrow = addViennaDays(day, 1);
  const weekend = weekendWindow(day);
  const links = [
    { key: 'today', href: range(day, day) },
    { key: 'tomorrow', href: range(tomorrow, tomorrow) },
    { key: 'weekend', href: range(weekend.from, weekend.to) },
    { key: 'map', href: '/map' },
  ] as const;
  return (
    <nav className="mt-3 flex flex-wrap gap-1.5 md:gap-2" aria-label={t('daysAria')} data-testid="day-links">
      {links.map(l => (
        <Link key={l.key} href={l.href} className={LINK} data-track="landing_day_link" data-track-id={l.key}>
          {t(`links.${l.key}`)}
        </Link>
      ))}
    </nav>
  );
}
