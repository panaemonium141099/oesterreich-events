import Link from 'next/link';
import { buildEventUrlV2 } from '@/lib/utils/slugify';
import type { Event } from '@/types/events';
import { EVENT_TZ } from '@/lib/utils/event-time';
import { DE_LOCALE } from '@/lib/site/intl';
import { BTN_OUTLINE } from './action-styles';

/**
 * "Dieses Event ist vorbei" — Hinweis auf vergangenen Event-Detailseiten
 * (SEO-Fix 2026-09-01).
 *
 * Hintergrund: Wiederkehrende Feste sammeln monatelang Rankings an
 * (Messung: bis 2.224 Impressions/Woche auf Position 5) — nach dem Termin
 * landeten Besucher aber auf einer Seite, die so tat, als stünde das Event
 * noch bevor. Diese Box sagt klar, dass der Termin vorbei ist, und führt
 * weiter: entweder direkt zur nächsten Ausgabe (getSuccessorEvent) oder
 * zu den ähnlichen Events weiter unten auf der Seite.
 */

function formatDate(iso: string): string {
  const d = new Date(iso);
  return d.toLocaleDateString(DE_LOCALE, { weekday: 'short', day: 'numeric', month: 'long', year: 'numeric', timeZone: EVENT_TZ });
}

export function V4PastEventNotice({
  eventEnd,
  successor,
}: {
  eventEnd: string;
  successor: Event | null;
}) {
  return (
    <section className="mx-auto flex max-w-[1180px] flex-col gap-3 px-5 py-5 md:flex-row md:items-center md:justify-between md:gap-8 md:px-14">
      <div className="min-w-0">
        <p className="m-0 text-[17px] font-semibold leading-snug text-[var(--v4-ink)]">
          Dieses Event hat am {formatDate(eventEnd)} stattgefunden.
        </p>
        <p className="m-0 mt-0.5 text-[15px] text-[var(--v4-ink-70)]">
          {successor
            ? 'Die nächste Ausgabe steht schon fest:'
            : 'Weiter unten findest du ähnliche Events in der Nähe.'}
        </p>
      </div>
      {successor ? (
        <Link href={buildEventUrlV2(successor)} className="press-haptic block min-w-0 rounded-[11px] bg-[var(--v4-brand)] px-4 py-2.5 text-[#0a0a0c] hover:bg-[var(--v4-brand-soft)]">
          <span className="block text-[15.5px] font-bold leading-tight line-clamp-1">{successor.title}</span>
          <span className="block text-[14px] font-semibold">{formatDate(successor.start_date)}</span>
        </Link>
      ) : (
        <a href="#similar-events" className={'inline-flex shrink-0 self-start md:self-auto ' + BTN_OUTLINE}>Ähnliche Events</a>
      )}
    </section>
  );
}
