/**
 * GET /.well-known/assetlinks.json — Android-App-Links (Übergabe 5.4).
 * Inhalt aus `APP_ANDROID_CERT_SHA256`; ohne Wert 404. Regeln in
 * `src/lib/app-api/app-links.ts`.
 */
import { androidFingerprints, assetLinks } from '@/lib/app-api/app-links';

export const dynamic = 'force-dynamic';

export function GET() {
  const body = assetLinks(androidFingerprints(process.env.APP_ANDROID_CERT_SHA256));
  if (!body) return new Response('Not found', { status: 404, headers: { 'Cache-Control': 'no-store' } });
  return Response.json(body, { headers: { 'Cache-Control': 'public, max-age=3600' } });
}
