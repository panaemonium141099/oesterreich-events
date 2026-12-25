/**
 * GET /api/werbefrei?code=…: macht dieses Gerät werbefrei (Freunde, eigene
 * Zweitgeräte). Den Link erzeugt /admin/werbung, er gilt sieben Tage und
 * danach höchstens noch auf Geräten, die ihn schon geöffnet haben.
 */

import { NextRequest, NextResponse } from 'next/server';
import {
  createDevicePass, DEVICE_COOKIE, deviceCookieOptions, isValidDeviceLinkCode,
} from '@/lib/ads/server/device-pass';

export const dynamic = 'force-dynamic';

function page(title: string, text: string, status: number): NextResponse {
  const html = `<!doctype html><html lang="de"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex">
<title>${title}</title></head>
<body style="font-family:system-ui,sans-serif;max-width:32rem;margin:20vh auto;padding:0 1.5rem;line-height:1.5">
<h1 style="font-size:1.5rem">${title}</h1><p>${text}</p><p><a href="/">Zur Startseite</a></p></body></html>`;
  return new NextResponse(html, {
    status,
    headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'private, no-store', 'X-Robots-Tag': 'noindex' },
  });
}

export async function GET(request: NextRequest) {
  const pass = isValidDeviceLinkCode(request.nextUrl.searchParams.get('code')) ? createDevicePass() : null;
  if (!pass) {
    return page('Link abgelaufen', 'Dieser Link gilt nicht mehr. Bitte lass dir einen neuen schicken.', 410);
  }
  const res = page('Dieses Gerät ist jetzt werbefrei', 'In diesem Browser erscheinen keine Anzeigen mehr, auch ohne Anmeldung.', 200);
  res.cookies.set(DEVICE_COOKIE, pass, deviceCookieOptions());
  return res;
}
