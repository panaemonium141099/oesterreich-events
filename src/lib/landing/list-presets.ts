/**
 * Vorgefertigte Listen der Startseite: „Mehr davon“ der Saison-Kachel
 * (`?saison=<id>`) und das Dorffeste-Regal (`?thema=dorffeste`). Eine Stelle
 * für Website (/entdecken) und App (`GET /api/app/v1/events?saison=…`), damit
 * beide dieselbe Menge zeigen. Pur, ohne I/O.
 */
import { seasonById, seasonEndDate } from './seasons';
import { DORFFEST_TAGS, DORFFESTE_DAYS, DORFFESTE_THEMA } from './dorffeste';
import { addViennaDays, viennaToday } from '@/lib/utils/event-time';

export type ListTopicKind = 'saison' | 'thema';

export interface ListPreset {
  kind: ListTopicKind;
  id: string;
  /** Event passt, wenn es einen dieser Tags trägt. */
  tags: string[];
  /** Letzter Tag der Liste (YYYY-MM-DD, Wiener Kalender). */
  dateTo: string;
}

export function seasonPreset(id: string | null | undefined, now: Date = new Date()): ListPreset | null {
  const season = seasonById(id);
  if (!season) return null;
  return { kind: 'saison', id: season.id, tags: [...season.tags], dateTo: seasonEndDate(season, now) };
}

export function themaPreset(id: string | null | undefined, now: Date = new Date()): ListPreset | null {
  if (id !== DORFFESTE_THEMA) return null;
  return {
    kind: 'thema',
    id: DORFFESTE_THEMA,
    tags: [...DORFFEST_TAGS],
    dateTo: addViennaDays(viennaToday(now), DORFFESTE_DAYS - 1),
  };
}
