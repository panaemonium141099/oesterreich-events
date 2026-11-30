# Entwurf: Datenschutzerklärung, Ergänzung für die App

**Status: Entwurf, nicht rechtlich geprüft. Nicht veröffentlichen, bevor der Betreiber
(am besten mit juristischer Prüfung) ihn freigegeben hat.** Stand 30.11.2026.

Grundlage ist ausschließlich, was der Code der App-API tut (Verträge in
`docs/app-api-personalisierung.md`, `docs/app-api-launch.md`, `docs/app-api-push.md`).
Die Abschnitte sollen in die bestehende Datenschutzerklärung
(`src/app/[locale]/datenschutz/page.tsx`) eingefügt werden; die App liest sie von dort
(`/api/app/v1/legal/datenschutz`). Punkte, die eine Entscheidung oder Prüfung brauchen,
stehen am Ende.

---

## Die LassTreffen-App

Die App „LassTreffen" für Android (später iOS) nutzt dieselben Konten und Daten wie die
Website. Zusätzlich zu den oben beschriebenen Verarbeitungen gilt für die App:

### Konto und Anmeldung

- **Registrierung mit E-Mail:** Vorname, Nachname, E-Mail-Adresse, Passwort (nur
  verschlüsselt gespeichert), Geburtsdatum, freiwillig Telefonnummer, Zustimmung zu den
  AGB, freiwillig Newsletter. Zur Bestätigung der E-Mail-Adresse und zum Zurücksetzen des
  Passworts schicken wir einen sechsstelligen Code per E-Mail; er gilt eine Stunde.
- **Geburtsdatum:** Wir verwenden es ausschließlich, um zu prüfen, dass du mindestens 14
  Jahre alt bist. Für keinen anderen Zweck.
- **Anmeldung mit Google oder Apple:** Wir erhalten von Google bzw. Apple deinen Namen,
  deine E-Mail-Adresse und eine Kennung deines Kontos dort. Apple übermittelt Name und
  E-Mail nur bei der ersten Anmeldung; du kannst bei Apple eine weitergeleitete Adresse
  wählen.
- **Wohnort (freiwillig):** PLZ und Ort, nur für E-Mails mit Veranstaltungen in deiner
  Nähe. Straße und Hausnummer fragen wir nicht ab.
- Rechtsgrundlage: Vertragserfüllung (Art. 6 Abs. 1 lit. b DSGVO).

### Standort und Heimatort

- Wenn du den Standort freigibst, schickt die App deine Position an unseren Server, um
  Veranstaltungen in deiner Nähe zu finden und die Entfernung anzuzeigen. Die Position
  wird dafür verwendet und **nicht gespeichert**.
- Als **Heimatort** speichern wir nur die Gemeinde (ihren Mittelpunkt), nie deinen genauen
  Standort, dazu den gewählten Umkreis und deine Interessen (Kategorien).
- Rechtsgrundlage: Einwilligung über die Standortfreigabe deines Geräts (Art. 6 Abs. 1
  lit. a DSGVO), widerrufbar in den Einstellungen des Geräts; Heimatort und Interessen:
  Vertragserfüllung.

### Empfehlungen („Für dich")

- Die Auswahl entsteht aus dem, was du selbst in der App tust: Künstler, denen du folgst,
  gemerkte Veranstaltungen, deine Interessen, Zusagen von Freunden in gemeinsamen Gruppen
  und deine Rückmeldungen „Mehr davon" / „Weniger davon". Unter jeder Empfehlung steht
  der Grund.
- Du kannst die Personalisierung in den Einstellungen abschalten und alle Rückmeldungen
  löschen („Personalisierung zurücksetzen").
- Rechtsgrundlage: berechtigtes Interesse (Art. 6 Abs. 1 lit. f DSGVO) an passenden
  Vorschlägen; du kannst jederzeit widersprechen, indem du die Personalisierung abschaltest.

### Nutzungsauswertung (nur mit deiner Zustimmung)

- Nur wenn du beim ersten Start zustimmst, erfasst die App, welche Veranstaltungen du
  gesehen und geöffnet hast (mit dem Bereich der App, aus dem du kamst), wie lange du eine
  Veranstaltung angesehen hast, und Klicks in der App. Dafür erzeugt die App eine zufällige
  Gerätekennung, die auf deinem Gerät bleibt.
- Gespeichert werden außerdem ein gekürzter Hash deiner IP-Adresse und die Kennung deines
  Browsers bzw. der App (User-Agent). Bist du angemeldet, ordnen wir die Daten deinem Konto
  zu.
- Die Rohdaten löschen wir nach **90 Tagen**.
- Ohne Zustimmung speichert unser Server keine dieser Daten. Du kannst die Zustimmung in
  den Einstellungen jederzeit widerrufen.
- Rechtsgrundlage: Einwilligung (Art. 6 Abs. 1 lit. a DSGVO, § 165 Abs. 3 TKG 2021).

### Mitteilungen aufs Handy (Push)

- Wenn du Mitteilungen erlaubst, speichern wir ein Push-Token deines Geräts, die
  Plattform (Android/iOS), die App-Version und optional die Gerätekennung.
- Wir schicken Erinnerungen an deine Pläne und gemerkten Veranstaltungen, neue Termine von
  Künstlern, denen du folgst, und Neues von Freunden und Gruppen. Zwischen 22 und 6 Uhr nur
  Erinnerungen an Pläne. **Werbung schicken wir nie als Mitteilung.**
- Für den Versand nutzen wir den Dienst **Expo** (650 Industries, Inc., USA) und **Firebase
  Cloud Messaging** von Google (Android) bzw. den **Apple Push Notification Service** (iOS).
  Diese erhalten das Token und den Inhalt der Mitteilung.
- Beim Abmelden in der App wird das Gerät entfernt; Mitteilungen kannst du in den
  Einstellungen der App oder des Geräts abschalten.
- Rechtsgrundlage: Einwilligung (Art. 6 Abs. 1 lit. a DSGVO) über die Mitteilungs-Freigabe.

### Melden und Blockieren

- Meldest du einen Inhalt, speichern wir die Meldung (Grund, freiwillige Notiz), wer
  gemeldet hat, die betroffene Person und eine Kopie des gemeldeten Inhalts, damit wir ihn
  prüfen können, auch wenn er gelöscht wird. Wir prüfen Meldungen binnen 24 Stunden.
- Blockierst du jemanden, speichern wir das, damit Inhalte dieser Person für dich
  ausgeblendet bleiben. Die Person erfährt es nicht.
- Rechtsgrundlage: berechtigtes Interesse (Art. 6 Abs. 1 lit. f DSGVO) an einem sicheren
  Umgang; Pflichten der App-Stores.

### Kontakt aus der App

- Schreibst du uns über „Kontakt", übermitteln wir Thema, Nachricht, deine E-Mail-Adresse
  (bei Anmeldung die deines Kontos) und optional Angaben zu deinem Gerät per E-Mail an
  unseren Support.

### Konto löschen

- Du kannst dein Konto in der App löschen. Gelöscht werden Profil, Pläne, gemerkte
  Veranstaltungen, Nachrichten, Fotos, Freundschaften, Einstellungen, Rückmeldungen und
  Push-Geräte. Gruppen und Fotoalben, in denen noch andere sind, gehen an ein anderes
  Mitglied, damit deren Inhalte erhalten bleiben. Nutzungsdaten bleiben ohne Bezug zu dir
  bis zur Löschfrist bestehen; Meldungen, die du abgegeben hast, bleiben ohne Absender.

### Dienstleister (zusätzlich zur Website)

| Dienst | Zweck | Sitz |
|---|---|---|
| Expo (650 Industries, Inc.) | Versand von Mitteilungen, App-Builds | USA |
| Google Firebase Cloud Messaging | Zustellung von Mitteilungen an Android | USA / EU |
| Apple (APNs, Anmeldung mit Apple) | Mitteilungen an iOS, Anmeldung | USA / Irland |
| Google (Anmeldung mit Google) | Anmeldung | USA / Irland |
| Brevo, Resend | Versand von E-Mails (Codes, Kontakt) | EU / USA |
| Hetzner Online | Server und Datenbank | Finnland (EU) |
| Cloudflare | Schutz und Auslieferung der Website und API | USA / EU |

---

## Zu prüfen oder zu entscheiden (nicht Teil des Textes)

1. **Drittlandübermittlung:** Für Expo, Google, Apple, Resend und Cloudflare die
   Rechtsgrundlage nennen (EU-US Data Privacy Framework oder Standardvertragsklauseln) und
   prüfen, ob Auftragsverarbeitungsverträge abgeschlossen sind.
2. **Server-Protokolle:** Anfragen mit Standort enthalten die Koordinaten in der Adresse
   (`?lat=…&lng=…`). Ob und wie lange Caddy, Cloudflare und Next.js diese protokollieren,
   ist nicht geprüft; gegebenenfalls Protokolle kürzen oder die Aufbewahrung nennen.
3. **Aufbewahrung von Meldungen und Blockierungen:** keine Löschfrist festgelegt.
4. **Website:** Die Website sendet Klicks ohne eigene Zustimmung an dieselbe
   Auswertung (`/api/analytics`); prüfen, ob die bestehende Einwilligungslösung der Website
   (Google-Banner für AdSense) das abdeckt.
5. **Erkannter Standort aus der IP-Adresse:** `/api/auth/detect-location` speichert bei
   angemeldeten Website-Nutzern Ort und Koordinaten aus der IP-Adresse
   (`profiles.detected_*`) für die Nähe-Mails, laut Code „ohne Zustimmung". Prüfen, ob das
   gedeckt ist, und in der Erklärung nennen.
6. **Alter:** Konten unter 14 Jahren sind ausgeschlossen. Neun bestehende Profile haben ein
   Geburtsdatum unter 14 (acht mit Jahr 2026, eines 2019, vermutlich Fehleingaben);
   Umgang damit entscheiden.
7. **Datenschutz-Angaben in den Stores** (Google Play „Datensicherheit", Apple
   „Datenschutz-Etiketten") aus diesem Text ableiten.
