import type { Event } from '@/types/events';
import { isSoldOut } from '@/lib/events/sold-out';
import { hasFeature } from '@/lib/site/features';

/**
 * „In deinem Plan“ gibt es nur mit Plänen (Säule social). Ohne sie bleibt ein
 * gemerktes Event in seinem normalen Zustand, der Merken-Knopf zeigt „Gemerkt“.
 */
const HAS_PLANS = hasFeature('social');

/**
 * V4 card-state slug. Drives V4Badge.kind and which side-box / sticky-bar
 * variant the event-detail page renders in Phase 3.
 *
 * Priority order (first match wins):
 *   1. expired      → 'unknown' (safety; suppress promotion)
 *   2. soldout      → price_flags ∋ ausverkauft (von Hand gesetzt)
 *   3. inplan       → user already saved
 *   4. match        → user follows a single artist tied to this event
 *   5. lineup       → user follows an artist on this event's festival
 *   6. ticket       → Eventim source + ticket_url (feed = authoritative availability)
 *   7. free         → price_tier=gratis OR freier-eintritt/spende-erbeten flag
 *   8. doorsale     → abendkasse flag
 *   9. unknown      → fallback
 */
export type V4EventState =
  | 'soldout'
  | 'inplan'
  | 'match'
  | 'lineup'
  | 'ticket'
  | 'free'
  | 'doorsale'
  | 'unknown';

export interface DeriveCtx {
  /** Event IDs the current user has saved (anon: empty). */
  savedEventIds: Set<string>;
  /** Artist IDs the current user follows (anon: empty). */
  followedArtistIds: Set<string>;
  /** Pre-computed event IDs that link to a followed artist via artist_events. */
  artistMatchEventIds: Set<string>;
  /** Pre-computed event IDs that are festivals containing a followed artist via festival_artists. */
  lineupMatchEventIds: Set<string>;
}

/**
 * Eintritt frei oder gegen Spende. Bei solchen Events heißt „soldout" auf der
 * Seite „Ausgebucht" (Plätze), sonst „Ausverkauft" (Tickets).
 */
export function isFreeAdmission(event: Pick<Event, 'price_tier' | 'price_flags'>): boolean {
  const flags = event.price_flags ?? [];
  return event.price_tier === 'gratis' ||
    flags.includes('freier-eintritt') ||
    flags.includes('spende-erbeten');
}

export function deriveEventState(event: Event, ctx: DeriveCtx): V4EventState {
  // Safety: expired events never show promotional badges.
  if (event.publish_status === 'expired') return 'unknown';

  // 2. soldout: der Betreiber hat das Kennzeichen gesetzt, weil der
  //    Veranstalter es gemeldet hat (keine Quelle liefert es bisher). Geht
  //    allem anderen vor: weder Kauf-Button noch „Kein Ticket nötig" stimmen.
  if (isSoldOut(event)) return 'soldout';

  if (HAS_PLANS && ctx.savedEventIds.has(event.id)) return 'inplan';
  if (ctx.artistMatchEventIds.has(event.id))   return 'match';
  if (ctx.lineupMatchEventIds.has(event.id))   return 'lineup';

  // Zwei Quellen dürfen einen Kauf-Button zeigen, beide aus demselben
  // Grund: bei ihnen ist der Ticket-Link belegt und nicht geraten.
  //
  //  1. Eventim-Feed. Der Importer setzt ticket_url NUR, wenn das Event
  //     tatsächlich buchbar ist (Status AVAILABLE + "buchbar"-Preiskategorie);
  //     das Vorhandensein ist damit selbst das Verfügbarkeitssignal.
  //
  //  2. Inserate. Den Link hat der Veranstalter im Formular selbst
  //     eingetragen und dabei die Richtigkeit seiner Angaben bestätigt —
  //     eine mindestens so gute Quelle wie ein Feed. Ohne diesen Zweig
  //     landete jedes Inserat mit Ticket-Link in der UnknownBox mit der
  //     Meldung "Kein Online-Verkauf bekannt", obwohl der Link in der
  //     Zeile stand (beobachtet 2026-09-07).
  //
  // Gescrapte Quellen bleiben ausgenommen: dort ist ein ticket_url oft
  // nur eine Veranstalterseite und beweist keine Buchbarkeit.
  const isInserat = event.source_id?.startsWith('inserat:') ?? false;
  if ((event.source_name === 'Eventim' || isInserat) && event.ticket_url) {
    return 'ticket';
  }

  if (isFreeAdmission(event)) return 'free';

  if (event.price_flags?.includes('abendkasse')) return 'doorsale';

  return 'unknown';
}
