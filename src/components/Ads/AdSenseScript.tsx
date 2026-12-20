'use client';

/**
 * AdSenseScript — laedt adsbygoogle.js nur, wenn der Besucher Anzeigen
 * sehen darf (2026-09-19, werbefreie Accounts) und ein Mensch ist
 * (2026-12-10).
 *
 * Vorher stand das <Script> direkt im Server-Layout und lief fuer jeden.
 * Seit 09/2026 entscheidet useAdsAllowed(): anonyme Besucher sofort,
 * eingeloggte erst nach /api/me/ads, werbefreie Accounts nie. Ohne Script
 * gibt es auch keine Auto-Ads, falls die im Konto einmal aktiv sind.
 *
 * Seit 2026-12-10 laedt das Skript zusaetzlich erst nach der ersten echten
 * Nutzergeste (useHumanGesture, dieselbe Regel wie in AdSlot). Befund: Eine
 * Welle echter Chromium-Browser ueber Residential-Proxys (Kennung Chrome/154
 * Windows, 29.981 Pageviews von 29.111 IPs in 30 Tagen = 43 % aller
 * Pageviews) loeste Cloudflares Klick-Challenge 10.463-mal und lud auf jeder
 * Seite adsbygoogle.js. AdSlot hielt die Anzeigen zurueck (23 ad_request),
 * AdSense sah die Seitenaufrufe trotzdem. Eine Seitenladung ohne Geste
 * erreicht AdSense jetzt gar nicht mehr, egal woher sie kommt und ob eine
 * Sperre davor sie erkennt.
 *
 * Die Reihenfolge ist unkritisch: AdSlot legt seine Anforderung in die
 * Warteschlange window.adsbygoogle, das Skript arbeitet sie nach dem Laden ab.
 *
 * strategy="afterInteractive": das Skript laedt sofort, wenn die Komponente
 * es rendert, also direkt nach der Geste. Die Kernmetriken der Seite bleiben
 * unberuehrt, weil vor der Geste nichts laedt. Bis 2026-12-10 stand hier
 * "lazyOnload": next/script wartet dann auf requestIdleCallback ohne
 * Zeitgrenze. Gemessen auf lasstreffen.at/blog/wien-modern-2026: 26 s nach
 * der Geste war das Skript noch nicht eingefuegt, ein eigener Idle-Callback
 * kam in 8 s nicht. Die Anzeige waere in der Zeit ausgeblieben.
 *
 * Seit 2026-12-20 laedt das Skript nicht auf Seiten, die <NoAdsOnPage />
 * tragen (Eventseiten nach dem Termin, src/lib/ads/ads-page-block.ts), und
 * mit dem Skript haengt die Klickmessung ein (`ad_click`,
 * src/lib/ads/ad-click-tracker.ts). Anlass und Zahlen: MASTERPLAN §3.14,
 * Nachtrag 2026-12-20.
 */

import { useEffect } from 'react';
import Script from 'next/script';
import { installAdClickTracker } from '@/lib/ads/ad-click-tracker';
import { useAdsAllowed } from '@/lib/ads/ads-allowed';
import { useAdsBlockedOnPage } from '@/lib/ads/ads-page-block';
import { useHumanGesture } from '@/lib/ads/human-gesture';

const CLIENT_ID = process.env.NEXT_PUBLIC_ADSENSE_CLIENT_ID;
const ADS_ENABLED = process.env.NEXT_PUBLIC_ADS_ENABLED === 'true';

export function AdSenseScript() {
  const allowed = useAdsAllowed();
  const human = useHumanGesture(ADS_ENABLED && !!CLIENT_ID);
  const blocked = useAdsBlockedOnPage();
  const load = ADS_ENABLED && !!CLIENT_ID && allowed === true && human && !blocked;

  useEffect(() => {
    if (!load) return;
    return installAdClickTracker();
  }, [load]);

  if (!load) return null;

  return (
    <Script
      id="adsense"
      strategy="afterInteractive"
      async
      crossOrigin="anonymous"
      src={`https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=${CLIENT_ID}`}
    />
  );
}
