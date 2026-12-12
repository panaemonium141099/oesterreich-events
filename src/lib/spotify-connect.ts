/**
 * Spotify verbinden: eine Stelle für die Adresse, an die Spotify zurückkehrt.
 *
 * Spotify vergleicht `redirect_uri` buchstabengenau, beim Absprung
 * (/authorize) und beim Tausch des Codes (Callback). Beide Seiten rechnen
 * deshalb hier: die Hauptdomain der Seite (`NEXT_PUBLIC_SITE_URL`, nie www),
 * auf einer Vorschau-Adresse (`previewHosts`) diese, weil die Sitzung nur
 * dort gilt. Jede Adresse muss in der Spotify-App eingetragen sein.
 */
import { getSite } from '@/lib/site';

export const SPOTIFY_SCOPE = 'user-top-read user-read-recently-played user-follow-read';

/** Origin für den Rücksprung. `host`: Host der Anfrage bzw. des Fensters. */
export function spotifyRedirectOrigin(host: string | null | undefined, fallbackOrigin: string): string {
  const name = (host ?? '').split(':')[0].toLowerCase();
  if (name && getSite().previewHosts.includes(name)) return `https://${name}`;
  return process.env.NEXT_PUBLIC_SITE_URL || fallbackOrigin;
}

export function spotifyRedirectUri(host: string | null | undefined, fallbackOrigin: string): string {
  return `${spotifyRedirectOrigin(host, fallbackOrigin)}/auth/spotify/callback`;
}

/** Adresse des Absprungs zu Spotify (nur im Browser). Ohne Client-ID null. */
export function spotifyAuthorizeUrl(): string | null {
  const clientId = process.env.NEXT_PUBLIC_SPOTIFY_CLIENT_ID;
  if (!clientId || typeof window === 'undefined') return null;
  const params = new URLSearchParams({
    client_id: clientId,
    response_type: 'code',
    redirect_uri: spotifyRedirectUri(window.location.hostname, window.location.origin),
    scope: SPOTIFY_SCOPE,
    show_dialog: 'true',
  });
  return `https://accounts.spotify.com/authorize?${params.toString()}`;
}
