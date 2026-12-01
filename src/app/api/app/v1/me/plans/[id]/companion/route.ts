/**
 * GET /api/app/v1/me/plans/[id]/companion — Plan-Begleiter, Stufe 2
 * (Übergabe 6): Phase, Ablauf, Ort, Anfahrt, Wetter, Events in der Nähe
 * und die Gruppe zum Plan. Vertrag in docs/app-api-launch.md.
 *
 * Eigene Route neben dem Plan, weil sie fremde Dienste fragt (Open-Meteo,
 * Mapbox Directions): fällt einer aus, fehlt nur sein Teil (null bzw. []),
 * der Plan selbst bleibt schnell. Antworten der Dienste liegen im
 * Fetch-Cache (Wetter 30 min, Route 1 Tag).
 *
 * Im Namen des Nutzers (RLS, `getPlan`), mit Bearer; nie im Cache.
 */
import { NextResponse } from 'next/server';
import { createTranslator } from 'next-intl';
import {
  buildCompanion,
  companionStart,
  MAPBOX_PROFILE,
  routeOf,
  WEATHER_MAX_DAYS,
  weatherAt,
  type CompanionGroup,
  type CompanionNearby,
  type CompanionWeather,
  type OpenMeteoHourly,
} from '@/lib/app-api/companion';
import { toAppEventCard, type AppTranslate } from '@/lib/app-api/landing';
import { distancesFrom, filterPoints, pointPrecision, roundKm, sortPoints } from '@/lib/app-api/near';
import { arrivalPlace } from '@/lib/app-api/places';
import { hydratePoints, loadSnapshot, shortIdOf } from '@/lib/app-api/snapshot';
import { bboxAround } from '@/lib/gemeinden/data';
import { loadMessages } from '@/i18n/messages';
import { getPlan } from '@/lib/plans/loaders';
import { getSite, SITE_ORIGIN } from '@/lib/site';
import { createServerSupabaseClient } from '@/lib/supabase/server';
import { hasKnownStartTime, viennaDayDiff, viennaDayStart, viennaToday } from '@/lib/utils/event-time';
import type { Event } from '@/types/events';
import type { PlanWithEvents } from '@/types/plans';

export const dynamic = 'force-dynamic';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const PRIVATE = { 'Cache-Control': 'private, no-store' };
const FETCH_TIMEOUT_MS = 5_000;
/** Events in der Nähe: am Plantag, höchstens so weit vom Ort. */
const NEARBY_KM = 5;
const NEARBY_MAX = 6;
const MAX_MEMBERS = 30;

function withTimeout(ms: number): AbortSignal {
  return AbortSignal.timeout(ms);
}

/** Event des Ablaufs: frühestes mit echter Uhrzeit am Plantag, sonst das erste. */
function companionEvent(plan: PlanWithEvents): Event | null {
  const timed = plan.events
    .filter(e => hasKnownStartTime(e) && companionStart(e, plan.plan_date))
    .sort((a, b) => Date.parse(a.start_date) - Date.parse(b.start_date));
  return timed[0] ?? plan.events[0] ?? null;
}

async function loadWeather(event: Event | null, planDate: string, now: Date): Promise<CompanionWeather | null> {
  if (event?.latitude == null || event.longitude == null) return null;
  const days = viennaDayDiff(viennaToday(now), planDate);
  if (days < 0 || days > WEATHER_MAX_DAYS) return null;
  const at = companionStart(event, planDate) ?? new Date(viennaDayStart(planDate).getTime() + 19 * 3_600_000);
  const url = new URL('https://api.open-meteo.com/v1/forecast');
  url.searchParams.set('latitude', event.latitude.toFixed(3));
  url.searchParams.set('longitude', event.longitude.toFixed(3));
  url.searchParams.set('hourly', 'temperature_2m,precipitation_probability,precipitation,weather_code');
  url.searchParams.set('timezone', 'Europe/Vienna');
  url.searchParams.set('start_date', planDate);
  url.searchParams.set('end_date', planDate);
  try {
    const res = await fetch(url, { signal: withTimeout(FETCH_TIMEOUT_MS), next: { revalidate: 1800 } });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return weatherAt((await res.json()) as OpenMeteoHourly, at);
  } catch (err) {
    console.error('[app-api] companion Wetter:', (err as Error).message);
    return null;
  }
}

/**
 * Fahrzeit vom Startort zum Ort. Der Startort ist Freitext; er zählt nur,
 * wenn er eine Gemeinde aus `/places` trifft (deren Mittelpunkt). Öffis
 * rechnet keiner: dafür bleibt der ÖBB-Link.
 */
async function loadRoute(plan: PlanWithEvents, event: Event | null) {
  const mode = plan.arrival_mode;
  if (!mode || mode === 'oeffis' || plan.arrival_status === 'skip') return null;
  if (!plan.arrival_from?.trim() || event?.latitude == null || event.longitude == null) return null;
  const token = process.env.NEXT_PUBLIC_MAPBOX_TOKEN;
  if (!token) return null;
  const from = arrivalPlace(plan.arrival_from);
  if (!from) return null;
  const coords = `${from.lng.toFixed(5)},${from.lat.toFixed(5)};${event.longitude.toFixed(5)},${event.latitude.toFixed(5)}`;
  const url = `https://api.mapbox.com/directions/v5/mapbox/${MAPBOX_PROFILE[mode]}/${coords}?overview=false&access_token=${token}`;
  try {
    const res = await fetch(url, {
      signal: withTimeout(FETCH_TIMEOUT_MS),
      next: { revalidate: 86_400 },
      // Öffentliche Tokens sind auf die eigene Seite beschränkt.
      headers: { Referer: `${SITE_ORIGIN}/` },
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const route = routeOf(await res.json());
    return route ? { ...route, from: { id: from.id, label: from.label } } : null;
  } catch (err) {
    console.error('[app-api] companion Route:', (err as Error).message);
    return null;
  }
}

async function loadNearby(plan: PlanWithEvents, event: Event | null): Promise<CompanionNearby[]> {
  if (event?.latitude == null || event.longitude == null) return [];
  try {
    const { payload } = await loadSnapshot();
    const b = bboxAround(event.latitude, event.longitude, NEARBY_KM);
    const exclude = new Set(plan.events.map(e => shortIdOf(e.id)));
    const idx = filterPoints(payload, {
      dateFrom: plan.plan_date,
      dateTo: plan.plan_date,
      bbox: [b.minLat, b.minLng, b.maxLat, b.maxLng],
      excludeIds: exclude,
    });
    const dist = distancesFrom(payload, event.latitude, event.longitude);
    const picked = sortPoints(payload, idx.filter(i => dist[i] <= NEARBY_KM), 'distance', dist).slice(0, NEARBY_MAX);
    if (picked.length === 0) return [];
    const messages = await loadMessages('de', getSite());
    const t = createTranslator({ locale: 'de', messages }) as unknown as AppTranslate;
    const ctx = { t, locale: 'de' as const, origin: SITE_ORIGIN, mapboxToken: null };
    const hydrated = await hydratePoints(payload, picked);
    return hydrated.map(({ index, event: e }) => ({
      ...toAppEventCard(e, ctx),
      distanceKm: roundKm(dist[index]),
      locationPrecision: pointPrecision(payload, index),
    }));
  } catch (err) {
    console.error('[app-api] companion Nähe:', (err as Error).message);
    return [];
  }
}

type Supabase = Awaited<ReturnType<typeof createServerSupabaseClient>>;

/** Gruppe zum Plan: eine Gruppe des Nutzers, die an einem Event des Plans hängt. */
async function loadGroup(supabase: Supabase, userId: string, plan: PlanWithEvents): Promise<CompanionGroup | null> {
  const eventIds = plan.events.map(e => e.id).slice(0, 100);
  if (eventIds.length === 0) return null;
  try {
    const { data: groups, error } = await supabase
      .from('groups')
      .select('id, name, linked_event_id')
      .in('linked_event_id', eventIds)
      .limit(100);
    if (error) throw new Error(error.message);
    const ids = (groups ?? []).map(g => g.id as string);
    if (ids.length === 0) return null;
    const { data: mine, error: mineError } = await supabase
      .from('group_members')
      .select('group_id')
      .eq('user_id', userId)
      .in('group_id', ids);
    if (mineError) throw new Error(mineError.message);
    const myIds = new Set((mine ?? []).map(m => m.group_id as string));
    // Reihenfolge der Events im Plan entscheidet, welche Gruppe es wird.
    const group = eventIds
      .map(eid => (groups ?? []).find(g => g.linked_event_id === eid && myIds.has(g.id as string)))
      .find(Boolean);
    if (!group) return null;
    const { data: rows, error: membersError } = await supabase
      .from('group_members')
      .select('user_id, rsvp, profile:profiles(id, first_name, avatar_url)')
      .eq('group_id', group.id)
      .limit(MAX_MEMBERS);
    if (membersError) throw new Error(membersError.message);
    type Row = { user_id: string; rsvp: string | null; profile: { first_name: string | null; avatar_url: string | null } | Array<{ first_name: string | null; avatar_url: string | null }> | null };
    const members = ((rows ?? []) as unknown as Row[]).map(r => {
      const p = Array.isArray(r.profile) ? r.profile[0] : r.profile;
      return {
        id: r.user_id,
        firstName: p?.first_name?.trim() || null,
        avatarUrl: p?.avatar_url?.trim() || null,
        rsvp: r.rsvp ?? null,
      };
    });
    return {
      id: group.id as string,
      name: (group.name as string | null)?.trim() || 'Gruppe',
      accepted: members.filter(m => m.rsvp === 'accepted').length,
      members,
    };
  } catch (err) {
    console.error('[app-api] companion Gruppe:', (err as Error).message);
    return null;
  }
}

export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!UUID.test(id)) {
    return NextResponse.json({ error: 'Ungültige Plan-ID.' }, { status: 400, headers: PRIVATE });
  }
  const supabase = await createServerSupabaseClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) {
    return NextResponse.json({ error: 'Bitte melde dich an.' }, { status: 401, headers: PRIVATE });
  }
  const plan = await getPlan(id);
  if (!plan) {
    return NextResponse.json({ error: 'Diesen Plan gibt es nicht (mehr).' }, { status: 404, headers: PRIVATE });
  }

  const now = new Date();
  const event = companionEvent(plan);
  const [route, weather, nearby, group] = await Promise.all([
    loadRoute(plan, event),
    loadWeather(event, plan.plan_date, now),
    loadNearby(plan, event),
    loadGroup(supabase, user.id, plan),
  ]);

  return NextResponse.json(
    buildCompanion({ plan, event, now, route, weather, nearby, group }),
    { headers: PRIVATE },
  );
}
