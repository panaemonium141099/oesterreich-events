/**
 * Bühne der Startseite (2026-12, Entwurf „Silhouette"): ein Wahrzeichen vor
 * der Markenfarbe, je Wiener Kalendertag das nächste der Liste. Die Dateien
 * baut `node src/scripts/build-landing-silhouettes.mjs` aus den Fotos der
 * Bundesländer; Urheber und Lizenz stehen auf der Bühne (CC BY-SA verlangt
 * Namensnennung und den Hinweis auf die Bearbeitung).
 */
import { SITE_COUNTRY } from '@/lib/site-country';

export interface Landmark {
  slug: string;
  src: string;
  creator: string;
  license: string;
  licenseUrl: string;
  sourceUrl: string;
  /** Waagrechte Bildmitte auf dem Handy, in Prozent: dort ist nur ein Ausschnitt zu sehen. */
  focusX: number;
}

const BY_SA_4 = { license: 'CC BY-SA 4.0', licenseUrl: 'https://creativecommons.org/licenses/by-sa/4.0/' };

export const LANDMARKS: Record<string, Landmark[]> = {
  AT: [
    {
      slug: 'salzburg', src: '/images/landing/salzburg.webp', creator: 'C.Stadler/Bwag', ...BY_SA_4,
      sourceUrl: 'https://commons.wikimedia.org/w/index.php?curid=125633314', focusX: 46,
    },
    {
      slug: 'steiermark', src: '/images/landing/steiermark.webp', creator: 'C.Stadler/Bwag', ...BY_SA_4,
      sourceUrl: 'https://commons.wikimedia.org/w/index.php?curid=119457105', focusX: 52,
    },
  ],
  DE: [
    {
      slug: 'berlin', src: '/images/landing/berlin.webp', creator: 'Thomas Wolf, www.foto-tw.de',
      license: 'CC BY-SA 3.0', licenseUrl: 'https://creativecommons.org/licenses/by-sa/3.0',
      sourceUrl: 'https://commons.wikimedia.org/w/index.php?curid=20259626', focusX: 50,
    },
  ],
};

/** Motiv des Tages: wechselt mit dem Kalendertag, nie innerhalb eines Tages. */
export function landmarkOfDay(day: string, country: string = SITE_COUNTRY): Landmark {
  const list = LANDMARKS[country] ?? LANDMARKS.AT;
  const n = Math.floor(Date.parse(`${day}T00:00:00Z`) / 86_400_000);
  return list[(Number.isFinite(n) ? n : 0) % list.length];
}

/**
 * Titel in zwei möglichst gleich lange Zeilen teilen (Handy); auf dem
 * Desktop stehen beide nebeneinander. Ein Wort bleibt eine Zeile.
 */
export function posterLines(title: string): string[] {
  const words = title.trim().split(/\s+/);
  if (words.length < 2) return [words.join(' ')];
  let best = [title];
  let width = Infinity;
  for (let i = 1; i < words.length; i++) {
    const lines = [words.slice(0, i).join(' '), words.slice(i).join(' ')];
    const w = Math.max(...lines.map(l => l.length));
    if (w < width) { width = w; best = lines; }
  }
  return best;
}
