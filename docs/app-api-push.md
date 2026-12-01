# App-API: Mitteilungen aufs Handy (Push)

Stand: 30. November 2026. Antwort auf Abschnitt 4 der Launch-Übergabe der App
(`docs/uebergabe-lead-dev-launch.md` im App-Repo). Anmeldung mit `Authorization: Bearer …`.

## Entscheidungen des Betreibers (30.11.2026)

- Ruhezeit **22 bis 6 Uhr** (Wiener Zeit): dann geht nur der Plan raus, alles andere
  kommt um 6 Uhr.
- Zuerst Android (Play Store). iOS-Geräte werden angenommen und gespeichert, aber erst
  beliefert, wenn der APNs-Schlüssel da ist (Schalter `PUSH_IOS=on` am Server).

## Gerät anmelden

```
POST   /api/app/v1/me/devices   { token, platform: "ios" | "android", deviceId?, appVersion? }
→ 201 { "ok": true, "pushActive": true }        (iOS vorerst false)
GET    /api/app/v1/me/devices   → { devices: [{ token, platform, appVersion, lastSeenAt, active }] }
DELETE /api/app/v1/me/devices/{token}            (beim Abmelden, Token URL-kodiert)
```

- `token` ist das Expo-Push-Token (`ExponentPushToken[…]`). Bei jedem App-Start erneut
  schicken; ein Token gehört immer nur einem Konto (Anmelden eines anderen Kontos auf dem
  Gerät übernimmt es).
- Meldet Expo ein Token als ungültig (`DeviceNotRegistered`), schaltet der Server es ab;
  die App meldet es beim nächsten Start neu an.

## Was geschickt wird

Jede Mitteilung gehört zu genau einer Zeile in `notifications`: Handy und Glocke zeigen
dasselbe. Der Server schickt jede Minute, was neu ist (höchstens 24 Stunden alt).

| Kanal (`channelId`) | Arten | Beispiel |
|---|---|---|
| `plan` | `plan_reminder_7d`, `plan_reminder_1d`, `plan_reminder_3h` | „In 3 Stunden: Seiler und Speer" |
| `erinnerung` | `saved_event_reminder_7d`, `saved_event_reminder_1d` | „Morgen: Adventmarkt …" |
| `kuenstler` | `spotify_match` | neuer Termin eines gefolgten Künstlers |
| `sozial` | alles andere (Anfragen, Gruppen, Nachrichten, Einladungen) | „Anna ist dabei" |

Die App legt diese vier Android-Kanäle an. Jede Nachricht trägt `title`, `body`,
`channelId`, `badge` (Zahl der ungelesenen) und

```json
"data": { "notificationId": "…", "target": { "kind": "group", "id": "…", "path": "/groups/…" } }
```

`target.kind`: `event`, `plan`, `artist` (id = Slug), `group`, `chat` (id = Person),
`friends`, `feed_post`, `memory`; `target` ist null, wenn kein Ziel erkennbar ist (dann die
Glocke öffnen).

## Plan-Erinnerungen vom Server

Für Pläne mit gesetzten Schaltern `reminder_7d`, `reminder_1d`, `reminder_3h` legt der
Server die Erinnerungen selbst an (auch für Pläne von der Website):

- 7 Tage vorher um 10 Uhr, am Vortag um 18 Uhr,
- 3 Stunden vor dem frühesten Event des Plans (ohne bekannte Uhrzeit: am Plantag um 9 Uhr;
  Mitternacht als Platzhalter zählt nicht als Uhrzeit).

`GET /me/plans` und `GET /me/plans/{id}` liefern dieselben Zeitpunkte und Texte: `reminders[]`
mit `{ key, at, label, title, body, past }` und `nextReminder` (die nächste noch nicht fällige,
sonst null). Eine Regel für alle (`planReminderSchedule` in `src/lib/push/rules.ts`); vorher
rechnete die API „Beginn minus 7 Tage / 1 Tag“.

**Die App plant Plan-Erinnerungen nicht mehr selbst**, sonst kommen sie doppelt. Wer keine
Mitteilungen erlaubt, sieht sie in der Glocke.

## Glocke

```
GET   /api/app/v1/me/notifications[?before=<ISO>]
→ { notifications: [{ id, type, title, body, read, createdAt, target }], unread, nextBefore }
PATCH /api/app/v1/me/notifications  { ids: [...] } oder { all: true }   → gelesen
```

`target` wie oben: die App muss `action_url` nicht mehr selbst übersetzen.

## Einstellungen

`GET/PUT /api/notifications/preferences` (wie bisher, mit Bearer) kennt zwei neue Felder:
`channel_push` (Mitteilungen aufs Handy, Standard an) und `social_enabled` (soziale
Mitteilungen, Standard an). Beide ändern sich nur, wenn sie im Body stehen.

## Betrieb

- Versand: `GET /api/cron/push-dispatch` (Bearer `CRON_SECRET`), systemd
  `lt-cron@push-dispatch.timer` jede Minute. Code `src/lib/push/`.
- Tabellen `push_devices`, `push_deliveries` (Migration `20261130180000_app_push.sql`).
- Timer auf dem Server: `/etc/systemd/system/lt-cron@push-dispatch.timer` mit
  `OnCalendar=*-*-* *:*:00` (Dienst `lt-cron@.service` wie die übrigen Crons), aktiv seit
  30.11.2026. Ende-zu-Ende geprüft mit einem erfundenen Token: Expo antwortet
  `DeviceNotRegistered`, der Server schaltet das Gerät ab.
- `notifications.type` hat eine feste Liste erlaubter Arten
  (`20261130190000_notifications_arten.sql`, Wächter `notification-types.test.ts`):
  eine neue Art dort ergänzen, sonst scheitert das Anlegen still.
- Expo: ohne Zugangsschlüssel; ist im Expo-Konto „Enhanced Security" an, gehört
  `EXPO_ACCESS_TOKEN` in die Umgebung des Servers. Die FCM-Zugangsdaten (Android) hinterlegt
  die App-Seite bei EAS.
