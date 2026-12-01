/**
 * Zustimmung zur Auswertung für `POST /api/analytics` (Rückfrage 7 der App,
 * 2026-12-01). Die App fragt beim ersten Start; die Sperre lag bis dahin nur
 * in der App. Jetzt prüft der Server dieselben Regeln wie `POST /signals`:
 *
 * - Eine Anfrage der App (`client: "app"` im Body oder `Authorization:
 *   Bearer …`, das nur die App schickt) wird nur mit `consent: true`
 *   gespeichert, und bei Anmeldung nur ohne Nein im Konto
 *   (`user_preferences.tracking_consent`).
 * - `consent: false` speichert nie, von wem auch immer.
 * - Die Website schickt keines der Felder; für sie ändert sich nichts.
 *
 * Pur; das Konto liest die Route nur, wenn es darauf ankommt.
 */

export interface AnalyticsConsentInput {
  /** `client` aus dem Body. */
  client: unknown;
  /** `consent` aus dem Body. */
  consent: unknown;
  /** Anfrage trägt `Authorization: Bearer …`. */
  bearer: boolean;
}

export type AnalyticsConsentDecision = 'store' | 'drop' | 'check_account';

export function analyticsConsent(input: AnalyticsConsentInput): AnalyticsConsentDecision {
  if (input.consent === false) return 'drop';
  const fromApp = input.client === 'app' || input.bearer;
  if (!fromApp) return 'store';
  if (input.consent !== true) return 'drop';
  return input.bearer ? 'check_account' : 'store';
}
