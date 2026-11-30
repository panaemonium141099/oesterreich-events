/**
 * GET /api/app/v1/places?query=<Gemeinde, PLZ oder Bezirk>[&limit=10]
 *
 * Orte für die Ortswahl der App: Name, Mittelpunkt, Bundesland. Quelle ist
 * die Gemeinde-Stammdatei (`src/lib/app-api/places.ts`); die Antwort hängt
 * nur von der Anfrage ab und darf lange gecacht werden.
 * `id=<Orts-ID>` liefert genau einen Ort (404, wenn es ihn nicht gibt).
 */
import { NextRequest, NextResponse } from 'next/server';
import { placeById, searchPlaces } from '@/lib/app-api/places';
import { SITE_COUNTRY } from '@/lib/site-country';

const CACHE = 'public, max-age=3600, s-maxage=86400';

export async function GET(request: NextRequest) {
  if (SITE_COUNTRY !== 'AT') {
    return NextResponse.json({ error: 'Orte gibt es nur für Österreich.' }, { status: 404 });
  }
  const params = request.nextUrl.searchParams;
  const id = params.get('id');
  if (id) {
    const place = placeById(id);
    return place
      ? NextResponse.json({ place }, { headers: { 'Cache-Control': CACHE } })
      : NextResponse.json({ error: 'Unbekannter Ort.' }, { status: 404 });
  }
  const query = (params.get('query') ?? '').slice(0, 80);
  if (!query.trim()) return NextResponse.json({ error: 'query fehlt' }, { status: 400 });
  const limit = Number.parseInt(params.get('limit') ?? '', 10);
  const places = searchPlaces(query, Number.isFinite(limit) ? limit : 10);
  return NextResponse.json({ places }, { headers: { 'Cache-Control': CACHE } });
}
