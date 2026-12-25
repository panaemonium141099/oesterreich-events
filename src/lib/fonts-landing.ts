/**
 * Plakatschrift der Startseite (nur der Slogan auf der Bühne). Eigene Datei,
 * damit kein anderer Seitenbaum sie vorlädt. Anton, SIL Open Font License,
 * Lizenztext in public/fonts/anton/OFL.txt, 18 KB (Latin).
 *
 * `swap` mit schmalen Ersatzschriften: der Slogan ist das größte Element der
 * Seite, er soll nie unsichtbar sein und mit dem Ersatz nicht überlaufen.
 */
import localFont from 'next/font/local';

export const anton = localFont({
  src: '../../public/fonts/anton/Anton-Regular.woff2',
  weight: '400',
  display: 'swap',
  preload: true,
  adjustFontFallback: false,
  fallback: ['Impact', 'Haettenschweiler', 'HelveticaNeue-CondensedBlack', 'sans-serif-condensed', 'Arial Narrow', 'sans-serif'],
});
