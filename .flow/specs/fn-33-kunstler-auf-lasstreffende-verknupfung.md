# Künstler auf lasstreffen.de: Verknüpfung über den Titel (Stufe 1)

## Goal & Context
Der Künstler-Tab liest `event_artists`, und die füllt nur der Eventim-Feed. In Österreich deckt der Feed das Land ab, in Deutschland nicht: Prod 14.12.2026 hat 195.489 kommende sichtbare DE-Events, davon 7.593 von Eventim; im 90-Tage-Fenster 186 Künstler (Österreich 659). Die Gemeinde-Kalender und Eventfrog nennen dieselben Künstler im Titel. Stufe 1 sucht die Künstler des Feeds in den DE-Titeln und macht die Fundstellen zu Terminen der Künstler.

Gemessen am Prod-Stand vom 14.12.2026 mit den Regeln dieser Spec: 1.105 Verknüpfungen für 319 Künstler; im 90-Tage-Fenster 444 Termine, 165 Künstler, 103 davon bisher ohne DE-Termin (186 auf rund 289).

Stufe 2 (Künstler aus den eigenen Titeln entdecken, Prüfung gegen MusicBrainz/Wikidata) und Stufe 3 (strukturierte Ticketquelle für Deutschland) sind nicht Teil dieser Spec.

## Architecture & Data Models
- Keine Migration. `event_artists.source` (text) bekommt den zweiten Wert `title`. Titel-Zeilen tragen die Feed-ID, den Namen und das Bild des Künstlers, `evo_link` bleibt leer.
- `src/lib/artists/title-link.ts` (pur): `buildVocabulary` (Feed-Künstler ohne Häuser und Reihen, je Name eine ID), `findMentions` (Regeln je Titel), `planTitleLinks` (Sollzustand je Lauf), `diffTitleLinks` (Soll gegen Bestand).
- `src/scripts/link-artists.ts` (`npm run link:artists`): liest das Vokabular (alle Feed-Zeilen), die kommenden sichtbaren Events des Landes nach id, den Bestand; schreibt Titel-Zeilen (Upsert ≤ 500) und löscht Titel-Zeilen, die der Lauf nicht mehr findet. `--dry-run`, `--report`, Ventil `--max-new` / `--max-removed`.
- Pipeline: Schritt `artist_linking` nach dem Dedup, nur im DE-Lauf (`DE_ONLY_STEPS` in `pipeline-country.ts`). Der AT-Lauf und die .at-Seite bleiben unverändert.
- Eventim-Sync (`event-artists-sync.ts`): Bestand lesen und Löschen nur für die eigene `source`, sonst entfernt der Import alle 6 Stunden die Titel-Zeilen an Eventim-Events.
- Verzeichnis (`directory.ts`, `get-artists-directory.ts`): liest `source` mit; ein Termin, den nur eine Titel-Zeile trägt, ist `linked`. Das Künstlerblatt fällt für solche Termine nicht auf den oeticket-Künstlerlink zurück (Ticket-Knopf nur mit eigenem `ticket_url` des Events, Anbieter fürs Tracking aus dem Link).

## Regeln (Trefferlogik)
Der Name steht als ganze Wortfolge im Titel, und zwar
- `lead`: am Titelanfang (davor höchstens Vermerke wie „Ausverkauft“, „Zusatzshow“, „20 Jahre“). Ein Name aus einem Wort braucht danach einen Trenner oder das Titelende.
- `segment`: als letztes Titelstück nach einem Trenner, nur Namen aus mehreren Wörtern.
- `with`: nach „mit“, „feat.“ oder „by“ am Ende eines Titelstücks, nur Namen aus mehreren Wörtern.

Nicht verknüpft wird:
- Verweis statt Auftritt (Tribute, Cover, Hommage, „meets“, „Songs von“), außer der Künstler tritt selbst so auf (Name oder Feed-Titel tragen das Wort).
- Allerweltsnamen: der Name steht in mehr verschiedenen Titeln als Erwähnung denn als Auftretender (bei einem Wort reicht Gleichstand). Gemessen je Lauf an allen Titeln, keine Wortliste. Nennt der Feed den Künstler am Event, zählt der Titel als Auftritt.
- Reihen am selben Ort: fünf und mehr Tage am selben Veranstaltungsort (eigene Inszenierung eines Hauses).
- Namen aus einem Wort unter vier Zeichen, Namen unter sechs Buchstaben insgesamt, Häuser und Reihen (`isHouseOrSeries`).
- Namen, die Nutzer beim Folgen eintippen: sie würden zu öffentlichen Künstlerseiten.

## Edge Cases & Constraints
- Feed-Zeilen fasst der Schritt nie an: kein Schreiben, wo der Feed das Paar schon führt (Upsert mit `ignoreDuplicates`), Löschen nur `source = 'title'`.
- PostgREST: `.in()` ≤ 200, Schreib-Batches ≤ 500, mehr als 1000 Zeilen nur über `fetch-all`. Events nach id blättern.
- Ein Lesefehler ist nie „nichts zu tun“: der Schritt wird rot.
- Ventil: über 3.000 neue oder 1.500 entfernte Verknüpfungen schreibt der Lauf nichts und endet rot (Freigabe mit höheren Grenzen).
- Bekannte Restfehler: Programmtitel, die wie ein Künstler aus dem Feed heißen („Frühjahrskonzert - Let's Dance“). In den Stichproben (rund 300 Titel) zwei Fälle.

## Acceptance Criteria
- [ ] `planTitleLinks` verknüpft die Golden-Fälle aus den Prod-Titeln und verwirft die Gegenfälle (Tests).
- [ ] Der Eventim-Sync lässt Titel-Zeilen stehen (Test).
- [ ] Probelauf gegen Prod (`--dry-run`) liefert die Größenordnung der Messung und einen Bericht.
- [ ] Wächter: `link-artists` filtert das Land des Laufs; der Schritt läuft nur für DE.
- [ ] Verzeichnis und Blatt: verknüpfte Termine ohne Rückfall auf den Künstlerlink; für .at ändert sich nichts (kein AT-Event bekommt Titel-Zeilen).
- [ ] Volle Testsuite grün.

## Boundaries
Keine neuen Künstler außerhalb des Feeds, keine externen Register, keine Bilder aus anderen Quellen, keine Änderung an der Folgen-Erkennung (`artist-matching.ts`), kein Lauf für Österreich.

## Decision Context
Der Abgleich läuft im Speicher des Jobs statt als SQL-Kreuzprodukt: 1.523 Namen gegen 195.489 Titel in unter einer Sekunde; die Matching-RPCs brauchen laut MASTERPLAN im Schnitt 11 bis 12 s. Die Verknüpfung schreibt in die bestehende Tabelle, damit Wand, Künstlerseiten, Sitemap, „Diese Woche live“ und die App-Besetzung ohne eigene Lesewege mitziehen.
