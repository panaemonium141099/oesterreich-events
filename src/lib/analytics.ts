/**
 * Client-side analytics tracking.
 * Fire-and-forget — never blocks the UI.
 */

/** `page`: nur angeben, wenn das Ereignis zu einer schon verlassenen Seite gehört. */
export function trackEvent(type: string, data?: Record<string, unknown>, page?: string) {
  if (typeof window === 'undefined') return;

  const sessionId = getOrCreateSessionId();

  fetch('/api/analytics', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      type,
      data,
      page: page ?? window.location.pathname,
      referrer: document.referrer || undefined,
      // WICHTIG: ohne sessionId speichert die API session_id='unknown' für
      // ALLE Events → "Besucher" steht fix auf 1 und die Session-Dauer ist
      // Unsinn. Das war der Grund, warum die Analytics "leer/kaputt" aussah.
      sessionId,
    }),
    keepalive: true, // survives page navigation
  }).catch(() => {
    // never fail — analytics should not impact UX
  });
}

function getOrCreateSessionId(): string {
  try {
    let id = sessionStorage.getItem('analytics_session_id');
    if (!id) {
      id = crypto.randomUUID();
      sessionStorage.setItem('analytics_session_id', id);
    }
    return id;
  } catch {
    // SSR or private browsing fallback
    return 'unknown';
  }
}
