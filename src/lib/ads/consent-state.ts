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
  listenerId?: number;
  purpose?: { consents?: Record<string, boolean> };
}
type TcfApi = (cmd: string, version: number, cb: (data: TcData | null, ok: boolean) => void, param?: unknown) => void;

/** Erst in diesen Zuständen steht eine Entscheidung fest, neu oder von früher. */
const DECIDED: ReadonlySet<string> = new Set(['tcloaded', 'useractioncomplete']);

export function consentFromTcData(data: TcData | null, ok: boolean): ConsentState {
  if (!ok || !data) return 'unbekannt';
  if (data.gdprApplies === false) return 'entfaellt';
  if (data.eventStatus === 'cmpuishown') return 'offen';
  if (!DECIDED.has(data.eventStatus ?? '')) return 'unbekannt';
  return data.purpose?.consents?.['1'] === true ? 'ja' : 'nein';
}

/**
 * Über `addEventListener`, nicht `getTCData`: Googles Meldung beantwortet den
 * alten Befehl auch nach einer Zustimmung nur mit `null, false` (geprüft am
 * 28.12.2026, bis dahin stand jede Messung auf „unbekannt"). Sie antwortet
 * sofort; der Listener wird nach der ersten Antwort wieder abgemeldet.
 */
export function readConsentState(): ConsentState {
  let state: ConsentState = 'unbekannt';
  try {
    const api = (window as unknown as { __tcfapi?: TcfApi }).__tcfapi;
    let answered = false;
    api?.('addEventListener', 2, (data, ok) => {
      if (answered) return;
      answered = true;
      state = consentFromTcData(data, ok);
      if (data?.listenerId !== undefined) api('removeEventListener', 2, () => {}, data.listenerId);
    });
  } catch {
    /* ohne CMP bleibt es unbekannt */
  }
  return state;
}
