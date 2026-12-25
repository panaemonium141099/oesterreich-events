/**
 * GET /api/map/area?bezirk=<events.district>[&bundesland=<id,id>]
 * GET /api/map/area?gemeinde=<Name>&bundesland=<id>[&plz=<PLZ>]
 *
 * Fläche eines Kartenfilters für die Umrandung auf /map. Hängt nur von den
 * Parametern ab und darf lange gecacht werden.
 */
import { NextRequest, NextResponse } from 'next/server';
import { districtPolygons, gemeindePolygons } from '@/lib/map/area-place';
import { SITE_COUNTRY } from '@/lib/site-country';

const CACHE = 'public, max-age=86400, s-maxage=604800';

export async function GET(request: NextRequest) {
  const q = request.nextUrl.searchParams;
  const bezirk = q.get('bezirk');
  const gemeinde = q.get('gemeinde');
  const laender = (q.get('bundesland') ?? '').split(',').filter(Boolean);
  if (!bezirk && !(gemeinde && laender[0])) {
    return NextResponse.json({ error: 'bezirk oder gemeinde und bundesland fehlt' }, { status: 400 });
  }
  const polygons = SITE_COUNTRY !== 'AT' ? null
    : bezirk ? districtPolygons(bezirk, laender)
    : gemeindePolygons(gemeinde!, laender[0], q.get('plz'));
  if (!polygons) return NextResponse.json({ error: 'Zu diesem Ort gibt es keine Grenze.' }, { status: 404, headers: { 'Cache-Control': 'public, max-age=3600' } });
  return NextResponse.json({ polygons }, { headers: { 'Cache-Control': CACHE } });
}
