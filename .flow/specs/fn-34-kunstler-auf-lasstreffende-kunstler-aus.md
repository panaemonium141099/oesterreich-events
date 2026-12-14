# Künstler auf lasstreffen.de: Künstler aus den Titeln entdecken (Stufe 2)

## Goal & Context
Stufe 1 (fn-33) verknüpft nur Künstler, die der Eventim-Feed kennt. Das Vokabular ist österreichisch geprägt: wer nur in Deutschland tourt, fehlt. Die DE-Titel nennen diese Künstler aber selbst, im Muster „Name, Trenner, Programm“. Stufe 2 findet solche Namen in den Titeln, prüft jeden gegen Wikidata und nimmt die Bestätigten ins Vokabular der Titel-Verknüpfung auf.

Gemessen am Prod-Stand vom 14.12.2026: 349 Titelanfänge (zwei bis fünf Wörter, dem Feed unbekannt) stehen mit demselben Programm in mindestens zwei Gemeinden. 104 davon führt Wikidata als lebenden Menschen mit künstlerischem Beruf (94) oder als Musik- bzw. Comedy-Gruppe (10), zusammen rund 525 Termine. In der Durchsicht aller 104 Namen fielen zwei Grenzfälle auf (ein Name, der Anfang eines Feed-Namens ist; eine Tribute-Band, die wie eine andere Band heißt).

## Architecture & Data Models
- Neue Tabelle `artist_register` (Migration): je normalisiertem Namen eine Zeile mit `status` (`accepted` / `rejected`), Anzeigename, Wikidata-ID, Art (`person` / `group`), `tribute`, `reason`, `checked_at`. Nur service_role liest und schreibt. Wer einen Künstler entfernen will, setzt `status = 'rejected'`, `reason = 'manual'`; die Entdeckung dreht das nie zurück.
- `src/lib/artists/title-discovery.ts` (pur): Kandidaten aus den Titeln, Abfrage und Auswertung des Registers.
- `src/lib/artists/wikidata-register.ts` (I/O): Abruf des Wikidata Query Service, 50 Namen je Abfrage, eine Abfrage zur Zeit, Retry-After.
- `src/scripts/link-artists.ts`: vor dem Verknüpfen die Entdeckung (dieselben Events, ein Lesedurchgang). Das Vokabular ist danach Feed plus angenommene Register-Künstler (`artist_id = 'wd:<Q-ID>'`, ohne Bild). Fällt das Register aus, verknüpft der Lauf mit dem Bestand und endet rot.
- Verzeichnis und Karten brauchen keine Änderung: ohne Bild zeigt die Karte den Anfangsbuchstaben.

## Regeln
Kandidat ist ein Titelanfang bis zum ersten Trenner (Vermerke wie „Ausverkauft“ davor zählen nicht), wenn
- er zwei bis fünf Wörter und mindestens sechs Buchstaben hat und keine Zahl enthält,
- der Feed den Namen nicht kennt und er nicht Anfang eines Feed-Namens ist (und umgekehrt),
- derselbe Titelanfang mit demselben Programm (dem Titelstück danach) in mindestens zwei Gemeinden steht.

Angenommen wird ein Kandidat, wenn Wikidata unter genau diesem Namen (Label oder Alias, deutsch oder englisch) führt:
- einen lebenden Menschen mit einem Beruf unterhalb von „Künstler“ (Q483501), oder
- eine Musikgruppe (Q215380), Comedy-Gruppe (Q19314966) oder ein Duo (Q10648343), jeweils samt Unterklassen.

Anzeigename ist das deutsche Label, wenn es dem Titelnamen entspricht, sonst die Schreibweise der Titel (Bühnennamen wie „Ausbilder Schmidt“). Trägt mindestens die Hälfte der Titel ein Verweiswort (Tribute, Hommage), gilt der Künstler als Tribute-Programm.

## Edge Cases & Constraints
- Abgelehnte Namen prüft der Lauf frühestens nach 30 Tagen erneut; angenommene bleiben.
- Höchstens 400 Namen je Lauf nachschlagen; Ventil: mehr als 300 neu angenommene Künstler in einem Lauf schreibt nichts.
- Wikimedia verlangt einen User-Agent mit Kontakt; der Lauf nennt sich wie die Scraper (`+https://lasstreffen.at/quellen`). Wikidata steht auf der Quellenseite.
- Kennt der Feed später denselben Namen, gewinnt der Feed: die Register-Zeile bleibt, das Vokabular führt die Feed-ID.
- Namen aus einem Wort entdeckt Stufe 2 nicht.

## Acceptance Criteria
- [ ] Kandidaten- und Registerregeln mit Golden-Fällen aus den Prod-Titeln getestet.
- [ ] Probelauf gegen Prod liefert die Größenordnung der Messung.
- [ ] Ein Ausfall des Registers lässt die Verknüpfung mit dem Bestand laufen und macht den Schritt rot.
- [ ] Für .at ändert sich nichts.
- [ ] Volle Testsuite grün.

## Boundaries
Keine Bilder aus anderen Quellen, kein MusicBrainz, keine Namen aus einem Wort, keine eigene Seite für das Register, kein Lauf für Österreich.

## Decision Context
Der Query Service beantwortet 50 Namen samt Typprüfung in einer Abfrage; die Action API erlaubt anonym 10 Abrufe je Minute und bräuchte zwei Abrufe je Name. „Dasselbe Programm in zwei Gemeinden“ statt „drei Gemeinden“: es trennt Tourneen von Allerweltstiteln („St. Martin“, „Offenes Singen“, „Tai Chi“ haben einen passenden Wikidata-Eintrag, aber kein gemeinsames Programm).
