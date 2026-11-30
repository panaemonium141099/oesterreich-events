/**
 * GET /api/app/v1/places/reverse?lat=&lng=
 *
 * Gemeinde zur Position (nächster Gemeinde-Mittelpunkt der Stammdatei).
 * Die App zeigt den Namen und speichert, wenn überhaupt, diesen Mittelpunkt
 * statt des genauen Standorts. 404 außerhalb Österreichs.
 *
 * Die Position wird nicht gespeichert und nicht protokolliert. Damit kein
 * Zwischenspeicher genaue Standorte als URL behält, antwortet die Route mit
 * `private`.
 */
import { NextRequest, NextResponse } from 'next/server';
import { reversePlace } from '@/lib/app-api/places';
import { isPlausibleAtPosition } from '@/lib/app-api/near';
import { SITE_COUNTRY } from '@/lib/site-country';

export async function GET(request: NextRequest) {
  if (SITE_COUNTRY !== 'AT') {
    return NextResponse.json({ error: 'Orte gibt es nur für Österreich.' }, { status: 404 });
  }
  const params = request.nextUrl.searchParams;
  const lat = Number(params.get('lat'));
  const lng = Number(params.get('lng'));
  if (!params.get('lat') || !params.get('lng') || !Number.isFinite(lat) || !Number.isFinite(lng)) {
    return NextResponse.json({ error: 'lat und lng als Zahl angeben' }, { status: 400 });
  }
  const place = isPlausibleAtPosition(lat, lng) ? reversePlace(lat, lng) : null;
  if (!place) {
    return NextResponse.json({ error: 'Kein Ort in Österreich gefunden.' }, { status: 404, headers: { 'Cache-Control': 'private, no-store' } });
  }
  return NextResponse.json({ place }, { headers: { 'Cache-Control': 'private, max-age=3600' } });
}
