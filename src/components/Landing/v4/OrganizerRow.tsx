/**
 * „Du veranstaltest selbst?" auf dem Schlussband neben dem Newsletter: Event
 * kostenlos eintragen (gefüllt) und Tipp des Tages buchen (Umriss); auf dem
 * Handy untereinander.
 */

import { useTranslations } from 'next-intl';
import { Link } from '@/i18n/navigation';
import { hasFeature } from '@/lib/site/features';

const BUTTON = 'press-haptic inline-flex h-12 items-center justify-center whitespace-nowrap rounded-[10px] px-5 text-[15.5px] font-semibold';

export function OrganizerRow() {
  const t = useTranslations('Landing.Organizer');
  return (
    <section
      className="grid content-start gap-5"
      data-testid="organizer-row"
    >
      <div>
        <h2 className="m-0 text-[25px] font-bold leading-[1.1] tracking-[-0.03em] text-[#0a0a0c] md:text-[28px]">{t('title')}</h2>
        <p className="m-0 mt-2.5 max-w-[30em] text-[16px] font-medium text-[#0a0a0c]">{t(hasFeature('business') ? 'text' : 'textSubmitOnly')}</p>
      </div>
      <div className="flex flex-col gap-2.5 sm:flex-row sm:flex-wrap">
        <Link href="/event-inserieren" className={`${BUTTON} bg-[#0a0a0c] text-white`} data-track="landing_organizer_submit">
          {t('submit')}
        </Link>
        {/* Der Tipp des Tages gehört zu den Paketen: ohne sie nur das Inserat. */}
        {hasFeature('business') && (
          <Link
            href="/fuer-firmen"
            className={`${BUTTON} border-[1.5px] border-[#0a0a0c] text-[#0a0a0c] hover:bg-[#0a0a0c] hover:text-white`}
            data-track="landing_organizer_boost"
          >
            {t('boost')}
          </Link>
        )}
      </div>
    </section>
  );
}
