# Google-Werbung auf lasstreffen.at

Stand 2026-12-31. Dieses Repo ist öffentlich: Einnahmen, Kontodaten, Grenzwerte
der Bot-Erkennung und Befunde zu Lücken gehören nicht hierher. Grenzwerte
stehen in der Datenbank (`ops_private_config`), Berichte lokal in `reports/`.

## Grundsätze

1. Ohne ausdrückliches Ja gibt es keine Werbung. Fehler, Zeitablauf und
   unbekannte Seiten sind ein Nein. Ist nur die Datenbank kurz weg, gilt
   höchstens zehn Minuten der letzte Stand.
2. Entschieden wird, bevor irgendetwas von Google lädt.
3. Ein Nein sperrt niemanden aus, die Seite erscheint nur ohne Werbung.
4. Nur manuelle Blöcke. Auto-Anzeigen sind im AdSense-Konto aus und bleiben es
   bis zu einer ausdrücklichen Freigabe durch den Betreiber.
5. Kein automatisches Neuladen, keine Änderung an Googles Rahmen, keine eigene
   Erfassung von Klicks auf Anzeigen.
6. Automatisierte Tests laden nie echte Werbung, sondern Attrappen.

## Lebenszyklus eines Blocks

| Schritt | Wo | Danach |
|---|---|---|
| 1. Block im Code freigegeben, Seite geeignet | `AdSlot`, `ad-units.ts` | sonst kein Element im Dokument |
| 2. Echte Adresse, gelistete Seite, kein fremder Rahmen, keine gemeldete Automation | `environment.ts` | sonst keine Serverfrage |
| 3. Vom Browser bestätigte Bedienung und Mindestzeit sichtbar | `human-gesture.ts` | sonst passiert nie etwas |
| 4. Serverentscheidung `/api/me/ads` | `server/eligibility.ts` | sonst kein Container, kein Skript |
| 5. Feste Fläche reservieren, nur unterhalb des Bildes | `AdSlot` | liegt die Stelle schon im Bild, entfällt die Anzeige |
| 6. Kurz vor dem Bild: Adresse erneut prüfen, ein älteres Ja erneuern, Google-Skript laden, genau eine Initialisierung | `AdSlot`, `google-script.ts` | Nein: Fläche weg wie bei Schritt 7 |
| 7. `data-ad-status` lesen | `AdSlot` | leer: Fläche weg, solange sie unterhalb des Bildes liegt, sonst bleibt der Platz |

Reihenfolge der Serverprüfung: Build, Adresse, Positivliste, Gerätecookie,
Konto, Automation, Schalter, erkannte Bot-Wellen, Häufigkeit je Adresse.
Werbefreiheit steht vor allem, was von der Datenbank abhängt.

**Ein Dokument, eine Seite.** Ein geladenes Skript bleibt bei Client-Navigation
im Browser. Hat ein Dokument das Google-Skript geladen, macht `AdsDocumentGuard`
jeden Wechsel auf einen anderen Pfad zur vollen Seitenladung: bei Links, bevor
gewechselt wird. Bei Zurück und `router.push` (Suche, Sprachwechsel) erscheint
die neue Seite einen Moment im alten Dokument und lädt sofort neu; das ist einer
der Gründe, warum Auto-Anzeigen aus bleiben. Ohne Skript, also auf
fast allen Seiten, bleibt die Navigation wie sie ist.

**Größe.** 336x280, auf schmalen Geräten 300x250, als Inline-Stil am `<ins>`,
ohne `data-ad-format` und `data-full-width-responsive` (Google: feste Größen,
Hilfeartikel 9183363). Damit ändert Google die Höhe nicht.

## Wo Werbung laufen darf

Nur `src/lib/ads/ad-units.ts`, auch unter `/en`. Der Betreiber hat am
2026-12-31 Werbung auf allen Inhaltsseiten außer der Startseite freigegeben. Je
Seite steht genau ein Block. Jede andere und jede neue Seite ist werbefrei.
Wächter: `src/__tests__/lib/ads/ad-units.test.ts`.

| Block | Seiten | Stelle |
|---|---|---|
| `event` | `/events/…` (nur kommende Termine) | nach der Erinnerung, vor „Ähnliche Events" |
| `blog` | `/blog/[slug]` | nach dem Hauptteil |
| `aktivitaet` | `/aktivitaet/[slug]` (nur indexierbare) | nach der Buchungsbox |
| `uebersicht` | Bundesland, Stadt, Gemeinde, Thema, Was tun, Studenten, `/entdecken` | zwischen den Regalen und der vollständigen Liste; ohne Regale nach der Liste |
| `uebersicht` | `/aktivitaeten`, `/festivals`, `/blog` | nach der zwölften Karte bzw. nach dem Aufmacher |
| `uebersicht` | `/festivals/[slug]`, `/artists`, `/kuenstler/[slug]`, `/venues/[id]`, `/wo-ist-was-los` | zwischen zwei Abschnitten |

Übersichten mit weniger als `AD_MIN_ITEMS` Einträgen bleiben frei. Bewusst ohne
Werbung: Startseite, Karte (Vollbild-Werkzeug, jeder Wisch läge neben der
Anzeige), `/was-tun` (reine Linkliste), Anmeldung, Konto, Formulare, Pläne,
Gruppen, Preisseiten, Rechtsseiten, Fehlerseiten.

**Abstand gegen Fehlklicks.** Der Block hält 80 px zum nächsten antippbaren
Element, oben und unten, und steht nie zwischen Filter und Ergebnis. Solange er
näher als 160 px am Bild ist, blendet `data-ad-near` am `<html>` die schwebende
Ticket-Leiste der Event-Seite aus (`globals.css`). Nach jedem Umbau einer Seite
neu messen.

lasstreffen.de baut ohne `NEXT_PUBLIC_ADS_ENABLED` und hat keine Werbung. Für
eine spätere Werbung dort: eigene Slots, eigene Freigabe, `HOME_COUNTRIES` prüfen.

## Schalter

| Ebene | Ort | Wirkt |
|---|---|---|
| Notaus und je Block | `/admin/werbung` (Tabelle `ad_config_versions`, nur anhängend) | binnen einer Minute |
| Freigabe eines Blocks | `released` in `ad-units.ts` | mit dem Deploy |
| Alles, auch der Code dazu | `NEXT_PUBLIC_ADS_ENABLED` in `.env.master` | mit dem nächsten Build |

Jede Änderung ergibt eine Zeile mit Notiz, Kontostand und Softwarestand; die
Tagessummen verweisen darauf. Änderungen im AdSense-Konto deshalb ebenfalls als
Zeile eintragen; ob Google gerade einschränkt, ist dort ein eigenes Kästchen.
Offene Seiten folgen einem Schalter nach rund drei Minuten. Fehlt die Tabelle, läuft keine Werbung.

Notaus ohne Website:

```sql
insert into ad_config_versions (flags, account, note)
select '{"global": false}', account, 'Notaus' from ad_config_versions order by valid_from desc, id desc limit 1;
```

## Werbefreie Geräte und Konten

- Konten: Schalter unter `/admin/users`; Rollen god und admin immer.
- Geräte: signiertes HttpOnly-Cookie `lt_werbefrei` (400 Tage, nur das
  Ausstellungsdatum). Setzt der Server, sobald ein werbefreies Konto angemeldet
  ist, und über einen Link aus `/admin/werbung`, der sieben Tage gilt. Es bleibt
  nach dem Abmelden und gilt je Browser, also Handy und PC einzeln öffnen.
- Alle Geräte abmelden: `ADS_DEVICE_SECRET` in `.env.master` neu setzen (ohne
  diesen Wert dient `CRON_SECRET`; ein Wechsel dort verwirft die Cookies auch).
  Ein einzelnes Gerät lässt sich nur dort zurücknehmen: Cookies der Website löschen.
- Entwicklung, Vorschau und Testläufe scheitern an der Adresse, nicht an der
  Browser-Kennung. Eigene Testläufe gegen die echte Website trotzdem nur auf
  einem werbefreien Gerät.

## Begriffe und Messung

| Begriff | Bedeutung | Quelle |
|---|---|---|
| Versuch | unser Aufruf von `adsbygoogle.push` | Event `ad_request` |
| Zustand | weitester beobachteter Schritt je Seitenaufruf | Event `ad_view` (`reasons.ts`) |
| gefüllt, leer | dokumentiertes Attribut `data-ad-status` | Event `ad_view` |
| Anzeigenanfrage, Impression, Klick | zählt nur Google | AdSense-Bericht |

`ad_view` läuft über die eigene Domain (`/api/analytics`) und damit meist auch
mit Werbeblocker, einzelne Filterlisten sperren auch das. Es trägt eine
Zufalls-ID, die nur für diesen Seitenaufruf gilt.

`rollup_ads_day()` verdichtet täglich um 02:20 UTC nach `ad_daily` (Seitentyp,
Konfiguration, Softwarestand, Gerät, Land, Quelle, Bot-Klasse), bevor die
Rohdaten nach 90 Tagen gelöscht werden. Summen bleiben 36 Monate. Sie enthalten
keine IP-Hashes, Sitzungen oder Konten. Tage sind Wiener Kalendertage; die
Zeitzone der AdSense-Berichte beim Vergleichen beachten.

## Bot-Abwehr und Überwachung

- `docs/ops/cloudflare/traffic-audit.py` läuft alle zwei Stunden und stuft
  Kennungen ein: Beobachtung, Werbung aus, Schutz. Die ersten beiden sperren
  niemanden aus. Erst „Schutz" legt eine Cloudflare-Regel an. Verifizierte
  Suchmaschinen sind immer ausgenommen. Besucher aus der Suche werden nicht
  aufgehalten, mit einer Ausnahme seit 2026-12-28: Für die Kennung einer Welle
  in der Stufe „Schutz" mit Google-Referrer gilt die Challenge außerhalb von
  AT, DE und CH auch mit Referer (ein echter Besucher löst sie einmal und ist
  durch). Löst die Welle selbst die Challenge, sperrt der Audit die Kennung
  dort nach einem ganzen Fenster unter der Challenge von selbst; daheim bleibt
  sie frei. Seit 2026-12-31 gelten Sperre und Challenge einer Kennung im
  Ausland auch dann, wenn der Referer die eigene Website ist (ein Crawler
  schickte ihn mit, um an der Regel vorbeizukommen). Daheim bleibt es beim
  leeren Referer. Die Tabelle `traffic_signatures` liest
  auch die Werbeentscheidung.
- `/api/cron/ads-monitor` (Timer `lt-cron@ads-monitor`, täglich) vergleicht den
  Vortag mit den Tagen davor und mailt nur bei Auffälligkeiten. Alle Schwellen
  sind interne Hinweise, keine Grenzwerte von Google. Er meldet auch, wenn der
  Traffic-Audit nicht mehr läuft. Den Audit-Lauf selbst mailt das Skript bei
  einem Abbruch.
- Liefert Google nach schwachen Tagen wieder aus, schickt derselbe Lauf einmal
  die Mail „Google liefert wieder Werbung aus" (`deliveryResumed`). Maßstab ist
  der eigene Anteil gefüllter Flächen, nicht der Hinweis im Konto: Der war Ende
  Dezember 2026 weg, ohne dass mehr ausgeliefert wurde.
- Die AdSense Management API ist nicht angebunden. Sie liefert Berichtsdaten,
  aber keine Angaben zu Einschränkungen, und verlangt eine eigene
  OAuth-Freigabe durch den Kontoinhaber. Bei Bedarf nur Scope `adsense.readonly`.

## Einwilligung

Die Abfrage kommt von Googles zertifizierter Meldung und erscheint erst dort, wo
Google geladen wird, also kurz vor der ersten Anzeige. Der Widerruf steht auf der
Datenschutzseite (`AdConsentReset`): Er löscht die Einwilligungs- und
Werbe-Cookies unserer Domain, ohne dort ein Google-Skript zu laden.

`ad_view` führt den Stand der Einwilligung nur zur Auswertung mit
(`consent-state.ts`, Abfrage über `addEventListener`). Messungen vor dem
28.12.2026 stehen alle auf `unbekannt`, die Abfrage bekam bis dahin keine Antwort.

## Nach einem Deploy

Offene Tabs behalten das alte Bundle, und Blogartikel dürfen Browser einen Tag
lang zwischenspeichern (`next.config.ts`). Eine Änderung an der Werbung gilt
deshalb erst zwei Tage nach dem Deploy als vollständig; Vergleiche in
`ad_daily` über `release` trennen.

## Phasen

Eine Phase beginnt erst mit einem Tag ohne Einschränkung im Konto und mit einer
Zeile in `ad_config_versions`. Während einer Phase ändert sich an der Werbung
nichts anderes. Kommt eine Einschränkung, gilt der Ablauf unten.

**2026-12-31:** Der Betreiber hat Phase 1 vorzeitig beendet und den Event-Block
samt Übersichten zusammen freigegeben. Welcher Block bei einer neuen
Einschränkung beteiligt war, lässt sich dadurch nur noch über die Berichte je
Block eingrenzen. Anker, Vignette und Auto-Anzeigen sind nicht freigegeben.

| Phase | Dauer | An | Entscheidung danach |
|---|---|---|---|
| 0 | bis zur Freischaltung durch Google | Blog, Aktivität (liefern kaum aus) | Freischaltung abwarten, nichts ändern |
| 1 | 30 Tage | Blog, Aktivität | frei geblieben: Phase 2 möglich |
| 2 | 30 Tage | dazu nur der Event-Block | frei geblieben: Block unkritisch |
| 3 | je 30 Tage | ein weiteres Format je Phase | Anker und Vignette nur nach eigener Entscheidung |

Jede Phase braucht die Freigabe des Betreibers. Eine freie Phase belegt nicht,
dass ein Format die frühere Ursache war; sie zeigt nur, dass es in dieser Zeit
kein Problem gab.

## Wenn Google wieder einschränkt

1. **Festhalten, bevor sich etwas ändert:** Zeitpunkt, genauer Wortlaut und
   Bildschirmfoto aus dem Konto (Startseite, Richtliniencenter), Benachrichtigungsmail.
2. **Konfiguration sichern:** Zeile in `ad_config_versions` mit
   `account.limit = "eingeschraenkt"`; Auto-Anzeigen im Konto kontrollieren.
3. **Nicht reflexhaft umbauen.** Notaus nur, wenn Werbung an falscher Stelle
   läuft oder Bots nachweislich Anzeigen laden. Google hebt Einschränkungen nach
   eigener Prüfung auf.
4. **Zeitraum:** 14 Tage davor. Deployments (`gh run list --workflow deploy.yml`),
   `ad_config_versions`, Mails von Audit und Monitor.
5. **Berichte aus AdSense** sichern: je Tag, Block, Land, Plattform.
6. **Eigene Daten** vergleichen:

   ```sql
   select day, page_type, bot_class, sum(pageviews) pv, sum(init_attempts) versuche
   from ad_daily where site = 'AT' and day >= current_date - 28
   group by 1, 2, 3 order by 1, 2, 3;
   ```

7. **Einordnen** in belegt, plausibel, widerlegt, offen. Was in den Tagen davor
   gleich blieb, ist kein guter Kandidat. Kein Merkmal ohne Beleg zur Ursache
   erklären.
8. **Melden** nur mit belegten Angaben. Gegen eine Einschränkung nennt Google
   keinen Einspruch (Hilfeartikel 9437976); möglich sind das Formular für
   ungültige Klicks und die Hilfe-Community. Nie ein zweites Konto, eine andere
   Publisher-ID oder Ähnliches als Ausweg.
9. **Eine** Änderung wählen, eintragen, wieder 30 Tage beobachten.

## Prüfen

```bash
npx vitest run src/__tests__/lib/ads src/__tests__/components/ads src/__tests__/api/me-ads.test.ts
```

Browsertests nur mit abgefangenen Google-Adressen und abgefangenem
`/api/analytics`, sonst landen Testdaten in der Statistik.
