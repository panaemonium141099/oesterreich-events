/**
 * Abruf des Künstlerregisters bei Wikidata (fn-34). Regeln und Abfrage:
 * src/lib/artists/title-discovery.ts.
 *
 * Eine Abfrage an den Wikidata Query Service beantwortet 50 Namen samt
 * Typprüfung. Die Action API (`wbsearchentities`) bräuchte zwei Abrufe je
 * Name und lässt ohne Anmeldung nur 10 Abrufe je Minute zu, mit
 * User-Agent-Kennung 200 (Wikimedia APIs/Rate limits, Stand 08.11.2026).
 * Wikimedia verlangt einen User-Agent mit Kontakt; wie die Scraper nennt der
 * Abruf den Betreiber und seine Quellenseite. Ein Abruf zur Zeit, Pause
 * dazwischen, bei 429 und 5xx so lange warten, wie `Retry-After` sagt.
 * Daten: Wikidata, CC0.
 */

import { buildRegisterQuery, parseRegisterResult, searchVariants, type Candidate, type RegisterMatch } from './title-discovery';

export const WIKIDATA_SPARQL_URL = 'https://query.wikidata.org/sparql';
const USER_AGENT = 'lasstreffen-kuenstlerregister/1.0 (https://lasstreffen.at/quellen) bot';
/** Namen je Abfrage (je Name bis zu zwei Schreibweisen in zwei Sprachen). */
export const REGISTER_BATCH = 50;
const PAUSE_MS = 1500;
const RETRIES = 4;
const DEFAULT_WAIT_S = 10;
const MAX_WAIT_S = 120;

export interface RegisterLookupOptions {
  /** Ersetzt den User-Agent (lokale Probeläufe). */
  userAgent?: string;
  fetchImpl?: typeof fetch;
  sleep?: (ms: number) => Promise<void>;
  log?: (msg: string) => void;
}

/** Wartezeit aus `Retry-After` (Sekunden), begrenzt; ohne Angabe der Standard. */
export function retryAfterSeconds(header: string | null): number {
  const n = Number(header);
  if (!header || !Number.isFinite(n) || n <= 0) return DEFAULT_WAIT_S;
  return Math.min(Math.ceil(n), MAX_WAIT_S);
}

async function runQuery(query: string, opts: Required<Pick<RegisterLookupOptions, 'fetchImpl' | 'sleep' | 'log'>> & { userAgent: string }): Promise<RegisterMatch[]> {
  for (let attempt = 0; ; attempt++) {
    const res = await opts.fetchImpl(WIKIDATA_SPARQL_URL, {
      method: 'POST',
      headers: {
        'User-Agent': opts.userAgent,
        Accept: 'application/sparql-results+json',
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      body: `query=${encodeURIComponent(query)}`,
    });
    if (res.ok) return parseRegisterResult(await res.json());
    if ((res.status !== 429 && res.status < 500) || attempt >= RETRIES) {
      throw new Error(`Wikidata Query Service: HTTP ${res.status}`);
    }
    const wait = retryAfterSeconds(res.headers.get('retry-after'));
    opts.log(`Wikidata Query Service: HTTP ${res.status}, Versuch ${attempt + 2} von ${RETRIES + 1} in ${wait} s`);
    await opts.sleep(wait * 1000);
  }
}

/**
 * Schlägt die Kandidaten im Register nach. Liefert alle Treffer; wer keinen
 * hat, fehlt in der Liste. Wirft, wenn das Register nicht antwortet: der
 * Aufrufer darf einen Ausfall nicht für „kein Eintrag“ halten.
 */
export async function lookupRegister(candidates: readonly Candidate[], options: RegisterLookupOptions = {}): Promise<RegisterMatch[]> {
  const opts = {
    userAgent: options.userAgent ?? USER_AGENT,
    fetchImpl: options.fetchImpl ?? fetch,
    sleep: options.sleep ?? ((ms: number) => new Promise<void>(resolve => setTimeout(resolve, ms))),
    log: options.log ?? (() => {}),
  };
  const matches: RegisterMatch[] = [];
  for (let i = 0; i < candidates.length; i += REGISTER_BATCH) {
    if (i > 0) await opts.sleep(PAUSE_MS);
    const names = [...new Set(candidates.slice(i, i + REGISTER_BATCH).flatMap(c => searchVariants(c)))];
    matches.push(...await runQuery(buildRegisterQuery(names), opts));
  }
  return matches;
}
