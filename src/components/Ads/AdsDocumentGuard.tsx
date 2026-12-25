'use client';

/**
 * AdsDocumentGuard: hält das Google-Skript auf der Seite, für die es geladen
 * wurde, und merkt sich werbefreie Konten auf dem Gerät. Global im Layout,
 * lädt selbst nie etwas von Google.
 *
 * Navigation: Hat dieses Dokument das Skript angefordert, wird jeder Wechsel
 * auf einen anderen Pfad eine volle Seitenladung. Links fängt der Listener ab;
 * was am Link vorbei navigiert (router.push, Zurück auf einen Eintrag
 * desselben Dokuments), lädt der Effekt nach. Ohne Skript, also auf fast allen
 * Seiten, bleibt die Navigation wie sie ist.
 *
 * Der Listener hängt am window und läuft damit vor RouteTransitions und
 * next/link (document bzw. React); beide lassen Klicks mit defaultPrevented
 * liegen. Die Propagation läuft weiter, damit ClickTracker mitzählt.
 */

import { useEffect } from 'react';
import { usePathname } from 'next/navigation';
import { adsBuiltIn } from '@/lib/ads/ad-units';
import { googleScriptPath } from '@/lib/ads/google-script';
import { hasSupabaseAuthCookie } from '@/lib/supabase/auth-cookie';

const SYNC_KEY = 'lt_ads_sync';

/** Ziel, das eine volle Seitenladung braucht, sonst null. Pur, getestet. */
export function hardNavigationTarget(
  event: Pick<MouseEvent, 'defaultPrevented' | 'button' | 'metaKey' | 'ctrlKey' | 'shiftKey' | 'altKey'>,
  link: Pick<HTMLAnchorElement, 'href' | 'target'> & { download?: boolean },
  current: string,
): string | null {
  if (event.defaultPrevented || event.button !== 0) return null;
  if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return null;
  if (link.download || (link.target && link.target !== '_self')) return null;
  try {
    const from = new URL(current);
    const to = new URL(link.href, current);
    if (to.origin !== from.origin || to.pathname === from.pathname) return null;
    return to.href;
  } catch {
    return null;
  }
}

export function AdsDocumentGuard() {
  const pathname = usePathname();

  useEffect(() => {
    if (!adsBuiltIn()) return;
    const onClick = (event: MouseEvent) => {
      if (googleScriptPath() === null) return;
      const link = (event.target as Element | null)?.closest?.('a[href]') as HTMLAnchorElement | null;
      if (!link) return;
      const target = hardNavigationTarget(
        event, { href: link.href, target: link.target, download: link.hasAttribute('download') }, window.location.href,
      );
      if (!target) return;
      event.preventDefault();
      window.location.assign(target);
    };
    window.addEventListener('click', onClick, true);
    return () => window.removeEventListener('click', onClick, true);
  }, []);

  useEffect(() => {
    if (!adsBuiltIn()) return;
    const scriptPath = googleScriptPath();
    if (scriptPath !== null && scriptPath !== window.location.pathname) {
      window.location.reload();
      return;
    }
    // Einmal je Sitzung: ein werbefreies Konto macht dieses Gerät werbefrei,
    // auch nach dem Abmelden (Cookie setzt der Server).
    try {
      if (!hasSupabaseAuthCookie() || sessionStorage.getItem(SYNC_KEY)) return;
      sessionStorage.setItem(SYNC_KEY, '1');
    } catch {
      return;
    }
    // Bei einem Fehler versucht es die nächste Seite noch einmal.
    fetch('/api/me/ads?sync=1', { credentials: 'same-origin', cache: 'no-store' })
      .then((res) => {
        if (!res.ok) sessionStorage.removeItem(SYNC_KEY);
      })
      .catch(() => sessionStorage.removeItem(SYNC_KEY));
  }, [pathname]);

  return null;
}
