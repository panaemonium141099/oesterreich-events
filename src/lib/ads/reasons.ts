/**
 * Gründe und Zustände der Werbeintegration als feste Vokabeln. Browser,
 * Server, Tagessummen (SQL `rollup_ads_day`) und Monitoring benutzen dieselben
 * Wörter; ein neues Wort gehört auch in die Liste der Migration.
 */

/** Warum ein Seitenaufruf keine Werbung bekommt. */
export const AD_BLOCK_REASONS = [
  'build_aus',        // Hauptschalter des Builds aus
  'umgebung',         // falsche Adresse, Entwicklung, Vorschau, fremder Rahmen
  'automation',       // Browser meldet Fernsteuerung oder nennt sich Bot
  'seite',            // Seite steht nicht auf der Positivliste
  'schalter',         // Laufzeit-Schalter global oder für den Block aus
  'geraet',           // Gerät als werbefrei markiert
  'konto',            // Konto werbefrei oder Betreiber
  'schutz',           // passt auf eine erkannte Bot-Welle
  'haeufigkeit',      // zu viele Anfragen von derselben Adresse
  'fehler',           // Entscheidung nicht möglich, im Zweifel keine Werbung
  'zu_spaet',         // Fläche wäre im sichtbaren Bereich aufgegangen
  'kein_platz',       // keine erlaubte Größe passt in die Spalte
] as const;
export type AdBlockReason = (typeof AD_BLOCK_REASONS)[number];

/**
 * Was im eigenen Code beobachtet wurde. Keiner dieser Zustände ist eine
 * Google-Anfrage oder eine Impression, die zählt nur Google.
 */
export const AD_STATES = [
  'nicht_faehig',     // siehe Grund
  'faehig',           // Server hat Werbung erlaubt, noch keine Fläche
  'container',        // Fläche reserviert, noch nicht in Bildnähe
  'skript_fehler',    // adsbygoogle.js blockiert oder nicht erreichbar
  'versucht',         // Initialisierung aufgerufen, noch kein Status
  'init_fehler',      // Initialisierung warf einen Fehler
  'doppelt',          // zweite Initialisierung verhindert
  'gefuellt',         // data-ad-status="filled"
  'leer',             // data-ad-status="unfilled" oder "unfill-optimized"
] as const;
export type AdState = (typeof AD_STATES)[number];
