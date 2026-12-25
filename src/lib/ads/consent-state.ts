'use client';

/**
 * Stand der Einwilligung, nur für die eigene Messung („leer" nach einem Nein
 * ist etwas anderes als „leer" nach einem Ja). Über die Einwilligung selbst
 * entscheidet Googles zertifizierte Meldung; dieses Modul steuert nichts.
 */

export type ConsentState = 'ja' | 'nein' | 'offen' | 'entfaellt' | 'unbekannt';

interface TcData {
  gdprApplies?: boolean;
  eventStatus?: string;
  purpose?: { consents?: Record<string, boolean> };
}
type TcfApi = (cmd: string, version: number, cb: (data: TcData | null, ok: boolean) => void) => void;

export function consentFromTcData(data: TcData | null, ok: boolean): ConsentState {
  if (!ok || !data) return 'unbekannt';
  if (data.gdprApplies === false) return 'entfaellt';
  if (data.eventStatus === 'cmpuishown') return 'offen';
  return data.purpose?.consents?.['1'] === true ? 'ja' : 'nein';
}

export function readConsentState(): ConsentState {
  let state: ConsentState = 'unbekannt';
  try {
    const api = (window as unknown as { __tcfapi?: TcfApi }).__tcfapi;
    api?.('getTCData', 2, (data, ok) => {
      state = consentFromTcData(data, ok);
    });
  } catch {
    /* ohne CMP bleibt es unbekannt */
  }
  return state;
}
