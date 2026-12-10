# App-API: Store-Pflichten zum Launch

Stand: 30. November 2026. Antwort auf `docs/uebergabe-lead-dev-launch.md` im App-Repo,
Abschnitte 2.4, 2.5 und 3 (die drei Blocker). Alle Pfade unter `/api/app/v1`, Anmeldung
mit `Authorization: Bearer <Zugangstoken>`.

## Entscheidungen des Betreibers (30.11.2026)

- Gruppen, die eine gelöschte Person angelegt hat, gehen an das Mitglied, das am
  längsten dabei ist; ohne andere Mitglieder werden sie gelöscht.
- Fotoalben: die eigenen Fotos der Person werden gelöscht (auch die Dateien); liegen
  dann noch Fotos anderer darin, geht das Album an eine dieser Personen, sonst wird es
  gelöscht.
- Meldungen prüft der Betreiber (Mail an die Betreiber-Adresse plus Liste unter
  `/admin/meldungen`). Zusage in der App: binnen 24 Stunden.

Am Abend desselben Tages dazu (Abschnitt 7 der Übergabe):

- **Tracking „gemischt“.** Empfehlungen aus eigenen Aktionen (Folgen, Merken,
  Interessen, Zusagen in Gruppen) laufen ohne Nachfrage und sind abschaltbar
  (`personalized`). Verhaltens-Tracking (gesehene Events, Verweildauer, Gerätekennung,
  Klick-Analyse) nur nach ausdrücklicher Zustimmung. **Für die App:** beim ersten Start
  fragen; Antwort angemeldet per `PATCH /me/preferences { trackingConsent }` speichern;
  `POST /signals` mit `consent: true` nur nach Ja; ohne Ja auch keine Klicks an
  `/api/analytics` senden und keine Gerätekennung erzeugen. Ohne Zustimmung speichert
  der Server nichts, ein gespeichertes Nein gilt immer; „Weniger davon“ wirkt trotzdem.
  `/api/analytics` prüft das seit 01.12.2026 selbst: die App schickt `client: "app"` und
  `consent: true` im Body. Eine Anfrage der App (`client: "app"` oder mit Bearer) ohne
  `consent: true` und jede mit `consent: false` wird nicht gespeichert (202
  `{ ok: true, stored: false }`), angemeldet zählt zusätzlich ein Nein im Konto. Für die
  Website ändert sich nichts.
- **Geburtsdatum nur für das Mindestalter 14.** Registrierung und Profil lehnen jüngere
  ab; die Datenbank auch (Trigger `profiles_mindestalter`). Beim Registrieren lehnt der
  Auth-Server ein Geburtsdatum unter 14 vorher ab (Hook `hook_before_user_created`,
  Migration `20261201130000`): HTTP 422 `{ "code": 422, "error_code": "unknown", "msg":
  "Mindestalter 14 Jahre" }`, kein Konto. Vorher kam HTTP 500 mit `code: "23514"`.
  **Für die App:** dieselbe
  Prüfung im Formular und der Hinweis „Wir nutzen dein Geburtsdatum nur, um das
  Mindestalter von 14 Jahren zu prüfen.“
- **Adresse gestrichen.** Straße und Land fragt niemand mehr ab. PLZ und Ort bleiben
  freiwillig als „Wohnort“, weil die Mails „Events in deiner Nähe“ sie nutzen; sobald
  diese auf den Heimatort (`/me/preferences`) umgestellt sind, fallen auch sie weg.
  **Für die App:** keine Adressfelder.
- **Nie Werbung als Mitteilung.** Die Hilfe sagt das zu.
- **„Tipp des Tages buchen“ nicht in der App** (Bezahlregeln der Stores); gebucht wird
  nur auf der Website. **Für die App:** den Knopf entfernen.
- **Datenschutzerklärung:** Entwurf der App-Abschnitte in
  `docs/entwurf-datenschutz-app.md`; live erst nach Prüfung und Freigabe.

## Anmeldung mit Apple (2.4)

Am Auth-Server eingeschaltet, Client-ID (Audience) ist die Bundle-ID `at.lasstreffen.app`.
Die App meldet sich mit dem ID-Token aus `expo-apple-authentication` an:

```ts
supabase.auth.signInWithIdToken({ provider: 'apple', token: credential.identityToken, nonce })
```

Wird beim Apple-Dialog ein gehashter `nonce` übergeben, muss der rohe Wert hier mit. Name und
E-Mail liefert Apple nur beim ersten Mal; danach greift „Profil vervollständigen".
Die Anmeldung mit Apple im Browser (Website) geht noch nicht: dafür braucht der Auth-Server
eine Services-ID und einen Schlüssel aus dem Apple-Developer-Konto des Betreibers.
Für Google per ID-Token (ohne Browser-Fenster) fehlen noch die Client-IDs der App für iOS
und Android; sie kommen in `GOTRUE_EXTERNAL_GOOGLE_CLIENT_ID` (Komma-Liste).

## Registrieren und Passwort ganz in der App (2.1, 2.3)

Der Auth-Server verschickt seit 30.11.2026 deutsche Mails mit sechsstelligem Code und zusätzlich
dem Link (Vorlagen `public/email-templates/auth/`). Code und Link gelten eine Stunde.

- **Bestätigung ist erzwungen** (`mailer_autoconfirm: false`): nach `signUp` gibt es keine
  Sitzung, bis die Adresse bestätigt ist.
  `supabase.auth.verifyOtp({ email, token, type: 'signup' })` löst den Code ein und liefert die
  Sitzung. Mit `options.emailRedirectTo: 'lasstreffen://auth/callback'` öffnet der Link in der
  Mail die App (die Adresse ist am Auth-Server erlaubt).
- **Passwort zurücksetzen:** `resetPasswordForEmail(email)`, dann
  `verifyOtp({ email, token, type: 'recovery' })` und `updateUser({ password })`.
- **Anmelden per Code** (optional): `signInWithOtp({ email, options: { shouldCreateUser: false } })`,
  dann `verifyOtp({ email, token, type: 'email' })`.
- **Mindestlänge** ist 8 Zeichen, am Auth-Server erzwungen (`weak_password`, 422) und auf der
  Website gleich.
- **Willkommens-Mail:** nach der Bestätigung `POST /api/auth/send-welcome` mit Bearer-Token;
  einmal je Konto, ein zweiter Aufruf antwortet `already_sent`.

## Konto löschen (2.5)

```
DELETE /me   { "confirm": "LÖSCHEN" }
→ 200 { "ok": true, "deleted": { "plans": 4, "saved": 31, "photos": 12, "messages": 50,
        "groupsTransferred": 1, "groupsDeleted": 0, "albumsTransferred": 0, "albumsDeleted": 1 } }
```

- Ohne das Wort im Body: 400. Danach ist das Token wertlos, die App meldet sich lokal ab.
- Gelöscht wird am Auth-Server; daran hängen Profil, Pläne, Gemerktes, Nachrichten,
  Freundschaften, Feed, Einstellungen und Feedback. Analytics bleiben ohne Personenbezug,
  Meldungen ohne Absender.
- Bis 30.11. ließ sich kein Konto mit einem Plan löschen (auch nicht über die Verwaltung):
  `plans.user_id` hatte keine Kaskade. Behoben in der Migration unten.

## Melden (3)

```
POST /reports   { targetType, targetId, reason, note?, block? }
→ 201 { "ok": true, "reportId": "…", "reviewWithinHours": 24, "blocked": false }
```

- `targetType`: `message`, `group_message`, `board_post`, `feed_post`, `feed_comment`,
  `photo`, `profile`, `group`. `targetId` ist die ID der Zeile (beim Profil die Nutzer-ID).
- `reason`: `harassment`, `spam`, `illegal`, `impersonation`, `other`. `note` bis 1000 Zeichen.
- Meldbar ist nur, was die Person sehen darf (sonst 404); eigene Inhalte: 400.
  Dieselbe offene Meldung ein zweites Mal: 200 mit derselben ID, keine zweite Mail.
- `block: true` blockiert zugleich die Person hinter dem Inhalt.
- Eine Kopie des Inhalts wird mit der Meldung gespeichert; der Betreiber entfernt den Inhalt
  oder lehnt die Meldung ab.

## Blockieren (3)

```
GET    /me/blocks            → { blocks: [{ userId, firstName, lastName, avatar, blockedAt }] }
POST   /me/blocks { userId } → 201
DELETE /me/blocks/{userId}   → 200
```

Durchgesetzt wird in der Datenbank, nicht in der App:

- Der Blockierende sieht von der blockierten Person keine Direktnachrichten, Gruppen-
  nachrichten, Pinnwand-Einträge, Feed-Beiträge, Kommentare, Fotos, Benachrichtigungen,
  Freundschaftsanfragen und Event-Einladungen mehr (auch über Realtime).
- Eine bestehende Freundschaft endet; Direktnachrichten gehen nur unter Freunden, also kommt
  nichts mehr an. Aufheben stellt die Freundschaft nicht wieder her.
- Die blockierte Person kann den Blockierenden nicht mehr in Gruppen aufnehmen (der Versuch
  scheitert mit einem allgemeinen Fehler). Sonst erfährt sie nichts: ihre eigenen
  Nachrichten und Anfragen sieht sie weiter.
- In gemeinsamen Gruppen bleiben beide Mitglied; nur die Inhalte sind ausgeblendet.

## Datenbank

Migration `20261130150000_konto_loeschen_melden_blockieren.sql`, in Prod ausgeführt:
Kaskade für `plans.user_id`, Tabellen `content_reports` und `user_blocks` (RLS, nur eigene
Zeilen), lesende Funktionen `blocked_by_me` und `has_blocked_me`, RESTRICTIVE-Policies auf
den Inhaltstabellen. Geprüft in einer zurückgerollten Transaktion: nach dem Blockieren sieht A
Nachricht, Anfrage und Benachrichtigung von B nicht mehr, B sieht die eigenen weiter.

## Rechtstexte (5.1)

```
GET /legal/{impressum|datenschutz|agb|quellen}
→ { "slug": "datenschutz", "title": "Datenschutzerklärung", "updatedAt": "2026-04-22",
    "intro": null, "sections": [{ "id": "1-verantwortlicher", "heading": "1. Verantwortlicher", "markdown": "…" }] }
```

- Quelle ist die Seite der Website: die API zerlegt deren HTML in Abschnitte. Eine Änderung
  an der Website gilt in der App, sobald sie deployt ist (Cache eine Stunde).
- Markdown: Absätze, `###` Zwischentitel, Listen mit `-`, Links (absolut), `**fett**`,
  Zeilenumbruch als zwei Leerzeichen am Zeilenende.
- `updatedAt` ist ein Tag (`YYYY-MM-DD`) oder ein Monat (`YYYY-MM`), wie auf der Seite angegeben.
- Links auf `…/impressum`, `…/datenschutz`, `…/agb`, `…/quellen` kann die App auf ihre
  eigenen Bildschirme umleiten.

## Hilfe und Kontakt (5.2)

```
GET  /help     → { faq: [{ id, question, answerMarkdown }], contactTopics: [{ id, label }] }
POST /contact  { topic, message, email?, device? }   → 202 { ok: true }
```

- `topic`: `event_error`, `account`, `notifications`, `other`. `message` 10 bis 4000 Zeichen.
- Angemeldet nimmt der Server die E-Mail des Kontos; ohne Anmeldung ist `email` Pflicht.
  Höchstens 5 Nachrichten je Stunde. Die Nachricht geht an die Support-Adresse.
- Die Antworten der Hilfe beschreiben, was die API tut (Ruhezeit, Prüffrist, Konto löschen);
  ändert sich eine Regel, ändert sich der Text ohne App-Update.

## Listen als Daten (5.3)

Neue Filter an `GET /events` (zusammen mit allen anderen Filtern, auch `lat`/`lng`):

| Filter | Bedeutung | Gleiche Menge wie auf der Website |
|---|---|---|
| `saison=<id>` | Saison-Tags, bis zum Ende der Saison | `/entdecken?saison=<id>` |
| `thema=dorffeste` | Fest-Tags, Fenster des Regals | `/entdecken?thema=dorffeste` |
| `placeId=<id>` | Ort aus `/places`: Gemeinde (`g:<gkz>`) über Name oder Haupt-PLZ, Bezirk (`b:…`) über den Bezirk, Wien (`g:90001`) über sein Bundesland | Gemeinde-Seite, „Alle anzeigen“ |

- Saison-IDs: `silvester`, `advent`, `halloween`, `fasching`, `winter`, `ostern`,
  `fruehling`, `sommer`, `herbst`. Ein eigenes `dateTo` geht dem Saisonende vor.
- 400 bei unbekannter ID, bei `saison` mit `thema` oder `tags`, bei `placeId` mit
  `placeName`, `placePostalCode`, `district(s)`, `bundeslands` oder einem anderen
  `bundesland`.
- **`/landing`:** `season.id` ist die Saison, `dorffeste.thema` das Thema. `morePath`
  und `path` bleiben nur zum Teilen.
- **Event-Detail:** `hubs[]` ist `{ kind: "gemeinde" | "bundesland", id, label, name, path }`;
  `name` ist der Ort allein („Ollersdorf im Burgenland“), `label` „Events in …“.
  Gemeinde: `GET /events?placeId=<id>`; Bundesland: `GET /events?bundesland=<id>`.
- **Blog:** der Block `cta` trägt `target`:
  - `{ kind: "events", query, view }`: `query` geht so an `GET /events`; `view: "map"`
    heißt, die Website zeigte dazu die Karte.
  - `{ kind: "festival", id }`: `GET /festivals/<id>`.
  - `{ kind: "web", url }`: keine Entsprechung in der App.

  Jeder Knopf, der eine Liste ergibt, ist ein gültiger Filter (Test
  `list-filters.test.ts` prüft alle Beiträge).

## E-Mail ändern (2.6)

Ganz über den Auth-Server, keine eigene Route:

1. `supabase.auth.updateUser({ email: neu }, { emailRedirectTo: 'lasstreffen://auth/callback' })`.
2. Der Server schickt **zwei** Mails (sicherer Wechsel, Standard von GoTrue): an die alte und an
   die neue Adresse, je mit eigenem sechsstelligem Code und Link, Betreff
   „Deine E-Mail-Adresse bei LassTreffen ändern" (Vorlage `email_change.html`).
3. `verifyOtp({ email: alt, token, type: 'email_change' })` und
   `verifyOtp({ email: neu, token, type: 'email_change' })`. Erst wenn beide bestätigt sind,
   gilt die neue Adresse; bis dahin steht sie in `getUser()` unter `new_email`.
4. Danach zieht ein Trigger `profiles.email` nach (Migration `20261201100000`), damit Mails der
   Website an die neue Adresse gehen.

**Abbrechen:** `DELETE /api/app/v1/me/email-change` (Bearer) → `{ ok: true, cancelled }`
(`cancelled: false`, wenn kein Wechsel lief). Löscht `new_email` und beide Codes (GoTrue hat
dafür keinen Aufruf; SQL-Funktion `cancel_email_change`, Migration `20261201120000`, nur mit
Service-Key). Danach `supabase.auth.refreshSession()`, dann fehlt `new_email` auch in der App.

Konten mit Google oder Apple: ein Wechsel ändert nur die Adresse des LassTreffen-Kontos, nicht
die Anmeldung bei Google oder Apple.

## Plan-Begleiter, Stufe 2 (6)

```
GET /api/app/v1/me/plans/{id}/companion      (Bearer)
→ { version: 1, planId, planDate, isToday, daysUntil, phase, eventId,
    timeline: [{ key: "leave"|"start"|"end", at, label, sub, state: "done"|"now"|"next"|"later" }],
    venue:   { name, address, postalCode, lat, lng, precision, parking: null, notes: null } | null,
    travel:  { from, fromPlace: { id, label } | null, mode, durationMin, distanceKm, leaveAt,
               source: "mapbox"|null, routeUrl } | null,
    weather: { at, tempC, precipProbability, precipMm, summary, source: "Open-Meteo" } | null,
    nearby:  [EventCard + distanceKm + locationPrecision],
    group:   { id, name, accepted, members: [{ id, firstName, avatarUrl, rsvp }] } | null }
```

Eigene Route neben `GET /me/plans/{id}`, weil sie Open-Meteo und Mapbox fragt; fällt ein Dienst
aus, fehlt nur sein Teil. Die App ruft sie am Plantag (`isToday`) und beim Öffnen des
Begleiters, gern alle paar Minuten; Wetter liegt 30 Minuten, die Route einen Tag im Cache.

- **Event des Ablaufs:** das früheste Event des Plans mit echter Uhrzeit am Plantag, sonst das
  erste. Platzhalter-Uhrzeiten (Mitternacht) gelten nicht als Uhrzeit: dann ist `timeline` leer
  und `phase` bleibt `before` bis zum Folgetag.
- **phase:** `before`, ab `leaveAt` `travel`, ab Beginn `live`, ab Ende `after` (ohne Ende der
  Quelle drei Stunden nach Beginn). Mit Uhrzeit zählt nur die Uhr: ein Event, das über
  Mitternacht läuft, bleibt am Folgetag `live` bis zu seinem Ende (`daysUntil` ist dann -1).
  `doors` kommt nicht vor: keine Quelle nennt den Einlass.
- **travel:** Fahrzeit über Mapbox Directions für Auto, Fahrrad und zu Fuß, wenn der Startort
  (`arrival_from`) eine Gemeinde aus `/places` trifft (gerechnet ab deren Mittelpunkt).
  `leaveAt` = Beginn minus Fahrzeit minus 10 Minuten. Öffis: keine Fahrzeit, `routeUrl` ist der
  ÖBB-Routenplaner; sonst Google Maps mit den Koordinaten des Orts. Anreise übersprungen:
  `travel` ist null. `fromPlace` nennt die Gemeinde, ab der gerechnet wurde.
- **Startort (`arrival_from`)** beim Speichern über `POST /api/plans` und `PATCH /api/plans/{id}`:
  Freitext oder die ID einer Gemeinde aus `/places` (`g:<gkz>`). Eine ID speichert der Server als
  deren `label` („Mühldorf · Kärnten“), daraus findet die Route genau diese Gemeinde wieder;
  ein `label` aus `/places` direkt geht genauso. Unbekannte ID: 400 `invalid arrival_from`.
  Mühldorf, Warth und Krumbach gibt es je zweimal, der Name allein nimmt die erste. Angezeigt
  wird „Mühldorf, Kärnten“ (Website, `modules[].sub`, `timeline[].sub`).
- **weather:** Vorhersage für die Stunde des Beginns (ohne Uhrzeit 19 Uhr), bis 15 Tage voraus.
- **nearby:** bis 6 Events am selben Tag im Umkreis von 5 km, nächste zuerst, ohne die des Plans.
- **group:** eine Gruppe, in der du Mitglied bist und die an einem Event des Plans hängt
  (`groups.linked_event_id`). Ungelesene Nachrichten zählt der Server nicht (es gibt keinen
  Lesestand je Gruppe).
- **Nicht im Bestand:** Einlass, Parken, Hinweise zum Ort (`parking`, `notes` immer null).
- **Sperrbildschirm bei geschlossener App** (Token der Live-Aktivität, Aktualisierung über APNs)
  ist nicht gebaut; kommt mit dem iOS-Start.

## Links öffnen die App (5.4)

`/.well-known/assetlinks.json` und `/.well-known/apple-app-site-association` sind gebaut
(`src/lib/app-api/app-links.ts`) und antworten 404, bis die Schlüssel in der Umgebung des
Servers stehen: `APP_ANDROID_CERT_SHA256` (SHA-256 des Signaturschlüssels aus der Play Console;
mehrere mit Komma, z. B. zusätzlich der Upload-Schlüssel) und `APP_IOS_TEAM_ID`. Paket bzw.
Bundle `at.lasstreffen.app`. iOS-Pfade: `/events/*`, `/kuenstler/*`, `/festivals/*`,
`/aktivitaet/*`, `/blog/*`, `/join/*`, `/plan/*`, jeweils auch unter `/en`. Ohne `/auth/*`:
die Website braucht `/auth/callback`, `/auth/reset-password` und `/auth/spotify/callback` selbst,
die Mails des Auth-Servers öffnen die App über `lasstreffen://auth/callback`. Android führt die
Pfade in den `intentFilters` der App (mit `autoVerify`).

**Event über die Adresse:** Event-Links tragen keine Kennung. Die App fragt

```
GET /api/app/v1/events/resolve?path=/events/{plz-ort}/{datum}/{slug}
→ 200 { id, path } | 400 (keine Event-Adresse) | 404
```

`path` darf die ganze Adresse sein (`https://lasstreffen.at/en/events/…?utm=…`), alle drei
Formen der Website gehen (auch ältere mit Kurz-ID). Dieselbe Auflösung wie die Detailseite: eine
Dublette liefert ihren Primary, zurückgehaltene Events und andere Länder 404. Danach
`GET /events/{id}`. `path` in der Antwort ist die heutige Adresse (zum Teilen).

## Countdown im Plan

`target` von `GET /me/plans/{id}` ist der Beginn des frühesten Events mit echter Uhrzeit,
sonst 19 Uhr Wiener Zeit am Plantag. Mitternacht als Platzhalter zählt nicht (vorher zeigte der
Countdown dann ab etwa 1 Uhr „Live“). Dieselbe Regel nutzt die Plan-Seite der Website und der
Versand der Erinnerungen (`planCountdownTarget`, `earliestPlanEvent` in `src/lib/push/rules.ts`):
hat ein Plan einen Platzhalter und ein Event mit Uhrzeit, hängt „In 3 Stunden“ am zweiten.

## Noch offen aus der Übergabe

Schlüssel für die Links (5.4), Aktualisierung des Begleiters auf dem Sperrbildschirm über APNs.

**Ortsliste langsam (Rückfrage 10):** am 01.12.2026 vom Internet aus gemessen antwortet
`GET /events?placeId=…` in 0,2 bis 0,7 s, auch für Gemeinden, die vorher niemand abgefragt hat
(13 Messungen, darunter Bezirk und `sort=date`). Die zehn Sekunden im Emulator ließen sich am
Server nicht wiederfinden: das Zugriffsprotokoll hält nur Bot-Verkehr. Für einen Befund braucht
es Uhrzeit und vollständige Adresse eines langsamen Abrufs.
Mitteilungen: `docs/app-api-push.md`.
