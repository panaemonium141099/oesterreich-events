# Startseite, Überarbeitung Dezember 2026

Drei Entwürfe, gemacht mit dem Taste-Skill 2.6 (`design-taste-frontend`,
github.com/Leonxlnx/taste-skill, MIT). Gebaut ist **A**.

| Entwurf | Bilder | Kern |
|---|---|---|
| **A Silhouette (gewählt)** | `a-silhouette-*.jpg` | Slogan als Plakat vor der Markenfarbe, dazu ein ausgeschnittenes Wahrzeichen in zwei Farben |
| B Plakatwand | `b-plakatwand-*.jpg` | Eventplakate füllen die Bühne |
| C Programm | `c-programm-*.jpg` | Die Titel von heute Abend als große Typografie |

`gebaut-desktop.jpg` und `gebaut-handy.jpg` zeigen die fertige Seite mit
echten Daten vom 25.12.2026.

## Warum A

- Die Bühne hängt nicht an fremden Bildern. B braucht große Plakate, der
  Eventim-Feed liefert 222 px, andere Quellen Logos. C braucht kurze Titel.
- Die Farbe ist die der Stecknadel im Logo (`#c8553d`, `--v4-brand`).
- Funktioniert auf beiden Seiten: Salzburg und Graz im täglichen Wechsel für
  .at, Brandenburger Tor für .de.

## Ein neues Motiv

1. Foto mit freiem Himmel und Eintrag in `src/content/image-credits.json`.
2. In `src/scripts/build-landing-silhouettes.mjs` eintragen und ausführen.
3. In `src/lib/landing/landmark.ts` mit Urheber, Lizenz und Quelle ergänzen
   (der Test vergleicht mit dem Bildnachweis). Berge hinter dem Motiv
   funktionieren nicht: Hallstatt wurde deshalb verworfen.

## Regeln der Seite

- Text liegt nie auf Eventbildern; Tipp-Bilder werden ganz gezeigt.
- Text auf der Markenfarbe ist `#0a0a0c` (4,5:1), nie weiß. Links auf dunklem
  Grund tragen `--v4-brand-soft`.
- Auf der Karte bleibt das Mapbox-Logo frei (Maske in `MapTile.tsx`).
