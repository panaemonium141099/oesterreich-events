/**
 * Liegt im Browser ein Supabase-Auth-Cookie? Nur ein Hinweis, um anonymen
 * Besuchern Anfragen zu ersparen, keine Prüfung der Sitzung.
 */
export function hasSupabaseAuthCookie(): boolean {
  try {
    return document.cookie.split('; ').some((c) => c.startsWith('sb-') && c.includes('auth-token'));
  } catch {
    return false;
  }
}
