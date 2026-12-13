/**
 * Spotify verbinden: Absprung und Callback müssen dieselbe Rücksprung-Adresse
 * rechnen (Spotify vergleicht buchstabengenau), und beide Seiten bieten die
 * Verbindung an.
 */
import { describe, it, expect, afterEach, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { SITES } from '@/lib/site';
import { spotifyRedirectUri } from '@/lib/spotify-connect';

afterEach(() => vi.unstubAllEnvs());

describe('spotifyRedirectUri', () => {
  it('nimmt die gesetzte Hauptadresse, auch wenn der Besucher über www kommt', () => {
    vi.stubEnv('NEXT_PUBLIC_SITE_URL', 'https://beispiel.test');
    expect(spotifyRedirectUri('www.beispiel.test', 'https://www.beispiel.test')).toBe('https://beispiel.test/auth/spotify/callback');
    expect(spotifyRedirectUri(null, 'http://localhost:3000')).toBe('https://beispiel.test/auth/spotify/callback');
  });

  it('ohne gesetzte Adresse gilt die der Anfrage', () => {
    vi.stubEnv('NEXT_PUBLIC_SITE_URL', '');
    expect(spotifyRedirectUri('localhost:3000', 'http://localhost:3000')).toBe('http://localhost:3000/auth/spotify/callback');
  });

  it('ein fremder Host wird nie zur Rücksprung-Adresse', () => {
    vi.stubEnv('NEXT_PUBLIC_SITE_URL', 'https://beispiel.test');
    expect(spotifyRedirectUri('boese.example', 'https://boese.example')).toBe('https://beispiel.test/auth/spotify/callback');
  });
});

describe('Spotify verbinden auf beiden Seiten', () => {
  it('beide Seiten bieten die Verbindung an', () => {
    expect(SITES.AT.spotifyConnect).toBe(true);
    expect(SITES.DE.spotifyConnect).toBe(true);
  });

  it('sichtbar für alle erst nach der Freigabe durch Spotify (Business Tier)', () => {
    expect(SITES.AT.spotifyPublic).toBe(false);
    expect(SITES.DE.spotifyPublic).toBe(false);
    const card = readFileSync('src/components/Artists/v4/SpotifyConnect.tsx', 'utf8');
    expect(card).toMatch(/useState\(SITE\.spotifyPublic\)/);
    expect(card).toMatch(/!allowed\) return null/);
  });

  it('Absprung (Profil, Künstler-Seite) und Callback rechnen über spotify-connect.ts', () => {
    for (const [file, re] of [
      ['src/app/auth/spotify/callback/route.ts', /spotifyRedirectUri\(/],
      ['src/app/[locale]/profile/ProfilePageClient.tsx', /spotifyAuthorizeUrl\(/],
      ['src/components/Artists/v4/SpotifyConnect.tsx', /spotifyAuthorizeUrl\(/],
      ['src/components/Artists/v4/ArtistsWall.tsx', /<SpotifyConnect /],
    ] as const) {
      const src = readFileSync(file, 'utf8');
      expect([file, re.test(src)]).toEqual([file, true]);
      expect([file, /redirect_uri:/.test(src)]).toEqual([file, false]);
    }
  });
});
