/**
 * Leseabfragen für Seiten, die Next eine Stunde lang ausliefert (ISR).
 *
 * Ein Datenbankfehler ist nie „keine Events“: am 25.12.2026 lief die Abfrage
 * von /niederoesterreich kurz nach einem Deploy in einen Fehler, die Seite
 * stand danach eine Stunde lang mit 0 Events da (Gemeinde-Seiten setzen sich
 * in dem Fall sogar auf noindex). Deshalb wiederholen und sonst werfen: ein
 * geworfener Render wird nicht gespeichert, Next behält die letzte gute Seite.
 */

/** Pausen vor dem 2. und 3. Versuch: ein Besucher wartet mit. */
export const PAGE_READ_DELAYS_MS: readonly number[] = [400, 800];

/**
 * Schickt eine Wiederholung wirklich ab. React legt gleiche GET-Abrufe eines
 * Renders zusammen: eine Wiederholung bekam bis 25.12.2026 nur die Antwort des
 * ersten Versuchs zurück, auf der Startseite standen drei Versuche im Log und
 * einer in der Datenbank. Ein eigenes Signal nimmt den Abruf davon aus.
 */
export function unmemoized<T>(query: T): T {
  const q = query as { abortSignal?: (signal: AbortSignal) => T };
  return typeof q.abortSignal === 'function' ? q.abortSignal(new AbortController().signal) : query;
}

interface WithError {
  error: { message: string } | null;
}

/** `run` baut die Abfrage je Versuch neu. Wirft, wenn auch der letzte Versuch scheitert. */
export async function readForPage<T extends WithError>(
  label: string,
  run: () => PromiseLike<T>,
  delaysMs: readonly number[] = PAGE_READ_DELAYS_MS,
): Promise<T> {
  for (let attempt = 0; ; attempt++) {
    const res = await (attempt === 0 ? run() : unmemoized(run()));
    if (!res.error) return res;
    console.error(`[page-read] ${label} Versuch ${attempt + 1}: ${res.error.message}`);
    if (attempt >= delaysMs.length) throw new Error(`[page-read] ${label}: ${res.error.message}`);
    await new Promise((resolve) => setTimeout(resolve, delaysMs[attempt]));
  }
}
