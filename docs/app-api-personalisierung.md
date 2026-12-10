# App-API: Region und Personalisierung

Stand: 30. November 2026. Antwort auf `docs/api-anforderungen-personalisierung.md`
im App-Repo (LassTreffenApp). Alle Pfade unter `/api/app/v1`. Felder ergänzen ist
frei, umbenennen oder entfernen braucht `/api/app/v2`.

Anmeldung wie bisher mit `Authorization: Bearer <Zugangstoken>`.

## Was geliefert ist

| Anforderung | Endpunkt | Stand |
| --- | --- | --- |
| 2.1 Ort statt Bundesland | `GET /events?lat=&lng=&radiusKm=&sort=distance` | fertig |
| 2.1 Entfernung, Genauigkeit | `distanceKm`, `locationPrecision` an jeder Karte mit Ortsbezug | fertig |
| 2.1 Orte auflösen | `GET /places?query=`, `GET /places?id=`, `GET /places/reverse?lat=&lng=` | fertig |
| 2.1 Ortsgrenze für die Karte | `GET /places/boundary?id=` | fertig |
| 2.1 Heimatort im Konto | `GET/PATCH /me/preferences` | fertig |
| 2.2 Erweiterung | `scope` in `/events` (mit Position) und in jedem Feed-Abschnitt | fertig |
| 2.3 Startseite mit Ort und Person | `GET /feed` (neu, `/landing` bleibt unverändert) | fertig, regelbasiert |
| 2.4 Verhalten erfassen | `POST /signals` (stapelweise, Token oder `deviceId`) | fertig |
| 2.4 Feedback, Zurücksetzen | `POST/DELETE /me/feedback`, `DELETE /me/signals` | fertig |
| 2.4 Datenschutz | Einwilligung/Widerspruch, Aufbewahrung | offen, siehe unten |

Alles mit Ortsbezug rechnet mit der österreichischen Gemeinde-Stammdatei; Positionen
außerhalb Österreichs weist die API ab.

## Events in der Nähe: `GET /events`

Neue Parameter: `lat`, `lng` (beide oder keiner), `radiusKm` (Standard 15, 1 bis 100), `widen=false` (nie erweitern), `sort=distance`. `bbox` geht nicht zusammen mit
einer Position.

Mit Position kommt zusätzlich:

```json
{
  "events": [{ "...EventCard": "", "distanceKm": 12.4, "locationPrecision": "municipality" }],
  "total": 37,
  "nextCursor": "o30",
  "hasMore": true,
  "scope": { "requestedKm": 15, "usedKm": 30, "widened": true, "level": "radius", "bundesland": null, "label": "im Umkreis von 30 km" }
}
```

- `locationPrecision: 'municipality'`: die Position ist ein Gemeinde-Mittelpunkt,
  die App schreibt „ca. 12 km".
- `scope.level`: `radius`, `bundesland` (Bundesland des Standorts plus größte Stufe)
  oder `country`. `usedKm` ist dann null. `label` ist anzeigefertig.
- Erweiterung: 15, 30, 60 km, Bundesland, ganz Österreich, bis mindestens 8 Events aus
  mindestens 3 Kategorien da sind. Wer nach Kategorien filtert, braucht nur so viele
  Kategorien, wie er gewählt hat. Einstellbar ohne App-Update über die Umgebung des
  Servers: `APP_NEAR_STEPS_KM` („15,30,60"), `APP_NEAR_MIN_EVENTS`,
  `APP_NEAR_MIN_CATEGORIES`, `APP_NEAR_MAX_RADIUS_KM`.
- Sortierung mit Position: `date` (Tag, dann das Nächste), `distance`, `score`
  (`relevance` gilt als `score`).
- Den Cursor nur zurückgeben, nie selbst bauen.

Zwei Wege, die App muss das nur für Sonderfälle wissen:

1. Filter Datum, Kategorie(n), Bundesland, Bezirk, Preisstufe, Familie, Studierende:
   Antwort aus dem Karten-Snapshot (stündlich neu). Exakte `total`, Erweiterung,
   jede Sortierung.
2. Zusätzlich `search`, `tags`, `eveningOnly`, `priceMin/Max`, `placeName`, `city`,
   `venue_id`: Abfrage wie bisher mit dem Kreisfilter von `/api/events` (`near`/`radius`,
   aus PR #503). Exakte `total`, aber keine Erweiterung; `sort=distance` gibt 400.

Die ältere Form aus PR #503, `near=lat,lng&radius=km` (Standard 25 km), bleibt als reiner
Filter erhalten: kein `scope`, keine Erweiterung, `distanceKm` dort null bei ungefährer
Position. Neue App-Stellen nehmen `lat`/`lng`/`radiusKm`.

Mehrere Kategorien gleichzeitig (aus der Liste der gemeldeten Lücken): `categories`
nimmt schon heute eine Komma-Liste (`categories=Musik,Märkte %26 Feste`).

## Orte: `GET /places`

```json
{ "places": [{ "id": "g:10101", "kind": "gemeinde", "name": "Eisenstadt",
  "label": "Eisenstadt · Burgenland", "plz": "7000", "bezirk": "Eisenstadt (Stadt)",
  "bundesland": "burgenland", "lat": 47.84667, "lng": 16.524897 }] }
```

- `query`: vier Ziffern = PLZ (Hauptgemeinde zuerst), weniger Ziffern = PLZ-Anfang,
  sonst Gemeinde- oder Bezirksname (`St.` = `Sankt`, Umlaute egal). `limit` bis 20.
- `id=g:10101` liefert genau einen Ort (`kind: 'bezirk'` hat IDs wie
  `b:burgenland:neusiedl-am-see` und den Schnitt der Gemeinde-Mittelpunkte).
- `GET /places/reverse?lat=&lng=` liefert die nächste Gemeinde plus `distanceKm` zum
  Mittelpunkt, 404 außerhalb Österreichs. Die Position wird nicht gespeichert.

### Grenze eines Orts: `GET /places/boundary?id=`

```json
{ "boundary": { "placeId": "g:10101", "bbox": [16.4838, 47.7935, 16.5853, 47.884],
  "geometry": { "type": "MultiPolygon", "coordinates": [[[[16.5041, 47.8152], [16.5019, 47.817]]]] },
  "attribution": "Verwaltungsgrenzen: Statistik Austria, data.statistik.gv.at", "stand": "2026-01-01" } }
```

- Für jede ID aus `/places`: Gemeinde (`g:<gkz>`) und Bezirk (`b:…`, die verschmolzene Fläche
  seiner Gemeinden). Wien ist eine Fläche. Ohne `id` 400, unbekannte ID 404.
- `bbox` ist West, Süd, Ost, Nord; `geometry` eine GeoJSON-Fläche mit `[lng, lat]`, vereinfacht
  (Gemeinden auf rund 30 m, Bezirke auf rund 80 m), je Ort unter 1 500 Punkte.
- Die Karte der App umrandet damit den im Filter gewählten Ort und zeigt nur Punkte des
  Karten-Snapshots innerhalb der Fläche; die Liste dazu kommt über `placeId`.
- `attribution` muss sichtbar an der Karte stehen (CC BY 4.0, Statistik Austria).
- Quelle: `data/gemeinde-grenzen-at.json`, gebaut mit `npm run build:grenzen` (Kopf von
  `src/scripts/build-gemeinde-grenzen.ts`). Bei neuem Gebietsstand zusammen mit der
  Gemeinde-Stammdatei neu bauen; `place-boundary.test.ts` prüft, dass jeder Ort eine Grenze hat.

## Einstellungen: `GET/PATCH /me/preferences`

```json
{ "preferences": { "home": { "placeId": "g:10101", "name": "Eisenstadt", "lat": 47.84667, "lng": 16.524897 },
  "radiusKm": 15, "interests": ["Musik"], "personalized": true, "updatedAt": "2026-11-30T09:00:00Z" } }
```

PATCH ändert nur genannte Felder:

- `home: { "placeId": "g:10101" }` oder `home: { "lat": …, "lng": … }`. Gespeichert wird
  immer der Mittelpunkt der Gemeinde (bzw. des Bezirks), nie der genaue Standort; Name
  und Koordinaten bestimmt der Server. `home: null` löscht.
- `radiusKm` (1 bis 100), `interests` (Kategorien der Taxonomie, auch die Schlüssel
  wie `music`; höchstens 20), `personalized` (false: Feed nur aus Ort und Beliebtheit).

## Startseite: `GET /feed`

Ort: `lat`/`lng` (optional `radiusKm`), sonst der Heimatort, sonst ganz Österreich.

```json
{ "version": 1, "today": "2026-11-30",
  "place": { "name": "Eisenstadt", "placeId": "g:10101", "source": "home" },
  "personalized": true,
  "sections": [ { "id": "for-you", "title": "Für dich",
      "scope": { "requestedKm": 15, "usedKm": 30, "widened": true, "level": "radius", "bundesland": null, "label": "im Umkreis von 30 km" },
      "events": [ { "...EventCard": "", "distanceKm": 12.4, "locationPrecision": "exact",
                    "reason": { "kind": "followed_artist", "label": "Du folgst Bilderbuch" } } ] } ] }
```

- Abschnitte in dieser Reihenfolge, leere fallen weg: `for-you` (angemeldet, mit
  Signalen, ab 3 Events), `near-today`, `near-weekend`, `popular` (nächste 14 Tage).
  Je höchstens 12 Events, kein Event zweimal, nie mehr als zwei derselben Kategorie
  hintereinander. Jeder Abschnitt wählt seinen Umfang selbst.
- `reason.kind`: `near`, `followed_artist`, `friends` (mit `count`),
  `similar_to_saved`, `interest`, `popular`. `label` ist die Zeile unter dem Event.
- „Für dich" ist regelbasiert: gefolgte Künstler, Freunde, Interessen, Kategorien
  gemerkter Events, „Mehr davon". Gemerkte Events selbst erscheinen dort nicht.
  „Weniger davon" blendet das Event überall aus und schiebt die Kategorie nach hinten.
- Freunde zählen wie in der Freunde-Zeile am Event (`/events/[id]/friends`, PR #503):
  wer in einer gemeinsamen Gruppe zum Event zugesagt hat. Gemerkte Events anderer
  bleiben privat. Im Feed steht nur die Zahl; Namen liefert die Freunde-Zeile. Heute
  hängt in Prod keine Gruppe an einem Event, der Grund `friends` kommt also noch nicht vor.
- Ohne Anmeldung dieselbe Antwort ohne `for-you`, Gründe nur `near` und `popular`.
  Angemeldete Antworten werden nicht gecacht: Feedback wirkt beim nächsten Abruf.

## Signale: `POST /signals`

```json
{ "consent": true, "deviceId": "a1b2c3d4e5f6", "events": [
  { "type": "event_impression", "eventIds": ["…uuid…"], "section": "near-today" },
  { "type": "event_open", "eventId": "…uuid…", "section": "for-you" },
  { "type": "event_dwell", "eventId": "…uuid…", "seconds": 42 },
  { "type": "event_hide", "eventId": "…uuid…", "section": "popular" } ] }
```

- **Nur mit Zustimmung** (Entscheidung 30.11.2026): ohne `consent: true` oder mit einem
  gespeicherten Nein im Konto (`trackingConsent: false` in `/me/preferences`) speichert der
  Server nichts und antwortet `{ accepted: 0, stored: false }`. „Weniger davon“ wirkt trotzdem.
- Antwort 202 `{ accepted, skipped, stored }`. Kaputte Ereignisse werden übersprungen, nicht der
  ganze Stapel. Höchstens 100 Ereignisse je Stapel, 30 Stapel je Minute.
- `deviceId`: 8 bis 64 Zeichen `[A-Za-z0-9_-]`, einmal je Installation erzeugen und
  behalten. Mit Token gehören die Signale dem Nutzer.
- `event_hide` eines angemeldeten Nutzers wirkt sofort als „Weniger davon".
- Abgelegt in `analytics_events` (neue Spalte `device_id`). Der Feed nutzt heute nur
  `event_hide`; Impressionen, Öffnungen und Verweildauer werden für ein späteres
  lernendes Modell gesammelt.

## Feedback und Zurücksetzen

- `POST /me/feedback { "eventId": "…uuid…", "kind": "less" | "more" }`, 404 bei
  unbekanntem Event. `DELETE /me/feedback?eventId=…` nimmt es zurück.
- `DELETE /me/signals`: löscht Feedback und die App-Signale des Nutzers. Heimatort,
  Interessen, gemerkte Events und gefolgte Künstler bleiben.

## Offen

- Datenschutz entschieden (30.11.2026, siehe `docs/app-api-launch.md`): Empfehlungen aus
  eigenen Aktionen ohne Nachfrage und abschaltbar, Verhaltens-Tracking nur mit Zustimmung.
  Aufbewahrung: Rohdaten in `analytics_events` löscht pg_cron nach 90 Tagen
  (`purge-analytics-raw`).
- Abschnitt 3 der Anforderung (Freunde am Event, Kartenausschnitt, Besetzung, einzelne
  Angaben der Smart-Suche, Alben löschen) kam parallel mit PR #503.

## Technik

- Umkreis und Feed rechnen über den Karten-Snapshot (`get_event_map_points`), den der
  Server zehn Minuten im Speicher hält; eine Anfrage kostet wenige Millisekunden und nur
  die gezeigten Karten fragen die Datenbank (Details je 48 Kurz-IDs).
- Code: `src/lib/app-api/near.ts` (Umkreis, Erweiterung, Sortierung),
  `near-events.ts`, `places.ts`, `preferences.ts`, `signals.ts`, `feedback.ts`,
  `feed.ts` (Planung, pur), `feed-signals.ts`, `snapshot.ts`.
- Tabellen: `user_preferences`, `user_event_feedback` (RLS, nur eigene Zeilen),
  Migration `20261130120000_app_personalisierung.sql`, in Prod ausgeführt.
