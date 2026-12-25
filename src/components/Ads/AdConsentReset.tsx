'use client';

/**
 * Widerruf der Werbe-Einwilligung auf der Datenschutzseite, ohne dort ein
 * Google-Skript zu laden: löscht die Cookies, die Googles Meldung und AdSense
 * auf unserer eigenen Domain abgelegt haben. Vor der nächsten Anzeige fragt
 * Google dadurch neu. Cookies auf Google-Domains verwaltet nur der Browser.
 */

import { useState } from 'react';
import { adsBuiltIn } from '@/lib/ads/ad-units';

/** FC…: Einwilligungsmeldung (Funding Choices). __g…, __eoi: AdSense. */
const CONSENT_COOKIES = ['FCCDCF', 'FCNEC', 'FCOEC', '__gads', '__gpi', '__gpi_optout', '__eoi'];

export function clearAdConsent(doc: Pick<Document, 'cookie'>, hostname: string): void {
  const base = hostname.replace(/^www\./, '');
  for (const name of CONSENT_COOKIES) {
    for (const domain of ['', `; domain=${hostname}`, `; domain=.${base}`]) {
      doc.cookie = `${name}=; path=/; expires=Thu, 01 Jan 1970 00:00:00 GMT${domain}`;
    }
  }
}

export function AdConsentReset() {
  const [done, setDone] = useState(false);
  if (!adsBuiltIn()) return null;
  return (
    <p className="mt-3">
      <button
        type="button"
        className="rounded-lg bg-white/10 px-4 py-2 text-sm text-white hover:bg-white/20"
        onClick={() => {
          clearAdConsent(document, window.location.hostname);
          setDone(true);
        }}
      >
        Werbe-Einwilligung widerrufen
      </button>
      {done && <span role="status" className="ml-3">Widerrufen. Vor der nächsten Anzeige werden Sie neu gefragt.</span>}
    </p>
  );
}
