/**
 * Links auf die Website öffnen die App (Übergabe 5.4): Inhalte von
 * `/.well-known/assetlinks.json` (Android) und
 * `/.well-known/apple-app-site-association` (iOS).
 *
 * Die Schlüssel kommen aus der Umgebung, weil sie erst mit den Store-Konten
 * entstehen: `APP_ANDROID_CERT_SHA256` (ein oder mehrere SHA-256-
 * Fingerabdrücke, Komma getrennt; mit Play App Signing der Schlüssel aus der
 * Play Console, dazu der Upload-Schlüssel für Testbuilds) und
 * `APP_IOS_TEAM_ID`. Ohne Wert antwortet die Datei 404, damit kein Gerät
 * eine leere Zuordnung zwischenspeichert. Pur.
 */

export const APP_PACKAGE = 'at.lasstreffen.app';

/**
 * Pfade, die die App öffnet (iOS; Android führt sie in den intentFilters der
 * App). Ohne `/auth/*`: die Website braucht `/auth/callback`,
 * `/auth/reset-password` und `/auth/spotify/callback` selbst, die Mails des
 * Auth-Servers öffnen die App über `lasstreffen://auth/callback`.
 */
export const APP_LINK_PATHS = [
  '/events/*',
  '/kuenstler/*',
  '/festivals/*',
  '/aktivitaet/*',
  '/blog/*',
  '/join/*',
  '/plan/*',
] as const;

const SHA256 = /^([0-9A-F]{2}:){31}[0-9A-F]{2}$/;

/** Fingerabdrücke aus der Umgebung, normalisiert („AA:BB:…“); ungültige fallen weg. */
export function androidFingerprints(raw: string | undefined): string[] {
  return (raw ?? '')
    .split(',')
    .map(s => s.trim().toUpperCase())
    .map(s => (/^[0-9A-F]{64}$/.test(s) ? s.match(/../g)!.join(':') : s))
    .filter(s => SHA256.test(s));
}

export function assetLinks(fingerprints: string[]) {
  if (fingerprints.length === 0) return null;
  return [
    {
      relation: ['delegate_permission/common.handle_all_urls'],
      target: { namespace: 'android_app', package_name: APP_PACKAGE, sha256_cert_fingerprints: fingerprints },
    },
  ];
}

export function appleAppSiteAssociation(teamId: string | undefined) {
  const team = teamId?.trim().toUpperCase();
  if (!team || !/^[A-Z0-9]{10}$/.test(team)) return null;
  const appID = `${team}.${APP_PACKAGE}`;
  // Englische Seiten (/en/…) öffnen dieselbe Stelle.
  const components = APP_LINK_PATHS.flatMap(path => [{ '/': path }, { '/': `/en${path}` }]);
  return {
    applinks: { details: [{ appIDs: [appID], components }] },
    webcredentials: { apps: [appID] },
  };
}
