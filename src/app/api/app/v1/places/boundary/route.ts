/**
 * GET /api/app/v1/places/boundary?id=<Orts-ID aus /places>
 *
 * Grenze einer Gemeinde (`g:<gkz>`) oder eines Bezirks (`b:…`) als
 * GeoJSON-Fläche mit Rahmen: die Karte der App umrandet damit den gewählten
 * Ort und zeigt nur Events innerhalb. Quelle und Regeln in
 * `src/lib/app-api/place-boundary.ts`. Die Antwort hängt nur von der ID ab
 * und darf lange gecacht werden.
 */
import { NextRequest, NextResponse } from 'next/server';
import { placeBoundary } from '@/lib/app-api/place-boundary';
import { placeById } from '@/lib/app-api/places';
import { SITE_COUNTRY } from '@/lib/site-country';

const CACHE = 'public, max-age=86400, s-maxage=604800';

export async function GET(request: NextRequest) {
  if (SITE_COUNTRY !== 'AT') {
    return NextResponse.json({ error: 'Ortsgrenzen gibt es nur für Österreich.' }, { status: 404 });
  }
  const id = request.nextUrl.searchParams.get('id');
  if (!id) return NextResponse.json({ error: 'id fehlt' }, { status: 400 });
  if (!placeById(id)) return NextResponse.json({ error: 'Unbekannter Ort.' }, { status: 404 });
  const boundary = placeBoundary(id);
  if (!boundary) return NextResponse.json({ error: 'Zu diesem Ort gibt es keine Grenze.' }, { status: 404 });
  return NextResponse.json({ boundary }, { headers: { 'Cache-Control': CACHE } });
}
