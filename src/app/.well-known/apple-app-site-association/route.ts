/**
 * GET /.well-known/apple-app-site-association — iOS-Universal-Links
 * (Übergabe 5.4). Inhalt aus `APP_IOS_TEAM_ID`; ohne Wert 404. Apple holt
 * die Datei ohne Endung, verlangt aber JSON und keine Weiterleitung.
 */
import { appleAppSiteAssociation } from '@/lib/app-api/app-links';

export const dynamic = 'force-dynamic';

export function GET() {
  const body = appleAppSiteAssociation(process.env.APP_IOS_TEAM_ID);
  if (!body) return new Response('Not found', { status: 404, headers: { 'Cache-Control': 'no-store' } });
  return Response.json(body, { headers: { 'Cache-Control': 'public, max-age=3600' } });
}
