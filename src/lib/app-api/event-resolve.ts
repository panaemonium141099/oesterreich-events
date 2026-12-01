/**
 * Event-Adresse der Website → Pfadsegmente für `parseSlugArray`
 * (Rückfrage 1 der App, 2026-12-01). Ein geteilter Link trägt keine
 * Kennung (`/events/{plz-ort}/{datum}/{slug}`), die App fragt deshalb mit der
 * Adresse nach der ID. Pur.
 *
 * Angenommen werden ganze Adressen (`https://lasstreffen.at/events/…`) und
 * Pfade, mit oder ohne Sprache (`/en/events/…`), Abfrage und Anker fallen
 * weg. Alles andere ist null: kein Event-Pfad, leere Segmente, ein Segment
 * mit kodiertem Schrägstrich (dieselbe Regel wie die Detailseite).
 */

const MAX_PATH_LENGTH = 600;
const LOCALE_PREFIX = /^\/(de|en)(?=\/)/;

export function eventPathSegments(input: string | null | undefined): string[] | null {
  const raw = input?.trim();
  if (!raw || raw.length > MAX_PATH_LENGTH) return null;

  let path: string;
  try {
    path = /^https?:\/\//i.test(raw) ? new URL(raw).pathname : new URL(raw, 'https://x.invalid').pathname;
  } catch {
    return null;
  }

  path = path.replace(LOCALE_PREFIX, '').replace(/\/+$/, '');
  if (!path.startsWith('/events/')) return null;

  const encoded = path.slice('/events/'.length).split('/');
  if (encoded.length === 0 || encoded.length > 3) return null;

  const segments: string[] = [];
  for (const part of encoded) {
    let seg: string;
    try {
      seg = decodeURIComponent(part);
    } catch {
      return null;
    }
    if (!seg || seg.includes('/')) return null;
    segments.push(seg);
  }
  return segments;
}
