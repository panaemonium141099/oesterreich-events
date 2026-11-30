/**
 * GET /api/app/v1/feed[?lat=&lng=&radiusKm=] — Startseite der App mit Ort
 * und Person: eine geordnete Liste von Abschnitten, deren Auswahl,
 * Reihenfolge und Umfang der Server bestimmt (`src/lib/app-api/feed.ts`).
 *
 * Ort: `lat`/`lng` der Anfrage, sonst der Heimatort aus
 * `/me/preferences`, sonst ganz Österreich. Angemeldet
 * (`Authorization: Bearer …`) und mit eingeschalteter Personalisierung
 * kommt „Für dich" dazu, und jede Karte nennt in `reason` den Grund.
 * Ohne Anmeldung dieselbe Antwort, nur aus Ort und Beliebtheit.
 *
 * Datenquelle ist der Karten-Snapshot (wie Karte und Entdecken, stündlich
 * neu); nur die gezeigten Karten holen Details. Angemeldete Antworten
 * werden nicht gecacht, damit Feedback sofort wirkt.
 */
import { NextRequest, NextResponse } from 'next/server';
import { appCardContext } from '@/lib/app-api/card-context';
import { APP_FEED_VERSION, planFeed, type FeedReason, type FeedSignals } from '@/lib/app-api/feed';
import { loadFeedSignals } from '@/lib/app-api/feed-signals';
import { toAppEventCard, type AppEventCard } from '@/lib/app-api/landing';
import { nearConfig, pointPrecision, type LocationPrecision, type NearScope } from '@/lib/app-api/near';
import { bundeslandAt, parseNearRequest } from '@/lib/app-api/near-events';
import { reversePlace } from '@/lib/app-api/places';
import { PREFERENCES_COLUMNS, preferencesFromRow, type PreferencesRow } from '@/lib/app-api/preferences';
import { hydratePoints, loadSnapshot } from '@/lib/app-api/snapshot';
import { categoryLabel } from '@/lib/i18n/category-labels';
import { createServerSupabaseClient } from '@/lib/supabase/server';
import { viennaToday } from '@/lib/utils/event-time';

export const dynamic = 'force-dynamic';

export interface AppFeedCard extends AppEventCard {
  distanceKm: number | null;
  locationPrecision: LocationPrecision;
  reason: FeedReason;
}

export interface AppFeed {
  version: typeof APP_FEED_VERSION;
  today: string;
  /** Ort, um den der Feed rechnet; null = ganz Österreich. */
  place: { name: string | null; placeId: string | null; source: 'query' | 'home' } | null;
  /** „Für dich" und Begründungen aus Signalen sind aktiv. */
  personalized: boolean;
  sections: Array<{ id: string; title: string; scope: NearScope; events: AppFeedCard[] }>;
}

export async function GET(request: NextRequest) {
  const config = nearConfig();
  const params = request.nextUrl.searchParams;
  const parsed = parseNearRequest(params, config);
  if ('error' in parsed) {
    return NextResponse.json({ error: parsed.error }, { status: 400, headers: { 'Cache-Control': 'no-store' } });
  }

  const supabase = await createServerSupabaseClient();
  const { data: { user } } = await supabase.auth.getUser();
  const today = viennaToday();

  let prefs = preferencesFromRow(null, config);
  if (user) {
    const { data, error } = await supabase
      .from('user_preferences')
      .select(PREFERENCES_COLUMNS)
      .eq('user_id', user.id)
      .maybeSingle();
    if (error) console.error('[app-api] feed preferences:', error.message);
    prefs = preferencesFromRow((data as PreferencesRow | null) ?? null, config);
  }

  let place: AppFeed['place'] = null;
  let position: { lat: number; lng: number } | null = null;
  let radiusKm = prefs.radiusKm;
  if (parsed.near) {
    position = { lat: parsed.near.lat, lng: parsed.near.lng };
    if (params.has('radiusKm')) radiusKm = parsed.near.radiusKm;
    const here = reversePlace(position.lat, position.lng);
    place = { name: here?.name ?? null, placeId: here?.id ?? null, source: 'query' };
  } else if (prefs.home) {
    position = { lat: prefs.home.lat, lng: prefs.home.lng };
    place = { name: prefs.home.name, placeId: prefs.home.placeId, source: 'home' };
  }

  try {
    const signalsPromise: Promise<FeedSignals | null> =
      user && prefs.personalized ? loadFeedSignals(supabase, user.id, prefs.interests) : Promise.resolve(null);
    const [{ payload, stale }, signals, ctx] = await Promise.all([loadSnapshot(), signalsPromise, appCardContext()]);

    const sections = planFeed({
      payload,
      today,
      position,
      radiusKm,
      homeBundesland: position ? bundeslandAt(position.lat, position.lng) : null,
      config,
      signals,
      categoryLabel: c => categoryLabel(key => ctx.t(`Categories.${key}`), c),
    });

    const indices = [...new Set(sections.flatMap(s => s.items.map(it => it.index)))];
    const hydrated = new Map((await hydratePoints(payload, indices)).map(h => [h.index, h.event]));

    const body: AppFeed = {
      version: APP_FEED_VERSION,
      today,
      place,
      personalized: signals != null,
      sections: sections
        .map(s => ({
          id: s.id,
          title: s.title,
          scope: s.scope,
          events: s.items.flatMap(it => {
            const event = hydrated.get(it.index);
            if (!event) return [];
            return [{
              ...toAppEventCard(event, ctx),
              distanceKm: it.distanceKm,
              locationPrecision: pointPrecision(payload, it.index),
              reason: it.reason,
            }];
          }),
        }))
        .filter(s => s.events.length > 0),
    };

    const cache = user
      ? 'private, no-store'
      : stale
        ? 'no-store'
        : 'public, max-age=60, s-maxage=300, stale-while-revalidate=900';
    return NextResponse.json(body, { headers: { 'Cache-Control': cache } });
  } catch (err) {
    console.error('[app-api] feed:', err instanceof Error ? err.message : err);
    return NextResponse.json(
      { error: 'Die Startseite ist gerade nicht verfügbar.' },
      { status: 503, headers: { 'Retry-After': '60', 'Cache-Control': 'no-store' } },
    );
  }
}
