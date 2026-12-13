'use client';

/**
 * Spotify verbinden auf der Künstler-Seite.
 *
 * Der Weg dahinter besteht seit fn-10 (`/auth/spotify/callback`: die 50
 * meistgehörten Künstler importieren, den ersten zehn folgen, Termine
 * abgleichen), der Einstieg lag seit der Plakatwand (2026-11) nur noch im
 * Profil. Hier steht er wieder dort, wo man Künstlern folgt.
 *
 * Sichtbar für alle erst mit `spotifyPublic` (sites.ts): im Personal Tier
 * von Spotify dürfen nur sechs eingetragene Konten die API nutzen. Bis dahin
 * zeigt sich die Karte nur, wenn `/api/spotify/status` `allowed` meldet
 * (Admins und schon verbundene Konten). Anonym führt der Knopf dann zum
 * Login und zurück auf /artists; die Statusabfrage läuft nur eingeloggt.
 */

import { useEffect, useState } from 'react';
import { useTranslations } from 'next-intl';
import { Link } from '@/i18n/navigation';
import { getSite } from '@/lib/site';
import { spotifyAuthorizeUrl } from '@/lib/spotify-connect';
import { LOGIN_HREF } from './artist-ui';

const SITE = getSite();
const BUTTON = 'press-haptic shrink-0 rounded-full bg-[#1ed760] px-4 py-2 text-[13px] font-bold text-[#04130a]';

export function SpotifyConnect({ signedIn }: { signedIn: boolean }) {
  const t = useTranslations('Artists');
  const [connected, setConnected] = useState<boolean | null>(null);
  const [allowed, setAllowed] = useState(SITE.spotifyPublic);
  const [result, setResult] = useState<'connected' | 'error' | null>(null);

  // Rückkehr von Spotify: /artists?spotify=connected bzw. spotify_error.
  useEffect(() => {
    const q = new URLSearchParams(window.location.search);
    if (q.get('spotify') === 'connected') setResult('connected');
    else if (q.has('spotify_error')) setResult('error');
  }, []);

  useEffect(() => {
    if (!signedIn) return;
    const controller = new AbortController();
    fetch('/api/spotify/status', { signal: controller.signal, credentials: 'same-origin' })
      .then(r => (r.ok ? (r.json() as Promise<{ connected?: boolean; allowed?: boolean }>) : null))
      .then(d => {
        setConnected(d ? !!d.connected : false);
        if (d?.allowed) setAllowed(true);
      })
      .catch(() => { /* ohne Antwort bleibt der Knopf beim Verbinden */ });
    return () => controller.abort();
  }, [signedIn]);

  if (!SITE.spotifyConnect || !allowed) return null;

  const go = () => {
    const url = spotifyAuthorizeUrl();
    if (url) window.location.href = url;
  };
  const isConnected = connected === true || result === 'connected';

  return (
    <section
      aria-label={t('spotifyTitle')}
      data-testid="artists-spotify"
      className="mt-4 flex flex-wrap items-center gap-x-4 gap-y-2.5 rounded-2xl border border-[var(--v4-hairline-2)] bg-[var(--v4-surface-elevated)] px-4 py-3.5"
    >
      <span aria-hidden="true" className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[#1ed760]/15 text-[17px] text-[#1ed760]">&#9835;</span>
      <div className="min-w-0 flex-1 basis-[240px]">
        <h2 className="m-0 text-[15px] font-extrabold tracking-[-0.02em] text-[var(--v4-ink)]">
          {isConnected ? t('spotifyConnected') : t('spotifyTitle')}
        </h2>
        <p className="m-0 mt-0.5 text-[13px] leading-[1.45] text-[var(--v4-ink-70)]" role={result ? 'status' : undefined}>
          {result === 'error'
            ? t('spotifyError')
            : result === 'connected'
              ? t('spotifyDone')
              : isConnected
                ? t('spotifyConnectedText')
                : t('spotifyText', { country: SITE.countryName.de })}
        </p>
      </div>
      {!signedIn ? (
        <Link href={LOGIN_HREF} className={BUTTON} data-track="spotify_connect" data-track-kind="login">{t('spotifyCta')}</Link>
      ) : isConnected ? (
        <button type="button" onClick={go} className="press-haptic shrink-0 rounded-full border border-[var(--v4-hairline-3)] px-4 py-2 text-[13px] font-bold text-[var(--v4-ink)]" data-track="spotify_connect" data-track-kind="again">
          {t('spotifyAgain')}
        </button>
      ) : (
        <button type="button" onClick={go} className={BUTTON} data-track="spotify_connect" data-track-kind="connect">{t('spotifyCta')}</button>
      )}
    </section>
  );
}
