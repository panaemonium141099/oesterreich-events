'use client';

/**
 * NoAdsOnPage — Marke „diese Seite traegt keine Anzeigen“ (2026-12-20).
 *
 * Unsichtbar. Solange die Komponente eingehaengt ist, laedt AdSenseScript
 * adsbygoogle.js nicht (src/lib/ads/ads-page-block.ts). Das leere Element
 * steht schon im HTML des Servers und gilt damit auch, bevor der Seiteninhalt
 * hydriert ist.
 */

import { useEffect } from 'react';
import { blockAdsOnPage, NO_ADS_ATTR } from '@/lib/ads/ads-page-block';

export function NoAdsOnPage() {
  useEffect(() => blockAdsOnPage(), []);
  return <span hidden {...{ [NO_ADS_ATTR]: '' }} />;
}
