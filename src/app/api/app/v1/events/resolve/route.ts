/**
 * GET /api/app/v1/events/resolve?path=/events/{plz-ort}/{datum}/{slug}
 * → 200 { id, path } | 400 | 404
 *
 * Ein geteilter Event-Link der Website trägt keine Kennung; die App fragt
 * hier nach der UUID und öffnet dann `GET /events/{id}`. Dieselbe Auflösung
 * wie die Detailseite (`parseSlugArray` + `resolveEvent`, alle drei
 * Adressformen), eine Dublette liefert ihren Primary, zurückgehaltene Events
 * (`needs_review`, `suppressed`) und Events anderer Länder gibt es nicht.
 * `path` ist die heutige Adresse des Events auf der Website (zum Teilen).
 */
import { NextResponse } from 'next/server';
import { eventPathSegments } from '@/lib/app-api/event-resolve';
import { parseSlugArray, resolveDuplicatePrimary, resolveEvent } from '@/lib/events/event-detail-loaders';
import { buildEventUrlV2 } from '@/lib/utils/slugify';

export async function GET(request: Request) {
  const segments = eventPathSegments(new URL(request.url).searchParams.get('path'));
  if (!segments) {
    return NextResponse.json({ error: 'Keine Event-Adresse.' }, { status: 400 });
  }

  try {
    let event = await resolveEvent(parseSlugArray(segments));
    if (event?.publish_status === 'duplicate') event = await resolveDuplicatePrimary(event);
    if (!event || event.publish_status === 'needs_review' || event.publish_status === 'suppressed') {
      return NextResponse.json(
        { error: 'Dieses Event gibt es nicht (mehr).' },
        { status: 404, headers: { 'Cache-Control': 'public, max-age=60' } },
      );
    }
    return NextResponse.json(
      { id: event.id, path: buildEventUrlV2(event) },
      { headers: { 'Cache-Control': 'public, max-age=300, s-maxage=600, stale-while-revalidate=3600' } },
    );
  } catch (err) {
    console.error('[app-api] events/resolve:', err instanceof Error ? err.message : err);
    return NextResponse.json(
      { error: 'Das Event ist gerade nicht verfügbar.' },
      { status: 503, headers: { 'Retry-After': '30', 'Cache-Control': 'no-store' } },
    );
  }
}
