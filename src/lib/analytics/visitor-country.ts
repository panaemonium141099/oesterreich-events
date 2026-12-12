/**
 * Herkunftsland eines Besuchers für `analytics_events.visitor_country`
 * (seit 2026-12-12).
 *
 * Cloudflare schreibt das Land der Client-IP in den Header `CF-IPCountry`
 * (ISO 3166-1 alpha-2, dazu `T1` für Tor und `XX` für unbekannt). Bis dahin
 * stand in der Tabelle nur der IP-Hash: wie viele Pageviews aus welchem Land
 * kamen, ließ sich nicht sagen, und das Traffic-Audit konnte eine Welle nicht
 * nach Herkunft aufschlüsseln. Gespeichert wird nur das Kürzel, nie die IP.
 *
 * Der Header ist eine Angabe, kein Beweis: wer am Proxy vorbei an den Server
 * käme, könnte ihn selbst setzen. Deshalb nur zum Zählen und Berichten
 * verwenden, nie als Grundlage für eine Berechtigung.
 *
 * Nicht mit `site` verwechseln: das ist das Land der Seite (AT oder DE).
 */
const COUNTRY_CODE = /^(?:[A-Z]{2}|T1)$/;

export function visitorCountry(headers: Headers): string | null {
  const raw = headers.get('cf-ipcountry');
  if (!raw) return null;
  const code = raw.trim().toUpperCase();
  if (!COUNTRY_CODE.test(code) || code === 'XX') return null;
  return code;
}
