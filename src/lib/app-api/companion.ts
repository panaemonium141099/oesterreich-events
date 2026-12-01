/**
 * Plan-Begleiter, Stufe 2 (Übergabe 6): was die App am Tag eines Plans
 * zeigt. `GET /api/app/v1/me/plans/{id}/companion` sammelt die Teile
 * (Anfahrt, Wetter, Events in der Nähe, Gruppe), hier wird daraus die
 * Antwort: Phase, Ablauf, Ort.
 *
 * Nur, was die Daten hergeben: Einlass kennt keine Quelle (kein Schritt
 * `doors`), Parken und Hinweise zum Ort gibt es nicht (null), das Ende nur,
 * wo die Quelle es nennt. Ohne Uhrzeit des Events gibt es keinen Ablauf.
 *
 * Pur, ohne I/O; die Uhr kommt als Argument.
 */
import { arrivalText, buildOebbScottyUrl } from '@/lib/plans/deep-links';
import { decodeEntities } from '@/lib/utils/decode-entities';
import { EVENT_TZ, hasKnownStartTime, toViennaDate, viennaDayDiff, viennaToday } from '@/lib/utils/event-time';
import { DE_LOCALE } from '@/lib/site/intl';
import type { Event } from '@/types/events';
import type { ArrivalMode, PlanWithEvents } from '@/types/plans';
import type { AppEventCard } from './landing';
import type { NearCardExtras } from './near';

export const APP_COMPANION_VERSION = 1;

const MIN_MS = 60_000;
const HOUR_MS = 60 * MIN_MS;
/** Puffer zwischen Ankunft laut Routenplaner und Beginn. */
export const ARRIVAL_BUFFER_MIN = 10;
/** Ohne Ende der Quelle gilt ein Event so lange als laufend (wie der Countdown der Website). */
export const LIVE_WITHOUT_END_MS = 3 * HOUR_MS;

export type CompanionPhase = 'before' | 'travel' | 'doors' | 'live' | 'after';
export type CompanionStepState = 'done' | 'now' | 'next' | 'later';

export interface CompanionStep {
  key: 'leave' | 'doors' | 'start' | 'end';
  at: string;
  label: string;
  sub: string | null;
  state: CompanionStepState;
}

export interface CompanionTravel {
  /** Startort, wie im Plan eingetragen. */
  from: string | null;
  /**
   * Gemeinde, ab der die Fahrzeit gerechnet ist (`id` wie in `/places`);
   * null ohne berechnete Fahrzeit. Bei doppelten Namen (Mühldorf, Warth,
   * Krumbach) eindeutig, wenn der Plan `g:<gkz>` oder das `label` speichert.
   */
  fromPlace: { id: string; label: string } | null;
  mode: ArrivalMode | null;
  /** Fahrzeit laut Routenplaner; null bei Öffis, ohne Startort oder wenn er nicht gefunden wurde. */
  durationMin: number | null;
  distanceKm: number | null;
  /** Beginn minus Fahrzeit minus `ARRIVAL_BUFFER_MIN`. */
  leaveAt: string | null;
  /** `mapbox` bei berechneter Fahrzeit, sonst null. */
  source: 'mapbox' | null;
  /** Route im Browser oder in der Karten-App (ÖBB bei Öffis). */
  routeUrl: string | null;
}

export interface CompanionWeather {
  /** Stunde der Vorhersage (Beginn, ohne Uhrzeit 19 Uhr). */
  at: string;
  tempC: number;
  precipProbability: number | null;
  precipMm: number | null;
  summary: string;
  source: 'Open-Meteo';
}

export interface CompanionGroupMember {
  id: string;
  firstName: string | null;
  avatarUrl: string | null;
  /** `group_members.rsvp` wie gespeichert (`accepted`, `maybe`, …), null ohne Antwort. */
  rsvp: string | null;
}

export interface CompanionGroup {
  id: string;
  name: string;
  /** Zusagen in der Gruppe. */
  accepted: number;
  members: CompanionGroupMember[];
}

export interface CompanionVenue {
  name: string | null;
  address: string | null;
  postalCode: string | null;
  lat: number | null;
  lng: number | null;
  /** `municipality`: Koordinaten sind ein Gemeinde-Mittelpunkt. */
  precision: 'exact' | 'municipality' | null;
  /** Keine Quelle liefert das; immer null, Feld für später. */
  parking: null;
  notes: null;
}

export type CompanionNearby = AppEventCard & NearCardExtras;

export interface AppPlanCompanion {
  version: typeof APP_COMPANION_VERSION;
  planId: string;
  planDate: string;
  /** Plantag ist heute (Wiener Tag): dann zeigt die App den Begleiter. */
  isToday: boolean;
  daysUntil: number;
  phase: CompanionPhase;
  /** ID des Events, um das der Ablauf gebaut ist (frühester Beginn). */
  eventId: string | null;
  timeline: CompanionStep[];
  venue: CompanionVenue | null;
  travel: CompanionTravel | null;
  weather: CompanionWeather | null;
  nearby: CompanionNearby[];
  group: CompanionGroup | null;
}

export interface CompanionInput {
  plan: PlanWithEvents;
  /** Event des Ablaufs (frühester Beginn, `earliestPlanEvent`), sonst das erste. */
  event: Event | null;
  now: Date;
  route: { durationMin: number; distanceKm: number; from?: { id: string; label: string } } | null;
  weather: CompanionWeather | null;
  nearby: CompanionNearby[];
  group: CompanionGroup | null;
}

function validDate(value: string | null | undefined): Date | null {
  if (!value) return null;
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? null : d;
}

/**
 * Beginn des Events, wenn die Uhrzeit echt ist (`hasKnownStartTime`) und er
 * auf den Plantag fällt (sonst ist der Plan ein anderer Tag einer Serie).
 */
export function companionStart(event: Event | null, planDate: string): Date | null {
  const start = validDate(event?.start_date);
  if (!event || !start || !hasKnownStartTime(event)) return null;
  return toViennaDate(start) === planDate ? start : null;
}

function clock(d: Date): string {
  return d.toLocaleTimeString(DE_LOCALE, { hour: '2-digit', minute: '2-digit', timeZone: EVENT_TZ });
}

const MODE_TEXT: Record<ArrivalMode, string> = {
  auto: 'Mit dem Auto',
  oeffis: 'Mit den Öffis',
  fuss: 'Zu Fuß',
  fahrrad: 'Mit dem Fahrrad',
};

const GOOGLE_MODE: Record<Exclude<ArrivalMode, 'oeffis'>, string> = {
  auto: 'driving',
  fuss: 'walking',
  fahrrad: 'bicycling',
};

function routeUrl(plan: PlanWithEvents, event: Event | null): string | null {
  if (!event || !plan.arrival_mode) return null;
  if (plan.arrival_mode === 'oeffis') return buildOebbScottyUrl(event, plan.arrival_from, plan.plan_date);
  const destination = event.latitude != null && event.longitude != null
    ? `${event.latitude},${event.longitude}`
    : [event.location_name, event.address, event.postal_code].filter(Boolean).join(', ');
  if (!destination) return null;
  const url = new URL('https://www.google.com/maps/dir/');
  url.searchParams.set('api', '1');
  const origin = arrivalText(plan.arrival_from);
  if (origin) url.searchParams.set('origin', origin);
  url.searchParams.set('destination', destination);
  url.searchParams.set('travelmode', GOOGLE_MODE[plan.arrival_mode]);
  return url.toString();
}

export function buildCompanion(input: CompanionInput): AppPlanCompanion {
  const { plan, event, now } = input;
  const today = viennaToday(now);
  const daysUntil = viennaDayDiff(today, plan.plan_date);
  const start = companionStart(event, plan.plan_date);
  const sourceEnd = validDate(event?.end_date);
  const end = start && sourceEnd && sourceEnd.getTime() > start.getTime() ? sourceEnd : null;
  const liveUntil = start ? (end ?? new Date(start.getTime() + LIVE_WITHOUT_END_MS)) : null;

  const durationMin = plan.arrival_status === 'skip' || plan.arrival_mode === 'oeffis' ? null : input.route?.durationMin ?? null;
  const leave = start && durationMin != null
    ? new Date(start.getTime() - (durationMin + ARRIVAL_BUFFER_MIN) * MIN_MS)
    : null;

  // Phase. Mit bekanntem Beginn zählt nur die Uhr: ein Event, das über
  // Mitternacht läuft, bleibt am Folgetag „live“ bis zu seinem Ende.
  const t = now.getTime();
  let phase: CompanionPhase;
  if (liveUntil ? t >= liveUntil.getTime() : daysUntil < 0) phase = 'after';
  else if (start && t >= start.getTime()) phase = 'live';
  else if (leave && t >= leave.getTime()) phase = 'travel';
  else phase = 'before';

  // Ablauf
  const steps: Array<Omit<CompanionStep, 'state'> & { phase: CompanionPhase }> = [];
  if (leave) {
    const from = plan.arrival_from ? ` ab ${arrivalText(plan.arrival_from)}` : '';
    steps.push({
      key: 'leave',
      at: leave.toISOString(),
      label: 'Losfahren',
      sub: `${MODE_TEXT[plan.arrival_mode!]}${from}, ${durationMin} Min.`,
      phase: 'travel',
    });
  }
  if (start) {
    const where = event?.location_name ? decodeEntities(event.location_name) : null;
    steps.push({ key: 'start', at: start.toISOString(), label: `Beginn um ${clock(start)}`, sub: where, phase: 'live' });
  }
  if (end) {
    steps.push({ key: 'end', at: end.toISOString(), label: `Ende um ${clock(end)}`, sub: null, phase: 'after' });
  }
  let nextGiven = false;
  const timeline: CompanionStep[] = steps.map(({ phase: stepPhase, ...step }) => {
    const reached = Date.parse(step.at) <= t;
    let state: CompanionStepState;
    if (reached) state = stepPhase === phase ? 'now' : 'done';
    else if (!nextGiven) {
      state = 'next';
      nextGiven = true;
    } else state = 'later';
    return { ...step, state };
  });

  const venue: CompanionVenue | null = event
    ? {
        name: event.location_name ? decodeEntities(event.location_name) : null,
        address: event.address ? decodeEntities(event.address) : null,
        postalCode: event.postal_code ?? null,
        lat: event.latitude ?? null,
        lng: event.longitude ?? null,
        // `coords_precision` steht in der Zeile, aber nicht im Typ `Event`.
        precision: event.latitude == null
          ? null
          : (event as Event & { coords_precision?: string | null }).coords_precision === 'municipality' ? 'municipality' : 'exact',
        parking: null,
        notes: null,
      }
    : null;

  const travel: CompanionTravel | null = plan.arrival_status === 'skip'
    ? null
    : {
        from: plan.arrival_from,
        fromPlace: durationMin != null ? input.route?.from ?? null : null,
        mode: plan.arrival_mode,
        durationMin,
        distanceKm: durationMin != null ? input.route?.distanceKm ?? null : null,
        leaveAt: leave?.toISOString() ?? null,
        source: durationMin != null ? 'mapbox' : null,
        routeUrl: routeUrl(plan, event),
      };

  return {
    version: APP_COMPANION_VERSION,
    planId: plan.id,
    planDate: plan.plan_date,
    isToday: daysUntil === 0,
    daysUntil,
    phase,
    eventId: event?.id ?? null,
    timeline,
    venue,
    travel,
    weather: input.weather,
    nearby: input.nearby,
    group: input.group,
  };
}

// ── Wetter (Open-Meteo) ─────────────────────────────────────────────────

/** WMO-Wettercode → kurzer Text. */
export function weatherSummary(code: number): string {
  if (code === 0) return 'klar';
  if (code <= 2) return 'heiter';
  if (code === 3) return 'bedeckt';
  if (code === 45 || code === 48) return 'Nebel';
  if (code >= 51 && code <= 57) return 'Nieselregen';
  if ((code >= 61 && code <= 67) || (code >= 80 && code <= 82)) return 'Regen';
  if ((code >= 71 && code <= 77) || code === 85 || code === 86) return 'Schnee';
  if (code >= 95) return 'Gewitter';
  return 'wechselhaft';
}

/** Open-Meteo liefert bis 16 Tage voraus. */
export const WEATHER_MAX_DAYS = 15;

export interface OpenMeteoHourly {
  hourly?: {
    time?: string[];
    temperature_2m?: Array<number | null>;
    precipitation_probability?: Array<number | null>;
    precipitation?: Array<number | null>;
    weather_code?: Array<number | null>;
  };
}

/**
 * Vorhersage für die Stunde `at` aus einer Open-Meteo-Antwort mit
 * `timezone=Europe/Vienna` (Zeiten als Wiener Wandzeit, „2026-12-11T19:00").
 */
export function weatherAt(body: OpenMeteoHourly, at: Date): CompanionWeather | null {
  const h = body.hourly;
  if (!h?.time?.length) return null;
  const parts = new Intl.DateTimeFormat('sv-SE', {
    timeZone: EVENT_TZ, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', hourCycle: 'h23',
  }).format(at); // „2026-12-11 19"
  const key = `${parts.slice(0, 10)}T${parts.slice(11, 13)}:00`;
  const i = h.time.indexOf(key);
  const temp = i >= 0 ? h.temperature_2m?.[i] : null;
  if (i < 0 || temp == null) return null;
  const code = h.weather_code?.[i];
  return {
    at: at.toISOString(),
    tempC: Math.round(temp),
    precipProbability: h.precipitation_probability?.[i] ?? null,
    precipMm: h.precipitation?.[i] ?? null,
    summary: code == null ? 'unbekannt' : weatherSummary(code),
    source: 'Open-Meteo',
  };
}

// ── Anfahrt (Mapbox Directions) ─────────────────────────────────────────

export const MAPBOX_PROFILE: Record<Exclude<ArrivalMode, 'oeffis'>, string> = {
  auto: 'driving',
  fuss: 'walking',
  fahrrad: 'cycling',
};

/** Erste Route einer Mapbox-Directions-Antwort in Minuten und km. */
export function routeOf(body: { routes?: Array<{ duration?: number; distance?: number }> }): { durationMin: number; distanceKm: number } | null {
  const r = body.routes?.[0];
  if (!r || typeof r.duration !== 'number' || typeof r.distance !== 'number') return null;
  return { durationMin: Math.max(1, Math.round(r.duration / 60)), distanceKm: Math.round(r.distance / 100) / 10 };
}
