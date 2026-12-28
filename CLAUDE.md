# lasstreffen.at (oesterreich-events)

> **📋 Strategischer Kontext:** `docs/MASTERPLAN.md` ist die gemeinsame
> Kontext-Basis über alle Sessions: Ist-Zahlen (Traffic, User, Umsatzstand),
> Grundsatz-Entscheidungen (kein KI-Enrichment mehr; Affiliate-ID J70 bestätigt;
> Scraping/Feed-Imports weg von Vercel), Betriebsbefunde und die priorisierte
> Roadmap. **Vor Strategie-, Monetarisierungs-, Pipeline- oder
> Priorisierungs-Fragen zuerst dort nachlesen** und das Dokument bei relevanten
> Änderungen mitpflegen.

> **🛑 NIEMALS RATEN.** Wenn der User ein Problem meldet, nenne KEINE Ursache
> ohne sie zuerst mit Daten belegt zu haben — kein "wahrscheinlich Browser-Cache",
> kein "vermutlich liegt's an X", kein "könnte sein dass Y". Bevor du eine Ursache
> ausspricht: ein konkreter Check (curl mit headers, SQL-Query, Log-Read, File-Diff,
> Network-Tab). Wenn der User sagt "es ist nicht X" → glaube ihm, schau woanders;
> NIE die gleiche Hypothese ein zweites Mal anbieten. Banale Erklärungen
> ("Browser-Cache", "noch nicht gepushed", "musst neu laden") hat der User schon
> selbst geprüft bevor er fragt — überspring sie. Hypothese erst nach Beobachtung.

> **⚠️ Taxonomie-Source-of-Truth (Tags/Kategorien):**
> `src/lib/category-classifier/enrichment-taxonomy.ts` ist runtime-SoT für alle
> Vokabulare (Primary-Categories, Tags, Audiences, Vibes, Occasions, Settings,
> Price-Flags). `docs/TAXONOMY.md` §3 wird daraus per `npm run regen:taxonomy`
> regeneriert (`--check` für CI-Drift); §1/§2/§4-§10 sind handgeschrieben.
> Konsumenten: deterministischer Classifier (`category-classifier/`), Eventim-
> Genre→Tag-Mapping (`src/lib/eventim/`), Smart-Suche-Intent-Whitelist
> (`src/lib/search/smart-query.ts`). Das frühere KI-Enrichment wurde 2026-07
> entfernt (MASTERPLAN §6) — Datenqualität kommt deterministisch aus den Quellen.

## Beschreibung
LassTreffen.at — österreichische Event-Discovery-Plattform. ~144 Scraper +
Eventim-PFT-Feed aggregieren Events in Supabase (Single Source of Truth),
ausgespielt über Next.js: SEO-Landingpages (Bundesland/Stadt/Gemeinde/Thema/
Studenten), Mapbox-Karte, Event-Detailseiten, Blog (64 Posts), Smart-Suche
(Gemini-Intent pro Query), Festival-/Artist-Features. Wachstum läuft über
Google-SEO (~70 % des Traffics). Monetarisierung: Eventim-Affiliate (ID J70,
Links in Event-Detail-TicketBox + Blog-Ticket-Boxen, Klick-Tracking via
globalem ClickTracker), Veranstalter-Pakete auf /fuer-firmen (Boost/Abo/
Live-Anbindung, Verkauf via Outreach-Maschine — noch ohne Payment-Checkout).
Social-Features (DM, Gruppen, Feed, Memories) existieren, sind aber
eingefroren (Masterplan §8.6).

## Typ
node / next.js

## Tech-Stack
- **Frontend:** Next.js 16 (App Router) + React 19 + TypeScript, Tailwind v4
- **Map:** Mapbox GL JS v3
- **Datenbank:** Supabase PostgreSQL (Micro-Instanz — sparsam mit count(*)/Scans
  umgehen, Statement-Timeouts sind real; siehe MASTERPLAN §3.5/§10)
- **Auth:** Supabase Auth (Google OAuth + Email/Password); Middleware refresht
  Sessions nur bei vorhandenem sb-Cookie (SEO-Bypass für Anonyme)
- **Scraping:** Cheerio (SSR) + Puppeteer-core (SPA); Eventim via offiziellen
  PFT-Feed (`src/lib/eventim/`, Basic Auth, Affiliate-Deeplinks)
- **KI (nur Query-Zeit / Batch-Utility, KEIN Enrichment):** Gemini 2.5 Flash
  für Smart-Suche-Intent + Concierge; OpenAI für Outreach-Drafts
- **E-Mail:** Brevo (primär) + Resend (Fallback); SMS: Twilio
- **Analytics:** eigene `analytics_events`-Tabelle (PageviewTracker +
  ClickTracker sammeln alle `data-track`-Attribute ein, u. a. `ticket_click`).
  Seit 2026-12-12 führt jede Zeile `visitor_country`: das Länderkürzel der
  Client-IP aus Cloudflares `CF-IPCountry` (`src/lib/analytics/visitor-country.ts`,
  nur zum Zählen, nie als Berechtigung; `site` ist das Land der Seite).
  Ältere Zeilen sind NULL. Das Traffic-Audit nennt die Länder im Bericht.
  `ip_hash` ist ein HMAC mit `ANALYTICS_IP_SECRET` (`src/lib/analytics/ip-hash.ts`,
  Präfix `k1:`); ohne Schlüssel bleibt die Spalte leer, nie auf einen festen
  Zusatz zurückfallen. Das Traffic-Audit rechnet dieselbe Form in SQL.
- **Testing:** Vitest (~2 660 Tests), seit 2026-09-24 komplett grün und
  Pflicht: `.github/workflows/tests.yml` läuft bei jedem PR und vor jedem
  Deploy (deploy.yml wartet darauf). Ein roter Test heißt Fehler beheben
  oder bewusst geänderte Erwartung nachziehen, nie „war schon rot".
  Die Suite läuft auf einer festen Testuhr (`src/test/clock.ts`, `TEST_NOW`
  = 2026-11-05, aus `setup.ts`): kein Test liest die echte Uhr, ein Ergebnis
  ändert sich nie ohne Codeänderung. Nur `Date` steht, Timer laufen echt.
  Anderer Tag: die Datei stellt ihre Uhr selbst (`vi.useFakeTimers({ toFake:
  ['Date'], now })`); `vi.useRealTimers()` fällt auf den Testtag zurück;
  Tests, die Dauern über `Date.now()` messen, rufen `useRealClock()`.
  Wächter `test-clock.test.ts`. Vorher stoppten Fixture-Termine, die
  vergangen waren, am 03.11. und 05.11.2026 jedes Deploy.

## Betrieb / Automatisierung (Stand 2026-07)
- **GitHub Actions `scrape-events.yml`** (täglich 03:17): 10 lastbalancierte
  Scrape-Shards (`scrape.ts --shard i/10`, LPT nach `SCRAPER_WEIGHTS` aus
  source_runs-Messwerten; Gemeinde-Riesen allein in Shards 0/1/2).
  Per-Scraper-Timeout 25 min (`SCRAPER_TIMEOUT_MIN`), Riesen 280 via
  Override; die Gemeinde-Aggregatoren brechen per Soft-Budget
  (`SCRAPER_SOFT_BUDGET_MIN`, 240 min) mit Teilergebnis ab.
  Der nächste Lauf setzt nach dem zuletzt bearbeiteten Eintrag fort
  (`source_runs.rotation_cursor`, `rotation-cursor.ts`; Schlüssel
  Kennziffer + Listenname, nie der Index; ohne Cursor ab dem
  Listenanfang): gemeinde-registry ~800 von 1.881 je Nacht (alle in drei
  Nächten), gem2go ~1.200 von 2.043 (zwei Nächte), gemeinden und
  gemeinden-generic meist komplett. Die frühere Tagesrotation rückte nur
  einen Eintrag pro Tag weiter (Salzburg/Steiermark seit Mai nicht gescrapt).
  scrape.ts endet mit explizitem `process.exit(0)` — sonst halten
  verwaiste Sockets getimeouteter Scraper den Job stundenlang am Leben.
  Dazu Venues-Job + EIN Post-Processing-Job (`scrape-pipeline.ts
  --skip-scrapers --skip-venues --country AT`, keine DE-Zeilen: normalize → categorize → geocode →
  master_coords → score → withdrawal → admission_recheck → dedup →
  dedup_audit → security_audit → artist_matching → indexing → coverage →
  report) mit
  `if: always()`, nie zwei
  gleichzeitig (`concurrency`). Ein roter Schritt nennt seinen Grund in der
  Alarm-Mail (`reportStepReason`, `src/lib/pipeline/step-reason.ts`).
  `withdrawal` (`withdraw-stale-events.ts`, läuft VOR dem Dedup, damit der
  im selben Lauf neu rechnet; Regeln in `src/lib/quality/withdrawal.ts`)
  zieht Events zurück, die ihre
  Quelle nicht mehr listet: nur mit Beleg (Detailseite 404/410), wenn
  die Quelle seit 30 Tagen nichts liefert, oder wenn sie dieselbe
  Detailseite am selben Tag unter neuer source_id listet (abgelöst, auch
  needs_review: Titel-IDs verwaisen bei jeder Parser-Korrektur; die
  Ersatzzeile derselben Seite zählt nicht als Bestätigung, z. B.
  „ABGESAGT: …"). „Nicht gesehen" allein ist kein Beleg (Stichprobe: 15
  von 125 wirklich weg). Zurückgezogen = `suppressed` + `withdrawn_at`;
  der Upsert hebt beides auf. `admission_recheck`
  (`admission-recheck.ts`, Regeln in `src/lib/quality/admission-recheck.ts`)
  wendet die Titel- und Zeitregeln des Freigabevertrags
  (`titleTimeQuarantineReasons`: Gemeinde-Dienst, Horizont, gesperrte
  Personen aus `src/lib/quality/blocked-performers.ts` — der Vertrag
  verwirft sie schon im Sync, Nachprüfung und Dedup halten Bestand) auf
  gespeicherte Zeilen an, auch auf solche, die keine Quelle mehr liefert:
  sichtbar → `needs_review` mit `admission:<Grund>` im Protokoll, entfällt
  der Grund, gilt wieder der Score. Ventil 500 Haltungen / 300 Freigaben,
  Freigabe per workflow_dispatch. `security_audit` wird rot, sobald eine
  schreibende SECURITY-DEFINER-Funktion für anon ausführbar ist.
- **DE-Nachtlauf (fn-29.18, 2026-11):** eigenes System neben AT: Workflow
  `scrape-events-de.yml` (täglich 22:17 Wien, concurrency `scrape-events-de`),
  3 Shards (`scrape.ts --de-shard i/3`) und eigene Nachbearbeitung
  (`scrape-pipeline.ts --country DE`). Gleicher Code, gleiche DB, aber jeder
  Lauf fasst nur die Zeilen seines Landes an (`src/lib/pipeline/
  pipeline-country.ts`: `PIPELINE_COUNTRY`, `forCountry`; AT-Lauf = alles
  außer DE, also auch Eventim CH). Ein roter DE-Lauf hält AT nicht auf und
  umgekehrt. Nur im AT-Lauf (`AT_ONLY_STEPS`): venues, festival_lineups,
  image_probe, address_geocoding, security_audit, artist_matching, indexing,
  location_metrics (zählt nur das Land des Laufs), report. Die DE-Nachbearbeitung wartet (höchstens 180 min),
  solange eine AT-Nachbearbeitung läuft; AT wartet nie. Alarm-Mail
  `scrape-pipeline-de`, Artefakt `scrape-reports-de`. Wächter
  `pipeline-country.test.ts` (jeder Landesschritt filtert). Welche Adapter
  laufen, steht an EINER Stelle: `DE_NACHTLAUF` in
  `src/lib/scrapers/de/nachtlauf.ts` (Adapter → Prüfstand-Bericht; neuer
  Adapter = eine Zeile, Wächter `de-nachtlauf.test.ts` prüft Bericht und
  Workflow). Nicht dabei: nolis (Lizenz) und de-amt-vg
  (nur Prüfstand). Shards: Adapter mit gemeinsamer Website (laut Registry,
  `adapterHosts`) im selben Shard, sonst LPT nach `DE_SCRAPER_WEIGHTS`.
  Jeder Abruf eines DE-Adapters geht durch die Sperre je Website
  (`host-gate.ts`): ein Abruf zur Zeit, Pause = Crawl-delay, auch über
  Adapter hinweg; robots.txt je Prozess einmal. Zeitbudget je Adapter
  180 min (`SCRAPER_SOFT_BUDGET_MIN` im Job, danach keine Abrufe mehr,
  Teilergebnis), harte Grenze 210 min. iKISS (225 Kalender, braucht das
  ganze Budget, 02.11.: 218) setzt per Cursor je Website fort (`resumeGroups`/`groupDone` in `feed-scraper.ts`; nie
  mitten in einer Website, Amts- und Gemeindekalender teilen Termine).
  verwaltungsportal (752 Websites auf einem Server, 4 s Pause) liest
  rund 75 je Nacht (02.11.: 74) und setzt nach der letzten fertigen Website fort.
  `workflow_dispatch` von `scrape-events-de.yml` (`skip_scrapers` für nur
  die Nachbearbeitung, Dedup-Grenzen gelten dann für DE). Ventile rechnen je Land: der Dedup schreibt je Land eine
  Zeile in `dedup_runs` (`country`, Migration `20261102120000`), Anker und
  Grenzen gelten je Land, ein Stopp für DE hält AT nicht auf (und
  umgekehrt); Freigabe nur für ein Land per Input `dedup_limits_country`
  (`--limits-country`). `admission_recheck` schreibt die Länder unter der
  Grenze. `dedup_audit` je Land: AT Grenze 100, jedes andere Land je
  sichtbarem Event nicht mehr als AT (`auditByCountry`, im DE-Lauf zählt die
  DB die sichtbaren AT-Events). Rückzug prüft
  Detailseiten außerhalb AT mit robots.txt, Crawl-delay und höchstens 30
  Abrufen je Website. Schritt `coverage` (`coverage-report.ts`, Regeln
  `src/lib/pipeline/coverage.ts`): Gemeinden mit mindestens einem
  kommenden Termin je Land, Bundesland und DE-Integration (nur Termine
  des Adapters) in `reports/abdeckung.json` und der Run-Zusammenfassung.
  Die Website zeigt DE weiter nicht (`SITE_COUNTRY`).
- **Festivals (2026-10):** Die Festivalseite zeigt nur `ends_at >= heute`;
  die kommenden Ausgaben (Termin, Ticketlink, Preis, Beschreibung, Bild,
  Lineup) kommen aus der kuratierten `data/festivals-upcoming.json`
  (`npm run import:festivals`, Regeln in `src/lib/festivals/upcoming.ts`),
  nicht aus der mica-Registry (nur ein Jahrgang). Neue Jahrgänge dort
  nachrecherchieren. `blog-autowriter.yml` schreibt täglich 04:10 UTC
  (`--festivals`) je Festival einen Vorschau-Post 138 bis 152 Tage vor
  Beginn, mit Fun Facts, ohne Striche (`src/lib/blog/dashes.ts`); jede
  Ausgabe einmal (State-Key `slug:starts_at`). Lineup im Blog nur über
  `toBlogLineup`: Acts ohne Rolle rendert die Blogseite nicht.
- **GitHub Actions `import-eventim.yml`** (alle 6 h): PFT-Feed-Import mit
  Affiliate-Links. Secrets: `EVENTIM_FEED_USER`/`EVENTIM_FEED_PASS`.
  Seit fn-30 (2026-10-29) füllt der Import auch `event_artists`: die
  Serien-Künstler des Feeds (`EventimArtistsByEvent`, Nebenergebnis von
  `parseEventimFeed`, alle Feed-Länder) schreibt `syncEventArtists`
  (`src/lib/db/event-artists-sync.ts`) NACH dem Event-Upsert je Event als
  Ersatz: Upsert auf `(event_id, artist_id)` in Batches ≤ 500, Lookup
  `.in('source_id', …)` ≤ 200, Löschen der Zeilen, die der Feed nicht mehr
  nennt. Schlägt der Künstler-Schritt fehl, bleibt der Event-Import gültig,
  aber `import-eventim.ts` endet mit Exit 1 und `/api/cron/eventim`
  antwortet 500. Voraussetzung in Prod: `20261029200000_event_artists.sql`
  plus `NOTIFY pgrst, 'reload schema'`; bis dahin ist jeder Lauf rot und die
  Kachel „Diese Woche live“ bleibt leer.
- **GitHub Actions `import-eventfrog.yml`** (täglich 02:35 UTC): Eventfrog
  Public API (`src/lib/eventfrog/`), Vollabruf je Land (AT ~9 von 2.000
  Anfragen/Tag, 30/min je Konto). Secret `EVENTFROG_API_KEY` (Key-Typ
  Public, ein Organizer-Key bekommt 403). Dauerangebote (gleicher
  Veranstalter + Titel an ≥ 30 Tagen, mindestens jeden zweiten Tag: Rätsel-
  Touren, Stadtspiele, Öffnungszeiten) verwirft der Parser, 2026-10-27 waren
  das 2.414 von 3.455 AT-Zeilen. Bilder nie hotlinken (API-Bedingung):
  Spiegel im Storage-Bucket `event-images/eventfrog/`, sonst kein Bild.
  Das Land einer Zeile ist das abgefragte, nicht das der Location (die
  Wiener Stadthalle steht dort als „DE“). Für rund jede zwölfte Location-ID
  liefert `/locations` nichts, auch einzeln abgefragt; diese Events
  entfallen (05.11.2026: AT 298, DE 2.423 nach Dauerangeboten).
  Schreibfehler machen den Lauf rot (Exit 1).
  **DE** (seit 2026-11-05): Job `eventfrog-de` in `scrape-events-de.yml`
  neben den Shards (`needs` der Nachbearbeitung, weil GitHub geplante Läufe
  Stunden später startet), `EVENTFROG_COUNTRIES: DE`, eigener Bericht
  `import-eventfrog-de`; 84.289 Events von der API, 21.731 nach
  Dauerangeboten, Prüfstand bestanden (21.429 öffentlich). Ohne Bilder
  (`EVENTFROG_IMAGES: 'off'`): rund 11.200 Bilder wären 0,9 GB auf einer
  Platte mit 87 % Belegung, und keine Seite zeigt DE; einschalten holt sie
  im nächsten Lauf nach. CH in keinem Cron.
- **GitHub Actions `ingest-activities.yml`** (wöchentlich): Deskline-
  Infrastruktur-POIs → `poi_activities` (Run-Bookkeeping, Dedup, Prune).
  Der OSM-Bestand (`osm_pois`) läuft NICHT im Cron — `npm run import-osm-pois`
  ist ein manueller Ops-Lauf (OSM-Objekte ändern sich langsam, Overpass-Fair-Use).
- **GitHub Actions `refresh-viator.yml`** (täglich 05:11 UTC): Viator-Matching
  + Stammdaten/Preis-Refresh der Affiliate-Produkte in
  `poi_activities.affiliate_product`. Secrets: `VIATOR_API_KEY` (+ optional
  `VIATOR_PARTNER_ID`/`VIATOR_DEEPLINK_*`). Ohne Key endet der Job mit
  Hinweis und Exit 0.
- **systemd-Timer `lt-cron@<name>.timer` auf Hetzner** (`vercel.json` hat
  seit fn-20 keine Crons mehr; die Routen liegen unter `src/app/api/cron/`):
  send-reminders, warm-cache, sync-feratel (stündlich), lifecycle-emails,
  newsletter-weekly, outreach-* (Kaltakquise-Funnel), seo-* (seo-daily-snapshot:
  GSC/CrUX-Snapshot, Collector hart deadline-begrenzt, `count: 'planned'`
  statt exact!), expire-boosts, workflow-reports. Dazu seit fn-30
  `revalidate-landing`: `GET /api/cron/revalidate-landing` (Bearer
  `CRON_SECRET` Pflicht, ohne Secret 401) baut `/` und `/en` über
  `revalidateLanding()` (`src/lib/landing/revalidate-landing.ts`) neu, damit
  die Tagesausgabe nach Mitternacht den neuen Wiener Tag zeigt; geplant
  `OnCalendar=*-*-* 00:05:00 Europe/Vienna` (die übrigen Timer laufen in
  UTC). Timer seit 2026-10-30 aktiv (MASTERPLAN §10.2 Punkt 5). Dieselbe
  Route ruft `deploy.yml` nach jedem Deploy auf und holt `/` und `/en` einmal
  ab: der Build rendert eine Sektion still leer, wenn ihre Abfrage unter
  Build-Last in den statement timeout läuft (2026-11-04 Saison-Karte, nur
  /de), und die leere Seite läge sonst eine Stunde im ISR-Cache. Dieser
  Vorrender liegt im Image und kommt nach JEDEM Container-Neustart (ISR-Guard,
  Reboot) wieder hervor (06./07.11.2026 Saison-Karte leer trotz Deploy-Warm).
  Deshalb seit 2026-11-07 zweierlei: im Build wiederholt jede Abfrage
  geduldig (`LANDING_RETRY_DELAYS_MS.build`, rund 90 s, Budget 150 s), und
  `src/instrumentation.ts` rendert bei jedem Serverstart neu
  (`src/lib/landing/warm-on-start.ts`: wartet auf /api/health, ruft die
  Route mit `CRON_SECRET`, holt `/` und `/en` je zweimal, bis zu drei Runden;
  aus mit `LANDING_WARM_ON_START=off`, Log-Präfix `[landing-warm]`).
- **Cloudflare (seit 2026-10-21) vor lasstreffen.at + www** (Free: Bot Fight
  Mode, WAF-Regeln, Cache nur statische Pfade); `api.lasstreffen.at` bleibt
  DNS-only. Caddy liest die Client-IP aus `CF-Connecting-IP` nur von
  Cloudflare-Netzen (`cf-trusted-proxies.caddy`, `lt-cf-ranges.timer`),
  Sperrlisten und Rate-Limits laufen auf `client_ip`. Cloudflare-Änderungen
  per API mit `/root/.cloudflare-token` (IP-gefiltert, `curl -4`), Skript
  `docs/ops/cloudflare/cf-setup.py`; Plan/Rückwege
  `docs/ops/cloudflare-proxy-2026-10.md`, Betrieb MASTERPLAN §3.14.
  Bot-Wellen findet `/opt/app/traffic-audit.py` täglich (Kopie
  `docs/ops/cloudflare/`) und pflegt zwei WAF-Regeln: Challenge, und Sperre
  für Kennungen, die die Challenge lösen (seit 2026-12-10: Chrome/154 über
  Residential-Proxys, 43 % aller Pageviews, 10.463 gelöste Challenges).
  Seit 2026-12-25 dazu Stufen für kleine, länderbezogene und Google-Referrer-
  Wellen; der Referrer allein schützt keine Kennung mehr. Lauf alle zwei
  Stunden, Mail täglich und bei neuen Kennungen. **Grenzwerte stehen nur in der
  Tabelle `ops_private_config`, nie im Repo (es ist öffentlich).** Erkannte
  Kennungen landen in `traffic_signatures`, die auch die Werbung abschaltet.
- **Google-Werbung (seit 2026-12-25, `docs/ADS.md` ist Pflichtlektüre vor jeder
  Änderung):** nur manuelle Blöcke auf der Positivliste `src/lib/ads/ad-units.ts`
  (Blogartikel, Aktivitäten), neue Seiten sind von selbst werbefrei. Der
  Event-Block ist gesperrt, Auto-Anzeigen sind im Konto aus; beides nur nach
  ausdrücklicher Freigabe des Betreibers. Über jede Anzeige entscheidet vorab
  der Server (`/api/me/ads`, im Zweifel Nein), erst danach lädt
  `adsbygoogle.js` (einzige Stelle: `google-script.ts`). Schalter, Verlauf und
  Links für werbefreie Geräte unter `/admin/werbung`; Tagessummen in `ad_daily`,
  Warnungen über `/api/cron/ads-monitor`. Tests nie mit echter Werbung.
- **Caddy:** Jede Adresse, die an Next.js
  geht, braucht `(lt_site)` im Caddyfile oder eine Weiterleitung
  (`neu.lasstreffen.at` lief bis 10.12. ungeschützt).
- **Postfächer office@ und support@lasstreffen.at (seit 2026-11-06):** eigener
  Mailserver auf dem Hetzner-Server, nativ per apt: Postfix (25 Empfang,
  465/587 Submission) und Dovecot 2.4 (IMAPS 993), virtuelle Postfächer mit
  je 2 GB Quota (Liste `BOXES` im Setup-Skript). Versand über das
  Brevo-SMTP-Relay (Hetzner sperrt ausgehend Port 25), zählt ins
  Brevo-Tageskontingent der Website. Zertifikat für `mail.lasstreffen.at` holt
  Caddy (Site-Block), `lt-mail-cert.timer` übergibt es. Setup idempotent:
  `docs/ops/mail/setup-mail.sh`; Zugangsdaten nur auf dem Server
  (`/root/<name>-mail-zugang.txt`); Betrieb MASTERPLAN §3.16. Die Website
  nennt `office@` als Kontakt und `support@` im Entwicklungs-Hinweis der
  Startseite (`DevNotice`); Formular-Benachrichtigungen (Firmen-Anfrage,
  Event-Inserat) gehen an `office@`, außer `BUSINESS_LEADS_EMAIL` ist gesetzt.
  Alles, was eine Handlung des Betreibers verlangt (Inserat, Firmen-Anfrage,
  Boost-Kauf, bezahlter aber nicht aktivierter Boost, gemeldeter Kommentar),
  geht über `notifyOperator` (`src/lib/notify-operator.ts`): Brevo, bei
  Fehlschlag Resend, jeder Fehlschlag mit Grund im Log (`[notify-operator]`).
  `sendGenericEmail` wirft nicht, sein Ergebnis immer prüfen. Bis 12.11.2026
  gingen diese Mails an `dev@glatzdev.com`, Fehlschläge standen in keinem Log.
- **Zwei Seiten aus einer Codebasis (fn-31, 2026-11):** lasstreffen.at und
  lasstreffen.de sind zwei Images desselben Repos; Land und Domain stehen im
  Build fest (`SITE_COUNTRY`, alles Seitenabhängige in `src/lib/site/`:
  `sites.ts` Konfiguration und Feature-Matrix, `regions.ts`, `gemeinden.ts`,
  `region-filter.ts`, Texte als Überlagerung `messages/de.DE.json`). Eine
  abgeschaltete Säule antwortet 404 (`src/middleware.ts`). .de spielt Events,
  Karte, Suche, Länder- und Gemeinde-Seiten und Künstler aus, ohne Konten,
  ohne Englisch, ohne Werbung. Seit 12.12.2026 nimmt .de das kostenlose
  Inserat an (Säule `inserat`; bezahlte Pakete und Widget, Säule `business`,
  bleiben aus). Ein Inserat trägt das Land seiner Seite
  (`event_submissions.country`); freigegeben wird im Admin von .at, der
  deshalb nach dem Land des Inserats rechnet, nie nach `SITE_COUNTRY`
  (`src/lib/inserate/approve.ts`: Event-Land, PLZ-Länge, Koordinatensuche,
  Link und Gruß der Mail). Seit 12.12.2026 hat .de auch Konten (fn-32: Anmelden, Merken,
  Künstlern folgen, Erinnerungen), ohne Pläne, Gruppen, Kalender und
  Newsletter: `/saved`, `/calendar`, `/join` zählen zur Säule `social`.
  Oberflächen fragen die Matrix, bevor sie in eine andere Säule führen
  (`hasFeature('social')` an jedem „Abend planen“, `hasFeature('newsletter')`
  am E-Mail-Formular; Wächter in `site-features.test.ts`). Ein Auth-Server
  für beide Seiten: `ADDITIONAL_REDIRECT_URLS` in `/opt/supabase/.env` führt
  beide Domains und die Vorschau; auf der Vorschau kehrt die Anmeldung
  dorthin zurück (`previewHosts`). `profiles.country` trägt die Seite des
  Kontos (Registrierung gibt es mit), `lifecycle-emails` lässt Konten der
  anderen Seite aus, `send-reminders` (läuft nur im AT-Container) erinnert
  an gemerkte Events beider Länder und verlinkt je Land. Fotos der 16
  Länder in `public/images/regions/`, Nachweis in
  `src/content/image-credits.json` (`country: 'DE'`). Jede Änderung muss für .at wertgleich
  bleiben: `npx tsx src/scripts/seo-vergleich.ts --base https://lasstreffen.at
  --save/--compare` vor und nach dem Deploy. `tests.yml` lässt die
  Site-Wächter zusätzlich mit `SITE_COUNTRY=DE` laufen. Regionen: AT filtert
  über `bundesland`, DE über `events.region_id` (dazu `kreis_key`,
  `gemeinde_key`, geschrieben von `regionKeys`). DB-Objekte je Land:
  `event_map_points`, `event_stats_cache`, Künstler-RPCs (`p_country`),
  `followed_artists.country`, `analytics_events.site`. Betrieb: Dienst
  `nextjs-de` (Container `nextjs-app-de`, Port 3001), Job `deploy-de` nach
  dem AT-Deploy (Variable `DEPLOY_DE=on`), `deploy-image.sh --site de`,
  eigener ISR-Wächter und Mitternachts-Timer, Caddy-Baustein `(lt_site)` für
  beide Seiten. Vorschau `deutschland.lasstreffen.at` (noindex), bis die
  Domain umgezogen ist. Anleitung und Rückwege:
  `docs/ops/de-start-2026-11.md`. Postleitzahlen haben auf .de fünf Stellen:
  nie `\d{4}` fest verdrahten, sondern `isSitePlz` (`src/lib/utils/slugify.ts`);
  so fehlte bis 16.11. jedem DE-Event die Adresse in den strukturierten Daten.
- **pg_cron in Supabase:** MV-Refreshes (event_stats_cache 30 min,
  event_map_points stündlich), match-artists stündlich.

## Wichtige Pfade
- **Ortsdaten: EIN System (fn-27, 2026-09-24).** Stammdaten nur in
  `data/gemeinden-at.json` (Statistik Austria: Kennziffer, Name, alle PLZ,
  Bezirk; Mittelpunkte in `data/stammdaten/`) und `data/plz-at.json`
  (RTR/Post). Zugriff nur über `src/lib/gemeinden/data.ts` und
  `src/lib/location/`. Scraper-Gemeindelisten tragen NUR Identität + URL,
  Ortsdaten via `src/lib/scrapers/gemeinden/stammdaten.ts`
  (`withStammdaten`), Kontext via `applyGemeindeContext`. Scraper
  geocodieren nicht und setzen keine Platzhalter-Koordinaten (Stadt-
  mittelpunkt nur mit `coords_precision: 'municipality'`). Bezirk nur über
  `districtForLocation`, Bundesland nur über `bundeslandForLocation`
  (beide plz-district.ts; Quelle, sonst Gemeinde, sonst eindeutige PLZ),
  Event-URL-Ort = Post-Ort der PLZ. Die Spalte `bundesland` ist damit
  abgeleitet: die Angabe der Quelle steht im Protokoll
  (`bundesland:source:`, gelesen von `sourceBundeslandOf`).
  Events entstehen nur serverseitig (keine Insert-Policy für Nutzer).
  Feste Venue-Koordinaten im Scraper-Code nur mit Eintrag in
  `data/stammdaten/scraper-koordinaten.json` (OSM-geprüft / Gebiet /
  ungeprüft mit Grund). Wächter: `src/__tests__/lib/scrapers/
  gemeinde-config.test.ts` und `scraper-koordinaten.test.ts`. Keine
  neuen PLZ-/Koordinaten-Tabellen anlegen, keine Fix-Skripte: Fehler an der
  Quelle (Stammdaten oder Scraper-Liste) beheben.
  Eine Adresse aus einem anderen Ort als dem genannten ist meist das
  Veranstalterbüro (Feratel: Konzert in Klagenfurt mit „1150 Wien",
  2026-10-14): Venue-Adressen nur im genannten Ort (`place-match.ts`), der
  Resolver verwirft eine PLZ gegen Ort UND Bundesland
  (`plz_contradicts_city`), ein PLZ-Mittelpunkt bestätigt seine PLZ nicht
  (`coords_from_plz`). MASTERPLAN §3.12.
  Nennt der Ortstext eine andere Straße mit Hausnummer als die Anschrift der
  Privatperson, die veranstaltet, fällt deren Adresse schon im Scraper weg
  (`isOrganizerHomeAddress`, 2026-12-15), auch als `address_raw`: die ganze
  Zeile geht in den Seitenquelltext und in `/api/events/[id]`.
  Deutschland (fn-29.1) hat sein eigenes Ein-System: `data/gemeinden-de.json`
  (Destatis, AGS/ARS, Kreis, Verband, Mittelpunkt), `data/plz-de.json`
  (GeoNames CC BY 4.0 + Amts-PLZ, je PLZ Mengen, Großkunden markiert) und
  `data/stammdaten-de/laender-de.geojson` (BKG VG250, dl-de/by-2-0); Zugriff
  nur über `src/lib/gemeinden/de.ts`, `src/lib/location/plz-reference-de.ts`,
  `land-de-from-geo.ts`; Build `npm run build:stammdaten:de [-- --fetch]`.
  OpenPLZ (ODbL) nicht verwenden. Wächter `stammdaten-de.test.ts`.
  Resolver und Freigabevertrag wählen die Ortsdaten je Land über
  `src/lib/location/ortsdaten.ts` (fn-29.2, gleiche Regeln für AT und DE,
  andere Länder ohne Ableitungen). Die Spalten `bundesland` (CHECK) und
  `district` (FK) führen nur AT-Werte, für DE bleiben sie leer, das Land
  steht in `location_resolution.gemeinde.bundesland`; ein DE-Wert dort würde
  ganze Schreib-Batches abweisen.
- **DE-Gemeinde-Registry (fn-29.4):** `data/de-gemeinde-registry.json`, je
  Gemeinde ein Eintrag (AGS, Stufe, Integration, Kalender-URL, Feed nur nach
  bestätigtem Abruf, Ausweichweg Amt/VG bzw. meinOrt), gebaut von
  `npm run build:registry:de [-- --feeds]` aus der Vollerhebungs-CSV
  (`docs/research/de-gemeinden/data/`). Terminbuchung und Abfallkalender sind
  nie Kalender-URL (`NON_EVENT_HOSTS`). Wächter `registry-de.test.ts`.
- **DE-Prüfstand (fn-29.3):** jeder DE-Adapter vor dem Nachtlauf über
  `npm run pruefstand:de -- --adapter <name> [--offline] [--mit-belegen]`
  (Cache in `.pruefstand/`, derselbe Schreibweg wie der Sync ohne Schreiben,
  Bericht mit Schwellen und 30er-Stichprobe in den PR). Schwellen in
  `src/lib/pruefstand/schwellen.ts`, AT-Referenz `data/pruefstand/at-referenz.json`
  (`npm run pruefstand:at-referenz`, nur lesend gegen Prod). Amts-/VG-Kalender
  (fn-29.17) lesen die Adapter selbst mit (`viaVerband`, `pickFeedGroups`: gleicher
  Kalender einmal, Gemeinde vor Amt); `de-amt-vg` ist nur Prüfstand-Sicht, nie Nachtlauf.
  Abdeckung: `npx tsx src/scripts/amt-vg-abdeckung.ts`, Bericht
  `docs/research/de-gemeinden/adapter-amt-vg.md`.
- **Zähler je Kalender im DE-Nachtlauf:** Adapter lesen jeden Kalender in
  `DeFeedScraper.inCalendar` und melden Termine mit `noteTermine`
  (`src/lib/scrapers/de/kalender-stand.ts`, Wächter `de-kalender-stand.test.ts`).
  Shards schreiben `reports/kalender/<adapter>.json` (Artefakt), die
  Nachbearbeitung vereint sie mit dem Stand der letzten Nacht (Artefakt
  `de-kalender-stand`; Cursor-Adapter behalten bei „nicht dran" ihr letztes
  Ergebnis) und teilt die Gemeinden ohne Termin nach Ursache auf
  (`coverage-causes.ts`, `reports/abdeckung.json`, `gemeinden-ohne-termin.json`).
  Feeds bestätigt `registry-de-feeds.yml` (workflow_dispatch, je Server
  nacheinander, Artefakt statt Repo), von dort, wo auch der Nachtlauf liest.
- **Nur Österreich (2026-10-08):** lasstreffen.at spielt ausschließlich
  Events mit `country = SITE_COUNTRY` (`src/lib/site-country.ts`, 'AT') aus.
  DE/CH-Events (Eventim) bleiben in der DB und im Import für spätere
  .de/.ch-Seiten. Jede öffentliche events-Abfrage filtert das Land selbst;
  Bundesland/Bezirk/Umkreis reichen nicht. Wächter:
  `src/__tests__/lib/site-country-guard.test.ts` (Ausnahmen mit Begründung).
  DE-Zeilen ohne Position hält der Freigabevertrag zurück (`no_position`,
  außer online; fn-29.5, auch Eventim-DE). DE-Ortsteile („Mahlow“ unter
  15831) löst der Resolver über `orteGemeinde` in `data/plz-de.json` auf
  (GeoNames-Ort in der VG250-Gemeindefläche). Gemeinde-Adapter für DE stehen
  in `src/lib/scrapers/de/` (nicht im Nachtlauf vor bestandenem Prüfstand,
  `npm run pruefstand:de`, Befunde `docs/research/de-gemeinden/adapter-*.md`).
- `src/app/[locale]/page.tsx` — Landing als Tagesausgabe (fn-30, Inhalt aus
  `docs/design/landing-redesign/`; Gestaltung seit 2026-12 Entwurf A
  „Silhouette“, `docs/design/landing-silhouette/`: Slogan in Anton und ein
  Wahrzeichen vor der Markenfarbe `--v4-brand`, je Tag ein Motiv aus
  `src/lib/landing/landmark.ts`, keine Kästen, Schlussband in Markenfarbe; Rahmen
  `.lt-wide` bis 1760 px für Kopfzeile, Bühne und Inhalt, die Regale zeigen
  darin ganze Karten): statische ISR-Shell (`revalidate = 3600`,
  KEIN cookies()/auth im RSC-Pfad, Datenqueries über den cookie-freien
  Anon-Client in `src/lib/v4/get-landing-data.ts`). Kopf `Masthead` mit
  `DateLine` (Client-Insel: Wetter heute in Wien aus `loadTodayWeather()` in
  `src/lib/landing/weekend-weather.ts`, Wiener Tag über
  `src/lib/landing/vienna-day.ts`); Bühne `TipOfDay` (Tipp des Tages:
  `landing_features.kind = 'sponsored'` für den Wiener Tag mit Pflicht-Label
  „Anzeige“ plus `sponsor_name`, sonst Score-Fallback ohne Label; Buchungslink
  auf `/fuer-firmen`), `SeasonCard` (Pins `kind = 'editorial'`), `MapTile`
  (Mapbox-Static-Bild mit Pins der heutigen Events,
  `src/lib/v4/map-static-url.ts`, Attributionszeile), `ArtistsLive` (drei
  Eventim-Künstler aus `event_artists`, stündliche Rotation; einziger Leser
  von `/api/me/landing`, nur mit sb-Cookie; Folgen über `/api/artists/follow`);
  Reihenfolge der Seite: Bühne mit Suche und `DayLinks`, Tipp und Saison,
  `ProgramList` (Heute Abend, nach Beginnzeit gruppiert), `WeekendShelf`,
  `MapTile`, `ArtistsLive`, `DorffesteShelf`, `RegionShelf` (Raster),
  `FestivalsBlog`, `ActivitiesShelf`, Schlussband mit `NewsletterRow` und
  `OrganizerRow`, Footer mit `DevNotice` (alle in `src/components/Landing/v4/`,
  Regale über `shelf-ui.tsx` von /entdecken). Auswahl pur und getestet in
  `src/lib/v4/landing-picks.ts` (Reihenfolge Tipp → Saison → Programm →
  Wochenende, kein Event doppelt, Wiener Tage). Mitternacht: `DateLine`
  rechnet den Tag client-seitig nach, der Cron `revalidate-landing` baut die
  Seite um 00:05 Wien neu (siehe Betrieb). `data-track`: `landing_tip_click`
  (mit `data-track-kind` → `data.kind`), `landing_tip_book`,
  `landing_map_open`, `landing_day_link`, `landing_artist_follow`.
- `src/app/[locale]/artists/page.tsx` — Künstler-Tab als Plakatwand (2026-11,
  Mockup B in `docs/design/kuenstler-redesign/`): offen für alle, ISR-Shell
  wie die Startseite. Verzeichnis aus `event_artists` (Eventim, Termine in
  Österreich der nächsten 90 Tage, seitenweise über den Anon-Client,
  `src/lib/artists/get-artists-directory.ts`); Auswahl pur in
  `src/lib/artists/directory.ts`: Häuser, Reihen und Festivals bleiben
  draußen (Name = Veranstaltungsort, Hauswort bei höchstens drei Orten,
  zehn Termine am selben Ort, keine Auftritts-Tags), Spielart aus den
  Event-Tags, Regale Diese Woche live, Auf Tour, je Spielart, dazu A bis Z.
  Client-Insel `ArtistsWall` (`src/components/Artists/v4/`): Suche zuerst im
  Verzeichnis, dann Spotify; „Deine Künstler“ nur mit sb-Cookie über
  `/api/artists/following`; Folgen optimistisch über `/api/artists/follow`;
  Künstlerblatt als Sheet mit Terminen, Event-Links und Ticketlinks
  (`ticket_url` bzw. `evo_link`, `data-track="ticket_click"`). Dasselbe
  Blatt als Seite: `src/app/[locale]/kuenstler/[slug]/page.tsx` (ISR,
  Slug aus dem Namen über `artistSlug`, mehrere Feed-IDs eines Namens
  vereint `artistBySlug`, JSON-LD Person/MusicGroup mit Terminen, in der
  Core-Sitemap). Alle Leser teilen `getArtistsDirectoryCached`
  (unstable_cache, 1 h, rund 1,2 MB). Spotify verbinden (seit 12.12.2026 wieder
  auf der Seite, Karte `SpotifyConnect`, auf beiden Seiten; vorher nur im
  Profil): Absprung und `/auth/spotify/callback` rechnen die
  Rücksprung-Adresse an einer Stelle (`src/lib/spotify-connect.ts`); jede
  Adresse (lasstreffen.at, lasstreffen.de, Vorschau) muss in der Spotify-App
  eingetragen sein, und im Entwicklungsmodus lässt Spotify nur dort
  eingetragene Konten zu. Der Callback importiert die 50 meistgehörten
  Künstler, folgt den ersten zehn (Land der Seite) und gleicht Termine ab. Seit
  13.12.2026 sehen den Einstieg (Karte und Profil) nur Admins und schon
  verbundene Konten (`spotifyPublic: false` in `sites.ts`): Spotifys
  Personal Tier lässt nur den Inhaber und fünf eingetragene Konten zu. Auf
  `true` stellen, sobald das Business Tier freigegeben ist (seit 08.12.2026
  ohne die Hürde von 250.000 Nutzern, mit Unternehmensprüfung).
- **Künstler über den Titel (fn-33, 2026-12-14, nur Deutschland):** Der
  Eventim-Feed deckt Deutschland nur dünn ab (7.593 von 195.489 kommenden
  sichtbaren Events, 186 Künstler im 90-Tage-Fenster gegen 659 auf .at).
  Der Schritt `artist_linking` der DE-Nachbearbeitung (nach dem Dedup,
  `src/scripts/link-artists.ts`, `DE_ONLY_STEPS`) sucht die Künstler des
  Feeds in den Titeln aller kommenden sichtbaren DE-Events und hält die
  Fundstellen als Zeilen mit `source = 'title'` in `event_artists` auf dem
  Sollstand (ohne `evo_link`); alle Leser der Tabelle sehen sie wie
  Feed-Zeilen. Regeln pur in `src/lib/artists/title-link.ts`: Name als ganze
  Wortfolge am Titelanfang, als letztes Titelstück oder nach „mit“; keine
  Verweise (Tribute, Cover, „meets“); ein Name, der in mehr verschiedenen
  Titeln nur erwähnt wird als auftritt („Juli“, „Bob Dylan“), fällt für den
  Lauf ganz weg (gemessen, keine Wortliste); fünf Tage am selben Ort sind
  eine Hausinszenierung. Gesucht werden nur Feed-Künstler, nie Namen, die
  Nutzer beim Folgen eintippen (daraus würden öffentliche Seiten). Probelauf
  14.12.2026: 1.107 Verknüpfungen für 319 Künstler, rund 100 davon neu für
  .de. Feed-Zeilen fasst der Schritt nie an, und der Eventim-Sync liest und
  löscht nur Zeilen seiner eigenen `source`. Ein nur verknüpfter Termin
  (`linked` im Verzeichnis) bekommt im Blatt nie den Künstlerlink des Feeds
  als Ticketlink. Ventil 3.000 neue / 1.500 entfernte, Bericht
  `reports/kuenstler-verknuepfung.json`. Neue Fehlerfälle als Test in
  `title-link.test.ts`, keine Namenslisten. Messung: MASTERPLAN §3.19.
- **Künstler aus den Titeln entdecken (fn-34, 2026-12-14, nur Deutschland):**
  Der Feed ist österreichisch geprägt, wer nur in Deutschland tourt, fehlt
  ihm. Derselbe Schritt (`link-artists.ts`) findet vor dem Verknüpfen
  weitere Namen (`src/lib/artists/title-discovery.ts`): Titelanfang bis zum
  ersten Trenner, zwei bis fünf Wörter, dem Feed unbekannt, mit demselben
  Programm in mindestens zwei Gemeinden. Jeden Kandidaten prüft der Lauf
  gegen Wikidata (`wikidata-register.ts`, Query Service, 50 Namen je
  Abfrage): angenommen wird ein lebender Mensch mit künstlerischem Beruf
  oder eine Musik- bzw. Comedy-Gruppe, die nicht wie ein Musikwerk heißt.
  Ergebnis in `artist_register` (nur service_role; Migration
  `20261214150000`, in Prod ausgeführt), Künstler daraus tragen
  `artist_id = 'wd:<Q-ID>'`, kein Bild, und sind von der Reihen-Regel
  ausgenommen. Der Feed gewinnt, sobald er denselben Namen führt.
  Probelauf: 478 Kandidaten, 150 angenommen, 468 statt 319 Künstler.
  „Dasselbe Programm“ ist der Beleg, nicht der Wikidata-Eintrag allein:
  „St. Martin“, „Offenes Singen“ und „Tai Chi“ haben alle einen Eintrag als
  Künstler oder Gruppe. Einen falschen Künstler entfernt `update
  artist_register set status = 'rejected', reason = 'manual'`; die
  Entdeckung dreht das nie zurück. Fällt das Register aus, verknüpft der
  Lauf mit dem Bestand und endet rot. Budget 400 Namen, Ventil 300
  Annahmen je Lauf, abgelehnte Namen frühestens nach 30 Tagen erneut.
  Offen ist Stufe 3 (Ticketquelle für Deutschland).
- `src/app/api/events/route.ts` — Events-API (Cursor-Pagination, bbox, Filter)
- `src/app/api/events/map-points/route.ts` — columnar Karten-Snapshot aus MV (fn-16)
- `src/app/api/search/semantic/route.ts` — Smart-Suche (Gemini-Intent →
  Taxonomie-Whitelist → parallele indexierte Queries; Sortier-Kommentar
  beachten — NICHT ohne EXPLAIN "optimieren")
- `src/app/api/search/concierge/route.ts` — Concierge-Tipp (Gemini + Grounding, SSE)
- `src/app/api/me/landing/route.ts` — Client-Personalisierung der Landing:
  `followedLive` (gefolgte Künstler mit Eventim-Termin in 7 Tagen aus
  `event_artists`, Helfer `src/lib/v4/followed-live.ts`, Abgleich in JS) und
  `followedNames` (normalisiert über `src/lib/artists/normalize-name.ts`);
  `matches` und die ID-Sets liefert die Route weiter, seit fn-30 ohne Leser
- **App-API Ort und Personalisierung (2026-11-30):** `/api/app/v1/events` mit
  `lat`/`lng`/`radiusKm`/`sort=distance`, `/places`, `/feed`,
  `/me/preferences`, `/me/feedback`, `/signals`, `/me/signals`; Vertrag in
  `docs/app-api-personalisierung.md`. Umkreis und Feed rechnen über den
  Karten-Snapshot im Speicher (`src/lib/app-api/snapshot.ts`, `near.ts`),
  Erweiterung 15/30/60 km → Bundesland → Land über `APP_NEAR_*`. Heimatort
  ist immer ein Gemeinde-Mittelpunkt. Tabellen `user_preferences`,
  `user_event_feedback`, Spalte `analytics_events.device_id`.
  Seit 2026-12-10 dazu `/places/boundary?id=`: Grenze einer Gemeinde oder
  eines Bezirks für die Karte der App (`src/lib/app-api/place-boundary.ts`,
  Geometrie in `src/lib/geo/polygon.ts`). Quelle
  `data/gemeinde-grenzen-at.json` (Statistik Austria, CC BY 4.0, Namensnennung
  im Feld `attribution`), gebaut mit `npm run build:grenzen`; bei neuem
  Gebietsstand zusammen mit der Stammdatei neu bauen. `placeId` für Wien
  filtert über das Bundesland (Name + PLZ 1010 traf nur die Hälfte).
- **App-API Store-Pflichten (2026-11-30):** `DELETE /api/app/v1/me` (Konto
  löschen, Gruppen/Alben gehen an andere, `src/lib/app-api/account-delete.ts`),
  `/reports`, `/me/blocks`, Prüfung unter `/admin/meldungen` (24 h). Blockieren
  setzt die DB durch: RESTRICTIVE-Policies mit `blocked_by_me()` auf allen
  Inhaltstabellen; neue Tabelle mit Nutzerinhalten braucht dieselbe Policy
  (Wächter `reports.test.ts`). Apple-Anmeldung per ID-Token ist am Auth-Server
  an (`docker-compose.override.yml`, Bundle-ID). Vertrag `docs/app-api-launch.md`.
  Seit 2026-12-01 dazu: Plan-Begleiter `/me/plans/{id}/companion`
  (`src/lib/app-api/companion.ts`, Wetter Open-Meteo, Fahrzeit Mapbox
  Directions), E-Mail ändern über GoTrue (Vorlage `email_change.html`,
  Trigger hält `profiles.email` nach), `/.well-known/` für App-Links (404 bis
  `APP_ANDROID_CERT_SHA256` bzw. `APP_IOS_TEAM_ID` gesetzt sind).
  Plan-Erinnerungen: eine Regel für Versand, App-API und Plan-Seite
  (`planReminderSchedule` in `src/lib/push/rules.ts`, Countdown-Ziel
  `planCountdownTarget`). Registrieren unter 14 lehnt der Hook
  `hook_before_user_created` am Auth-Server mit 422 ab (Override-Datei,
  `GOTRUE_HOOK_BEFORE_USER_CREATED_*`); geteilte Event-Links löst
  `/api/app/v1/events/resolve` auf.
- **Push aufs Handy (2026-11-30):** `/api/cron/push-dispatch` jede Minute
  (`lt-cron@push-dispatch.timer`) liest neue Zeilen aus `notifications` und
  schickt sie über Expo; Ruhezeit 22 bis 6 Uhr Wien (Plan ausgenommen), iOS erst
  mit `PUSH_IOS=on`. Plan-Erinnerungen legt derselbe Lauf an. Regeln pur in
  `src/lib/push/rules.ts`, Vertrag `docs/app-api-push.md`. Neue Mitteilungsarten
  brauchen nur eine Zeile in `notifications`, kein eigener Push-Code.
- `src/app/[locale]/entdecken/page.tsx` — Liste + Smart-Suche. Entdecken,
  Event-Seite und Karte tragen seit 2026-12 dieselbe Sprache wie die Startseite
  (Entwürfe `docs/design/seiten-2026-12/`): Kopf in Markenfarbe, Titel bzw.
  Termin in Anton, keine Kästen.
- `src/app/[locale]/map/page.tsx` — Karte (immer hell) mit Liste daneben, am
  Handy als Leiste mit drei Höhen. Gewählte Bundesländer, Bezirke und
  Gemeinden sind umrandet, der Rest abgedunkelt, und die Events werden auf
  dieselbe Fläche beschnitten (`src/lib/map/area.ts`, `use-map-area.ts`).
  Bezirk und Gemeinde liefert `/api/map/area` aus
  `data/gemeinde-grenzen-at.json` (nur AT; die Zeile „Grenzen: Statistik
  Austria“ ist Pflicht). Unter Zoom 11 zählt ein Kreis alle Events, darüber
  stehen die mit ungefährem Ort in eigenen gestrichelten Ringen
  (`OVERVIEW_ZOOM` in `EventMap.tsx`); Punkt, Datum oder Schild je Markierung
  entscheidet `src/lib/map/marker-stage.ts`.
- **Freizeitaktivitäten (fn-18, zweite Inhaltssäule neben Events):**
  `src/app/[locale]/aktivitaeten/page.tsx` (Übersicht),
  `src/app/[locale]/aktivitaet/[slug]/page.tsx` (Detail, Slug→shortid-Resolver),
  `src/app/api/activities/route.ts` (Cursor-Pagination/Filter),
  `src/lib/activities/` (Taxonomie, Ingest, Resolver, Nearby-Loader,
  Indexability), Tabelle `poi_activities` + View `poi_activities_public`.
  Quelle: Feratel-Deskline `infrastructures` via
  `src/scripts/import-activities.ts` (`npm run import:activities`).
  Affiliate: `src/lib/affiliate/` (Viator-Client + Rate-Limit-Queue +
  Matching, GYG-Gerüst), `src/scripts/match-viator.ts`,
  `src/components/Activities/BookingBox.tsx` (Client!) +
  `src/app/api/activities/[id]/booking/route.ts` (noindex).
- **OSM-Freizeit-POIs (fn-18.7) — ODbL, STRIKT getrennt:** Tabelle `osm_pois`,
  `src/lib/osm/` (kuratierte Whitelist + Transform + Nearby-Loader),
  `src/scripts/import-osm-pois.ts` (`npm run import-osm-pois`, Overpass-batched
  mit Disk-Cache), Anzeige NUR als eigene Gemeinde-Hub-Sektion
  (`src/components/Osm/OsmPoisSection.tsx`) mit „© OpenStreetMap
  contributors"/ODbL-Attribution. **Nie** mit `poi_activities`/`venues` mergen,
  deduplizieren oder joinen (Share-Alike); keine eigenen OSM-Detailseiten.
- `src/app/sitemap.xml` ist ein `<sitemapindex>` auf `sitemap-core.xml`,
  `sitemap-events.xml`, `sitemap-activities.xml` (nicht mehr EINE Sitemap) —
  Builder in `src/lib/seo/sitemap-xml.ts`.
- **„Was kann man in X machen?" (2026-11):** `src/app/[locale]/was-tun/[slug]/page.tsx`,
  eine Seite je Bundesland, Tourismusregion und Gemeinde (Wien nur als
  Bundesland), Einstieg `/was-tun`. Anlass: Search Console 08 bis 11/2026,
  158 von 2,29 Mio. Impressionen bei dieser Frage; die Event-Hubs bleiben
  unverändert. Aufbau wie /entdecken: Antworttext, Regale (`HubShelves`,
  Ausflugsziele als eigenes Regal), dann alle Veranstaltungen und alle
  Ausflugsziele mit Gesamtzahl und Nachladen. Orte in
  `src/lib/was-tun/places.ts`; Regionen (`regions.ts`) haben keine eigenen
  Koordinaten, sie hängen an einer Gemeinde der Stammdaten plus Umkreis.
  Texte, FAQ, JSON-LD pur in `content.ts` (nur Deutsch, /en kanonisiert auf
  die deutsche URL). `loaders.ts` filtert und sortiert exakt wie
  `/api/events` und `/api/activities` (Ort als `bundesland` oder `bbox`),
  sonst meinen erste Seite und Nachladen verschiedene Mengen. OSM bleibt
  eigene Sektion. Säule `activities` (auf .de 404), unter drei Einträgen
  noindex. Wächter `src/__tests__/lib/was-tun/`.
  **Themen** (`/was-tun/[slug]/[thema]`, seit 2026-11-20): heute, am
  Wochenende, bei Regen, draußen, mit Kindern, kostenlos. Ein Thema ist EINE
  Zeile in `src/lib/was-tun/themes.ts` und gilt dann für jeden Ort; es
  besteht nur aus Parametern, die `/api/events` und `/api/activities`
  verstehen, und `loaders.ts` wendet dieselben an. Neuer Parameter = an
  beiden Stellen nachziehen (Wächter `themes.test.ts`). Gemessen, was trägt:
  `events.setting` ist nur bei 4 % gefüllt (taugt nicht), `price_tier =
  'gratis'` bei rund 6 %, Aktivitäten tragen `setting` fast vollständig,
  aber kein Familien-Kennzeichen; jede Themenseite sagt deshalb in einem
  Satz, woran sie die Auswahl festmacht. Sitemap führt Themenseiten nur für
  Bundesländer und Regionen. Ansicht beider Routen: `WasTunView.tsx`.
- **Region im Suchtext (2026-11-18):** `/api/events?search=` löst einen
  Regionsnamen heraus (`src/lib/search/region-in-search.ts`) und setzt den
  Regionsfilter; nur der Rest bleibt Text. Vorher lieferte „Steiermark" 250
  Events, der Filter 9.317.
- `src/app/[locale]/quellen/page.tsx` — Datenquellen & Lizenzen
  (Attributions-Pflichtseite: Deskline-POIs, OpenStreetMap/ODbL, …)
- `src/app/[bundesland]/…`, `src/app/gemeinde/[slug]`, `src/app/thema/[slug]`,
  `src/app/studenten/…` — SEO-Hub-Seiten (~2 000 Gemeinden)
- `src/app/fuer-firmen/page.tsx` — Veranstalter-Pakete (Boost 29 €, Abo 49 €/M,
  Live-Anbindung); Leads → `/api/business/lead`; Admin-Boost: `/api/admin/boost`;
  Tipp des Tages (ein Platz je Wiener Kalendertag) über
  `/api/admin/landing-feature` mit `kind='sponsored'` + `sponsor_name`
  (Pflicht), Überschneidung → 409, UI `/admin/boost`, danach `revalidateLanding()`
- `src/app/blog/…` + `src/content/blog/posts/` — 64 Posts;
  `src/components/Blog/BlogTicketBox.tsx` = Affiliate-Ticket-Box (Eventim).
  Saison-Guides (`saison-guide.yml`, `generate-saison-guide.ts`, Kalender
  `src/content/blog/saison-kalender.ts`): jeder Eintrag trägt ein `topic`
  (Titel-Suchwörter im festen Saison-Fenster, `src/lib/blog/saison-events.ts`),
  diese Events tragen den Guide, Kategorie-Events füllen nur auf. „Noch nicht
  angekündigt" nur bei leerer Themenabfrage (Gate `deniesProgramme`); Websuche
  für jeden Guide (was jedes Jahr wiederkehrt, mit Quelle), Termine und Preise
  weiter nur aus `facts` und DB-Events. Nachziehen: ohne fälligen neuen Guide
  schreibt das Script einen bestehenden neu, sobald die Themenabfrage deutlich
  mehr liefert als in `saison-state.json` (Silvester 2026-11-03: „kein
  Programm" bei über 300 Silvester-Events in der DB).
- `src/components/Events/v4/V4TicketBox.tsx` — Ticket-CTA Event-Detail
  (Eventim-exklusiv, data-track="ticket_click")
- **Ausverkauft / ausgebucht (2026-12-11):** keine Quelle liefert das, der
  Betreiber setzt nach Meldung des Veranstalters `ausverkauft` in
  `events.price_flags` (`src/lib/events/sold-out.ts`). Die Detailseite zeigt
  dann die Box `soldout` („Ausgebucht" bei freiem Eintritt, sonst
  „Ausverkauft"), die App-API dieselben Worte in der neutralen Box, das
  JSON-LD `SoldOut`. Der Sync behält das Kennzeichen (`mergePriceFlags`).
  Gemessen am 11.12.2026: die Eventseite antwortet mit `s-maxage=300`, der
  erste Abruf nach dem Deploy zeigte noch den alten Stand, der zweite den
  neuen. Ob ein neu gesetztes Kennzeichen ohne Deploy erscheint, ist nicht
  gemessen.
- `src/components/Analytics/` — PageviewTracker + ClickTracker (global im Layout)
- `src/lib/eventim/` — PFT-Feed-Client, Parser, Kategorie/Genre-Mapping, Import
- `src/lib/scrapers/` — ~144 Scraper (Registry in index.ts; `getScrapersForShard`).
  Titelwahl in Listen-Parsern über `event-title.ts`: Datum/Uhrzeit ist nie
  ein Titel (`isNamelessTitle`), übersprungen wird nur in Überschrift/Link,
  nie im Fettdruck/Fließtext. Ändert sich dadurch die ID, meldet der
  Scraper die alte als `previous_source_id` (Zeile bleibt erhalten; die
  Übernahme bleibt auf derselben Website und nimmt den Termin an ihrem Tag,
  dort zuerst den mit ihrem Titel, dann den mit ihrer Uhrzeit; auf einen
  anderen Tag nur ab morgen und bei gleichem Titel; mehrere alte IDs als
  Array, Registry: Hash und gekürzte ID der alten Lesart). IDs nie aus gekürzten Strings
  bilden: gemeinde-registry kürzte Base64 auf 18 Byte, das Datum fiel weg
  (`registryEventId`, 2026-10-11). Meldet ein Termin eine alte ID, die
  schon eine Zeile neben seiner eigenen hat (gleicher Tag, Titel, Website),
  zieht die Übernahme die alte zurück (`planSupersededRows`). Kalender,
  deren Uhrzeiten von Import zu Import kippen (innsbrucktermine.at: mal
  richtig, mal eine Stunde früher, 2026-11-03), tragen in der Registry
  `unstableTimes`: source_id aus Titel, Tag und Rang am Tag
  (`withoutStartTime`). Ausgezeichnete Namen (`eventNameNodes`:
  Schema.org-Name des Events, `.title`, `.bemHeader`, `.va_list_bez`,
  EventON) gehen Überschriften und Links vor, Text für Screenreader
  (`visibleText`: `.sr-only`, `.visually-hidden`) ist nie Teil des Titels;
  sonst entstehen „Weitere Termine vorhanden<Name>Mehr", „Detailinfos zu
  <Name>" oder „mehr lesen" (2026-10-14). Keine Liste verbotener Wörter.
  TYPO3-Kalenderkarten (`.calendarize-item`, `calendarize-card.ts`): Ende
  aus der Terminzeile, „Titel | Ort" nur auf Seiten, die den Trenner
  durchgehend setzen (anderswo Untertitel); die ID bleibt aus der Überschrift.
  Folgeseiten (`pagination.ts`): Pager-Container zuerst und maßgeblich,
  Weiter-Beschriftung nur als ganzes Wort, Ziel nur auf eigener Website,
  keine Dateien/Download-Links, nie die Seite selbst. Selbst gefundene Seiten
  holen die Gemeinde-Scraper über `BaseScraper.fetchHtml` (`fetch-html.ts`:
  nur text/html bzw. XHTML, höchstens 5 MB, gestreamt mit Abbruch); gem2go
  (eigene Weiterleitungsprüfung) und die Homepage-Suche
  (`gemeinde-event-discovery.ts`) lesen ihre Antworten über `readHtml`.
  Vorher lief Strobls 77-MB-PDF „Voranschlag 2026“ als Seite 2 in cheerio
  und sprengte den Shard (2026-10-14); gem2go las Uttendorfs
  GetDocument.ashx-PDFs als Detailseite (2026-10-17).
- `src/lib/db/supabase-sync.ts` — EINZIGER Write-Pfad Scraper→Supabase
  (confidence-basierte Upsert-Guards); kein SQLite mehr im Projekt
- `src/lib/search/smart-query.ts` — Parser/Whitelist/Ranking der Smart-Suche (pur, getestet)
- `src/lib/seo/` — GSC/CrUX-Clients (fetchWithTimeout!), Snapshot-Builder
- `src/lib/outreach/` + `/admin/outreach` — B2B-Kaltakquise (Discovery→Draft→Send)
- `src/lib/category-classifier/` — deterministischer Classifier + Taxonomie-SoT
- **Event-Dedup (2026-10):** `src/lib/pipeline/dedup-evidence.ts` (Belege
  Titel/Ort/Zeit als Relation, quellen-unabhängig) → `dedup-scorer.ts`
  (Entscheidungstabelle + Grund) → `dedup-engine.ts` (Wiener Tag, Kandidaten,
  Mehrdeutigkeits- und Widerspruchsschutz, Primary: sichtbar > aktuell
  geliefert > mit Koordinaten > sauberer Titel > Terminzeile statt
  Serien-Basiszeile > Eventim > echte Uhrzeit > bisheriger) →
  `dedup-plan.ts` (Sollzustand → nur Abweichungen, Freigabe,
  Sicherheitsventil). `src/scripts/dedup.ts` rechnet JEDEN Lauf alle
  Cluster ab dem Wiener Vortag neu (kein `--reset` mehr nötig);
  `dedup-audit.ts` macht den Schritt rot, wenn offensichtliche Dubletten
  sichtbar bleiben. Verwaiste Zeilen (Quelle liefert sie > 21 Tage nicht) und
  ältere Fassungen einer Event-Seite am selben Tag (`staleVersionIds`) sind
  nie Gegenbeleg und nie Primary; eine frische Zeile hinter einem verwaisten
  Primary wird Primary oder freigegeben, eine Freigabe neben einem
  sichtbaren Zwilling hängt sich an ihn. „Dieselbe Quelle" heißt nicht
  derselbe Ort (Aggregatoren wie gem2go): Vorgängerversionen nur von
  derselben Event-Seite oder ohne PLZ-/Bezirks-Widerspruch. Absage-Varianten
  („ABGESAGT", „entfällt", „verschoben auf <anderer Tag>") werden nie mit der
  aktiven Zeile verschmolzen. Etiketten (PLZ, Bezirk, Ortsname) sind bei
  Gemeinde-Kalendern oft die Kalender-Gemeinde, nicht der Veranstaltungsort:
  sie lösen keine Verbindung bei gleichem, konkretem Titel (≥ 3 Wörter) im
  Umkreis von 25 km. Müll-Titel (`isGarbageTitle`) verwirft schon der Sync;
  ein kaputter Titel (Datum, Beschriftung, Sprungmarke) auf der eigenen Seite
  genau eines Events bleibt sichtbar (`isGarbageRow`, eine Zeile je Seite und
  Tag), bis der Scraper den Namen liest; Listen-Beschriftungen und
  Nicht-Event-Seiten (Kontakt, Kalender, „Alle Termine") nie.
  Der Dedup unterdrückt Altbestand erst nach dem Sicherheitsventil (Grenzen:
  800 neue Duplikate am Bestand, 4.000 im Zulauf, 300 sichtbar machende
  Freigaben, 1.000 Müll; per workflow_dispatch freigebbar, Plan als
  Artefakt). `valveClass` teilt neue Duplikate ein: Zulauf (seit dem Beginn
  des letzten geschriebenen Laufs, Tabelle `dedup_runs`, höchstens 72 h
  zurück) und die Basiszeile hinter der Terminzeile ihres eigenen Tages
  zählen nicht als Bestand, sonst blockiert sich das Ventil nach einem
  Stopp selbst. Jeder Live-Lauf trägt sich als 'running' ein (Datenbank-
  Uhr) und endet als written / valve_stopped / write_failed. Golden-Sets aus echten
  Prod-Fällen: `src/__tests__/pipeline/dedup-golden*.test.ts`; neue
  Fehlerfälle dort ergänzen, keine Quellen-Sonderregeln. Vor Regeländerungen
  `npm run dedup -- --dry-run --report r.json` gegen Prod.
- `src/lib/dedup/` (Fingerprint/Jaro-Winkler, Dedup innerhalb eines Scraper-Laufs), `src/lib/series-detection/`,
  `src/lib/lineup/`, `src/lib/artist-matching.ts` — Serien / Festival-Lineups / Matching.
  Lineup-Events („Act at Festival", `source_type='derived'`) entscheidet
  `derive-events.ts` über denselben Resolver wie der Sync: ohne Eltern-Event
  der Gemeinde-Mittelpunkt des Festival-Orts (`municipality_only`, kein Pin),
  `festivals.state` nur als Bundesland-Rückfall. Jeder Lauf zieht auch den
  Bestand nach und setzt `last_seen_at`; ohne diese Sichtung zöge der Rückzug
  sie nach 30 Tagen als „Quelle tot" ein (2026-10-17).
- `.github/workflows/` — scrape-events.yml (Shards+post), import-eventim.yml, import-eventfrog.yml, tests.yml, deploy.yml
- `docs/MASTERPLAN.md` — Strategie & Betriebszustand; `docs/TAXONOMY.md` — Taxonomie

## Build & Test
```bash
npm run dev / build / start
npm test                     # Vitest, muss grün sein (CI + Deploy-Gate)
npm run scrape               # alle Scraper | --source <name> | --shard i/N
npm run scrape:pipeline      # scrape + post-processing (CI nutzt --skip-scrapers im post-Job)
npm run import:eventim       # Eventim-PFT-Feed (braucht EVENTIM_FEED_USER/PASS)
npm run import:eventfrog     # Eventfrog Public API (braucht EVENTFROG_API_KEY; --dry-run, --country AT,DE)
npm run score | dedup        # Scoring / Cross-Source-Dedup (--dry-run --report r.json;
                             # Sicherheitsventil: --max-new-duplicates / --max-releases)
npm run dedup:audit          # sichtbare Restdubletten zählen (Exit 1 über --max, Std. 100)
npm run admission:recheck    # Titel-/Zeitregeln des Freigabevertrags im Bestand
                             # (--dry-run --report r.json; --max-holds / --max-releases)
npm run link:artists         # Künstler über den Titel verknüpfen, davor aus den Titeln
                             # entdecken (nur --country DE; --dry-run --report r.json;
                             # --skip-discovery; --max-new / --max-removed /
                             # --max-lookups / --max-accepted)
npm run scrape:venues        # Venue-Feed-Ingestion
npm run regen:taxonomy       # TAXONOMY.md §3 aus Code regenerieren (--check für CI)
npm run import:activities    # Deskline-Infrastruktur-POIs → poi_activities
npm run match:viator         # Viator-Matching + Preis-Refresh (--match | --refresh |
                             # --dry-run | --limit N); braucht VIATOR_API_KEY
npm run import-osm-pois      # OSM-Freizeit-POIs → osm_pois (Overpass, Disk-Cache;
                             # --fetch-only | --skip-fetch | --region X | --dry-run)
npm run build:stammdaten     # data/gemeinden-at.json + URL-Ortsslugs neu bauen
npm run build:grenzen        # data/gemeinde-grenzen-at.json (Ortsgrenzen der App) aus den
                             # Gemeindegrenzen der Statistik Austria: <geojson> <Gebietsstand>
npm run scrape:festival-lineups | match-artists
npm run import:festivals     # data/festivals-upcoming.json → festivals + festival_artists
                             # (--dry-run | --fetch-images | --slug X); validiert vorab komplett
```

## Deployment
- **Hosting:** Vercel (Push auf master → Deploy), Functions in fra1
- **Domain:** lasstreffen.at · Health: GET /api/health
- **Secrets:** Vercel-Env (Web + Vercel-Crons) und GitHub-Actions-Secrets
  (Pipelines) sind GETRENNTE Speicher — Änderungen in beiden pflegen.

## Bekannte Issues
- Zahlen zum selben Ort stimmen nicht überall überein (Befund 2026-11-18,
  Steiermark): die Textsuche kappt bei 250 Treffern (`SEARCH_MAX_IDS`, die
  IDs reisen in der URL; „konzert" zeigt 250, egal wie viele es gibt), der
  Bundesland-Hub zählt geschätzt und mit Qualitätsschwelle (8.542), die
  Liste von /entdecken und /was-tun exakt und nur mit Koordinaten (9.317),
  der Gemeinde-Hub zeigt höchstens 60 und nennt diese Zahl. Behoben ist nur
  der Regionsname im Suchtext. Für die Kappe braucht es eine RPC, die Events
  samt Zählung liefert statt IDs (Kommentar in `api/events/route.ts`).
- Supabase Micro: `count(*) exact`/breite Scans auf `events` (~280k rows)
  laufen in Statement-Timeouts — `count: 'planned'`, MVs oder indexierte
  Pfade nutzen (MASTERPLAN §10.1/§10.4).
- Abfragen der Website auf `events` brauchen einen Index, der das Land
  führt: kommend und veröffentlicht standen am 12.11.2026 79.102 AT-Zeilen
  neben 173.849 DE-Zeilen. Unter RLS (Rolle anon) nutzt der Planer `ilike`
  und `&&` nie als Index-Bedingung (nicht leakproof), der treibende Index
  kommt aus Land, Status und Datum. Ohne ihn verwarf die Dorffeste-Abfrage
  der Startseite 97.673 Zeilen (3,9 s) und die Saison-Titelabfrage 131.129
  (7,4 s), bei 3 s Zeitgrenze für anon und einem PostgREST-Pool von 10:
  rund 20 s lang bekam jede Anfrage 504 (PGRST003), seit 09.11. fünfmal.
  Seit 12.11. `idx_events_country_start_published` und
  `idx_events_bundesland_start_published` (Migration `20261112160000`, in
  Prod ausgeführt): 0,44 s und 0,38 s. EXPLAIN für Website-Abfragen immer
  mit `set role anon` messen, der Superuser bekommt andere Pläne. Skripte
  mit vielen Einzelanfragen wiederholen einen vollen Pool über
  `retryOnPoolTimeout` (`src/lib/db/pool-retry.ts`).
- Ein Datenbankfehler ist auf einer ISR-Seite nie „keine Events“: die
  Hauptliste jeder Listen-Seite (Bundesland, Stadt, Gemeinde, Thema,
  Was tun, Studenten-Stadt) liest über `readForPage` (`src/lib/db/page-read.ts`), das
  wiederholt und dann wirft, damit Next die letzte gute Seite behält. Am
  25.12.2026 stand /niederoesterreich nach einem Deploy mit 0 Events im
  Cache. Wiederholungen im Render brauchen `unmemoized()`: React legt gleiche
  GET-Abrufe zusammen, bis dahin kamen von drei geloggten Versuchen der
  Startseite einer in der Datenbank an. Offen: die RPC
  `student_event_counts_by_bundesland` scheiterte am 25.12. in 9 von 11
  Aufrufen, /studenten zeigt dann 0 je Stadt. Die Hauptliste der Bundesländer
  (nach Score) liest seit 25.12.2026 über `idx_events_bundesland_score_published`
  (Migration `20261225160000`, in Prod ausgeführt): 0,3 ms statt 22.179
  sortierter Zeilen. Auf .de (`region_id`) fehlt das Gegenstück, Bayern sortiert
  38.284 Zeilen in 0,8 s.
- Server-Watchdog (`/opt/app/watchdog.sh`, Kopie `docs/ops/server/`): prüft
  die App lokal (von außen weist die eigene Bot-Sperre den Server mit 403
  ab) und vergleicht die Lage ohne ihre Zahlen. Vorher löste jeder
  Prozentpunkt der Platte eine neue Mail aus, 189 in drei Tagen, die
  Berichte der Pipelines gingen darin unter (2026-11-12).
- Platte des Servers (75 GB) ist der Engpass: `deploy-image.sh` bricht
  unter 4 GB frei ab (`deploy.sh` unter 8 GB). Am 30.11.2026 standen dort
  1,6 bis 4,3 GB, die Deploys von #503 und #504 scheiterten. Ursache:
  `raw_events` 8,2 GB, davon zwei Drittel Kopien, weil der Hash-Abgleich in
  `persistRawEvents` an der 1000-Zeilen-Kappe hing und der stündliche
  feratel-Sync jedes Mal neu schrieb. Behoben (Abgleich nach Hash,
  seitenweise) und bereinigt: `raw_events` 2,5 GB, Platte 87 %. Rest:
  containerd 34 GB (davon Build-Cache 13,7 GB, nicht freigebbar ohne
  Docker-Neustart), drei Tages-Dumps 4,9 GB, fremde Projekte rund 12 GB.
  Abfragen auf `raw_events` nur über schmale Spalten: eine Sortierung über
  ganze Zeilen lief am 30.11. mit Temp-Dateien in „No space left on
  device“. Vorschläge (Storage Box, Docker-Neustart, Aufbewahrung):
  MASTERPLAN §3.18.
- Eventim-Feed-Passwort stand bis 2026-07-08 in der öffentlichen Repo-History
  — Rotation bei Eventim angeraten (MASTERPLAN P0-Merker).
- Dev-Umgebung Windows/Node 24: Browser-Streaming von RSC-Seiten kann lokal
  hängen (undici-TypeError) — Prod/Vercel nicht betroffen; HTML via fetch prüfen.
- Ein halbes Emoji kostet einen ganzen Schreib-Batch: kürzt ein Scraper
  einen Text mitten im Zeichen (`slice(0, 500)`, über hundert Stellen),
  lehnt Postgres alle 100 Zeilen ab („invalid input syntax for type json“).
  Der Sync entfernt halbe Zeichen deshalb vor dem Schreiben
  (`src/lib/db/well-formed.ts`). So verlor der Eventfrog-Import bis
  2026-11-05 täglich 100 AT-Events bei grünem Lauf.
- PostgREST transportiert `.in()`-Filter im QUERY-STRING (auch bei PATCH):
  Listen IMMER auf ≤200 Elemente chunken, sonst bricht die Verbindung mit
  „TypeError: fetch failed" (im fn-18-Vollimport zweimal reproduziert).
  Write-Batches ≤500 Rows. Upserts müssen ALLE NOT-NULL-Spalten führen.
- PostgREST (Hetzner) liefert pro Antwort höchstens 1000 Zeilen, still und
  ohne Fehler: `.limit(5000)` gibt 1000 zurück, eine kurze Seite heißt nicht
  Ende. Mehr als 1000 Zeilen nur über `fetchAllRows`/`forEachPage`
  (`src/lib/db/fetch-all.ts`); Wächter `postgrest-row-cap.test.ts`. So lief
  der Dedup bis 2026-09-24 nur über vergangene Tage.
- Ganze Tabellen nach id blättern, nicht mit Offset (`forEachPageById` in
  `src/lib/db/fetch-all.ts`): eine Offset-Seite liest alle Zeilen davor mit
  (Bericht über 430.811 Events gegen Prod: 3 min 46 s mit Offset, 32 s nach
  id, gleiches Ergebnis). Baut ein Deploy das App-Image auf dem Datenbank-Server,
  reicht das für den Statement-Timeout: Bericht des AT-Nachtlaufs am
  05.11.2026 bei Offset 186.000, Abdeckung am 03.11. Lesefehler durch
  Überlast (`statement timeout`, `fetch failed`) wiederholt `readWithRetry`
  knapp fünf Minuten lang, andere werfen sofort. Ein Lesefehler ist nie
  „nichts zu tun“: der Kategorieschritt meldete so am 05.11. Erfolg. Wächter
  `fetch-all-keyset.test.ts`, Befund MASTERPLAN §3.15.
- Funktionen in public sind seit 2026-10-08 standardmäßig NICHT öffentlich
  (Default-Privileges von supabase_admin und postgres, Migration
  `20261008130000_funktionen_execute_rechte.sql`): neue oder per DROP neu
  angelegte Funktionen bekommen EXECUTE nur für Eigentümer, postgres und
  service_role. Öffentliche RPCs brauchen ein ausdrückliches
  `GRANT EXECUTE ... TO anon, authenticated`. Sperren immer
  `FROM PUBLIC, anon, authenticated` zusammen, einzeln greift keins.
  Bedarf je Funktion: `docs/ops/funktionsrechte-prod-stand-2026-10-08.md`.
  Bis 2026-10-08 konnte jeder über `bulk_update_event_publish` Events
  verstecken (Einzelrechte aus Supabase-Cloud, per Restore mitgenommen;
  Sperre `20261008120000_rpc_schreibrechte_anon_entziehen.sql`). Wächter für
  schreibende SECURITY-DEFINER-Funktionen: `security-definer-grants.test.ts`
  (Migrationen, anon und authenticated, spätere GRANTs) und RPC
  `audit_public_write_rpcs` im Pipeline-Schritt `security_audit`
  (Live-Stand, auch MERGE und Definer-Hüllen).
- Maintenance-SQL (`ANALYZE`, `CREATE INDEX` nach Bulk-Load) geht NICHT über
  PostgREST/Service-Key — Index-Migrationen liegen als eigene Datei vor und
  werden samt `ANALYZE` im Supabase-Dashboard/MCP ausgeführt (Muster:
  `20260724121000_poi_activities_indexes.sql`, `20260727091000_osm_pois_indexes.sql`).
- API-Rechte in `public` (2026-10-08): Die Default-Privileges geben anon/
  authenticated auf jede neue Tabelle und View ALLE Rechte, Schutz kommt nur
  aus RLS. Ein Event-Trigger (`api_rollen_neue_objekte_absichern`) schaltet
  deshalb bei jedem CREATE TABLE RLS ein und nimmt neuen Views die
  Schreibrechte. Neue Tabelle, die anon lesen soll → Policy anlegen, sonst
  liefert sie still nichts. Views laufen mit Owner-Rechten an der RLS vorbei:
  nie Schreibrechte für anon/authenticated vergeben.
  Migrationen: `20261008120000_api_rollen_rechte_zurueckschneiden.sql`, `20261008120100_api_rollen_neue_objekte.sql`.
  `event_artists` (fn-30, `20261029200000_event_artists.sql`): RLS an,
  Select-Policy `event_artists_public_read` für anon/authenticated, Schreiben
  nur service_role (Import); nach dem Ausführen `NOTIFY pgrst, 'reload
  schema'`, sonst kennt PostgREST weder die Tabelle noch den FK für
  `events!inner`.
- `profiles` ist spaltenweise gesperrt (2026-11-21, Migrationen
  `20261121120000` Funktionen, `20261121120100` Sperre; Reihenfolge:
  Schritt 1, Deploy, Schritt 2, als `supabase_admin`): anon liest keine
  Zeile, authenticated von jeder Zeile nur `id, first_name, last_name,
  avatar_url, role`. Jede andere Spalte und `select('*')` enden mit 42501,
  auch auf der eigenen Zeile und auch als Filter oder Sortierung. Eigenes
  Profil: `rpc('get_my_profile')`; Personensuche: `rpc('search_profiles',
  { p_query })` (Name als Teilwort, E-Mail nur exakt, gibt nie eine Adresse
  zurück); Admin-Listen: `/api/admin/users` mit Service-Key. `role` bleibt
  lesbar, weil 14 Policies anderer Tabellen sie mit den Rechten des Aufrufers
  prüfen. Neue Spalten sind von selbst gesperrt. Vorher waren mit dem
  Anon-Key 99 Profile samt E-Mail lesbar. Die SELECT-Policies von
  `memories`, `memory_participants`, `memory_photos` laufen über
  `is_memory_member(memory_id)`: Policies, die sich gegenseitig abfragen,
  enden für jede Rolle mit 42P17. Wächter `profiles-memories-rls.test.ts`
  (Migrationen und jede `profiles`-Abfrage im Code).
- Viator-Monetarisierung (fn-18.5) ist gebaut, aber erst scharf, wenn das
  Partner-Konto steht: `VIATOR_API_KEY` muss in BEIDE Stores (GitHub-Actions
  UND Vercel-Env). Ohne Key liefert `/api/activities/[id]/booking` nichts und
  die BookingBox rendert nichts. **Viator-ToS: Viator-Inhalte dürfen NICHT
  indexiert werden** — deshalb ist die BookingBox eine Client-Komponente, die
  ihre Daten erst im Browser von der noindex-API-Route holt; nie Produktdaten
  ins ISR-HTML, in Sitemaps oder Exporte ziehen. Deeplink-`pid`-Format und
  Freitext-Suchpfad sind ohne Portal-Zugriff unverifiziert und deshalb per Env
  konfigurierbar (TODO(viator-onboarding) im Code). GetYourGuide ist nur ein
  Helper-Gerüst hinter Feature-Flag (kein Konto, Format unverifiziert).
- Hetzner-Server: `/opt/app/isr-guard.sh` (lt-isr-guard.timer, alle 15 min)
  erzeugt den nextjs-app-Container neu, um den ISR-Cache im Writable-Layer zu
  verwerfen (6–17 s Downtime, Caddy antwortet 502 „connection refused" /
  „lookup nextjs-app … server misbehaving"). Bis 2026-10-17 maß er die GESAMTE
  Platte (Schwelle 70 %) und lief, als das Envoy-Access-Log (14,2 GB, keine
  Rotation) die Platte dauerhaft auf 77 % hielt, ab 06.10. in einer Schleife:
  95 Recreates am Tag, 96 % aller 502-Antworten. Seit 17.10. zählt nur der
  Writable-Layer (`docker inspect -s`, SizeRw ≥ 8 GB; Notbremse ab 90 %
  Platte), sonst nur ein Logeintrag in `/var/log/lt-isr-guard.log`. Container-
  Logs rotieren per `logging:` in den Compose-Dateien (100 MB × 5), ein
  `daemon.json` würde ohne live-restore einen Docker-Neustart = Vollausfall
  brauchen. Bei 502-Bursts im Minutenraster zuerst dieses Log lesen
  (MASTERPLAN §3.13).

<!-- BEGIN FLOW-NEXT -->
## Flow-Next

This project uses Flow-Next for task tracking. Use `.flow/bin/flowctl` instead of markdown TODOs or TodoWrite.

**Quick commands:**
```bash
.flow/bin/flowctl list                # List all epics + tasks
.flow/bin/flowctl epics               # List all epics
.flow/bin/flowctl tasks --epic fn-N   # List tasks for epic
.flow/bin/flowctl ready --epic fn-N   # What's ready
.flow/bin/flowctl show fn-N.M         # View task
.flow/bin/flowctl start fn-N.M        # Claim task
.flow/bin/flowctl done fn-N.M --summary-file s.md --evidence-json e.json
```

**Creating a spec** ("create a spec", "spec out X", "write a spec for X"):

A spec = an epic. Create one directly — do NOT use `/flow-next:plan` (that breaks specs into tasks).

```bash
.flow/bin/flowctl epic create --title "Short title" --json
.flow/bin/flowctl epic set-plan <epic-id> --file - --json <<'EOF'
# Title

## Goal & Context
Why this exists, what problem it solves.

## Architecture & Data Models
System design, data flow, key components.

## API Contracts
Endpoints, interfaces, input/output shapes.

## Edge Cases & Constraints
Failure modes, limits, performance requirements.

## Acceptance Criteria
- [ ] Testable criterion 1
- [ ] Testable criterion 2

## Boundaries
What's explicitly out of scope.

## Decision Context
Why this approach over alternatives.
EOF
```

After creating a spec, choose next step:
- `/flow-next:plan <epic-id>` — research + break into tasks
- `/flow-next:interview <epic-id>` — deep Q&A to refine the spec

**Rules:**
- Use `.flow/bin/flowctl` for ALL task tracking
- Do NOT create markdown TODOs or use TodoWrite
- Re-anchor (re-read spec + status) before every task

**More info:** `.flow/bin/flowctl --help` or read `.flow/usage.md`
<!-- END FLOW-NEXT -->
