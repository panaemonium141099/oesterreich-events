'use client';

/**
 * Client-Insel der Programmliste „Heute Abend" (fn-30.6).
 *
 * Die Zeilen selbst rendert `ProgramList` auf dem Server (EventImage ist
 * eine Server-Komponente) und reicht sie fertig als ReactNodes herein. Die
 * Insel zeigt zunächst alle Zeilen (gleiches HTML wie der Server, keine
 * Hydrations-Warnung) und blendet nach dem Laden Zeilen aus, deren Start
 * mehr als 60 Minuten zurückliegt oder die nicht mehr zum aktuellen Wiener
 * Tag gehören (DateLine meldet den Tag nach Mitternacht über
 * `useViennaDay`). Ohne sichtbare Zeile entfällt der Abschnitt. Der Link
 * „Ganzes Programm" zeigt immer den aktuellen Tag.
 */

import { useEffect, useState, type ReactNode } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { Link } from '@/i18n/navigation';
import { useViennaDay } from '@/lib/landing/vienna-day';
import { weekdayLabel } from '@/lib/landing/day-labels';
import { parseEventDate, toViennaDate } from '@/lib/utils/event-time';
import { PROGRAM_GRACE_MS } from '@/lib/v4/landing-picks';

export interface ProgramItem {
  id: string;
  /** start_date des Events (ISO). */
  start: string;
  /** Beginnzeit als Text („19:30"). */
  time: string;
  node: ReactNode;
}

/** Zeilen bleiben bis 60 Minuten nach ihrem Beginn stehen (Konstante in landing-picks, wie der Server). */
export { PROGRAM_GRACE_MS };

/** Sichtbar: Start höchstens 60 Minuten her und am aktuellen Wiener Tag. */
export function programRowVisible(start: string, now: Date, day: string): boolean {
  const d = parseEventDate(start);
  if (!d) return false;
  if (d.getTime() < now.getTime() - PROGRAM_GRACE_MS) return false;
  return toViennaDate(d) === day;
}

/** Link auf die Liste eines einzelnen Tages. */
export function programHref(day: string): string {
  return `/entdecken?von=${day}&bis=${day}`;
}

/** Aufeinanderfolgende Zeilen gleicher Beginnzeit zusammenfassen (die Liste ist nach Zeit sortiert). */
export function groupByTime(rows: ProgramItem[]): { time: string; rows: ProgramItem[] }[] {
  const groups: { time: string; rows: ProgramItem[] }[] = [];
  for (const row of rows) {
    const last = groups[groups.length - 1];
    if (last && last.time === row.time) last.rows.push(row);
    else groups.push({ time: row.time, rows: [row] });
  }
  return groups;
}

export function ProgramListIsland({ today, items, className }: { today: string; items: ProgramItem[]; className?: string }) {
  const t = useTranslations('Landing.Program');
  const locale = useLocale();
  const day = useViennaDay(today);
  // null = Server-Stand, alle Zeilen; erst der Effekt filtert.
  const [visible, setVisible] = useState<Set<string> | null>(null);

  useEffect(() => {
    const update = () => {
      const now = new Date();
      setVisible(new Set(items.filter(i => programRowVisible(i.start, now, day)).map(i => i.id)));
    };
    update();
    const timer = setInterval(update, 60_000);
    return () => clearInterval(timer);
  }, [items, day]);

  const rows = visible ? items.filter(i => visible.has(i.id)) : items;
  if (rows.length === 0) return null;

  return (
    <section className={`grid gap-x-12 gap-y-9 lg:grid-cols-[230px_minmax(0,1fr)] xl:grid-cols-[290px_minmax(0,1fr)] xl:gap-x-20 ${className ?? ''}`} data-testid="program-list">
      <div>
        <h2 className="m-0 text-[36px] font-bold leading-none tracking-[-0.04em] text-[var(--v4-ink)] lg:text-[52px] xl:text-[68px]">
          {t('title')}
        </h2>
        <p className="m-0 mt-3 text-[15.5px] text-[var(--v4-ink-70)]" data-testid="program-sub">
          {t('sub', { day: weekdayLabel(day, locale) })}
        </p>
        <Link
          href={programHref(day)}
          className="press-haptic mt-3 inline-block text-[15px] font-semibold text-[var(--v4-brand-soft)] hover:text-white"
          data-track="landing_program_all"
        >
          {t('all')}
        </Link>
      </div>
      <div className="flex flex-col gap-y-10 md:gap-y-12">
        {groupByTime(rows).map(g => (
          <div key={g.time} className="grid gap-x-9 gap-y-3 md:grid-cols-[124px_minmax(0,1fr)] xl:gap-x-14" data-testid="program-group">
            <h3 className="m-0 text-[32px] font-light leading-none tracking-[-0.04em] tabular-nums text-[var(--v4-brand-soft)] md:text-[44px]">
              {g.time}
            </h3>
            <div className="grid content-start gap-x-9 gap-y-6 md:grid-cols-2 xl:gap-x-14 xl:gap-y-7 2xl:grid-cols-3 md:pt-1.5">
              {g.rows.map(i => i.node)}
            </div>
          </div>
        ))}
      </div>
    </section>
  );
}
