# Cloudflare (Free) als Proxy vor lasstreffen.at (Oktober 2026)

Stand: Plan geschrieben 2026-10-17, vor jeder Änderung. Jeder Schritt hat
einen Rückweg. Was hier als „geprüft“ steht, wurde am Live-System oder in der
Cloudflare-Doku nachgelesen, nichts davon ist angenommen.

## 1. Warum

AdSense ist seit 16.09.2026 wegen ungültiger Zugriffe eingeschränkt. Drei
Bot-Wellen wurden nacheinander einzeln in Caddy gesperrt (AWS-Headless-Farm
per UA, Tencent-Farm per Rechenzentrums-Netzen, Baidu-Render-Crawler
Chrome/99 aus 116.179.33.x per UA und Netz). Caddy sieht nur die eigene
Site; Cloudflare bewertet Clients über Millionen Sites (TLS-Fingerprint,
IP-Reputation, JS-Detections) und stellt unbekannten Automaten eine
Challenge, bevor sie Next.js, Postgres und AdSense erreichen.

## 2. Ist-Stand (gemessen 2026-10-17)

- DNS bei Internex (ns1-4.internex.at), TTL 3600. Zone (per dig gegen
  ns1.internex.at, AXFR verweigert, deshalb per Einzelabfrage):

  | Name | Typ | Wert | Zweck |
  |---|---|---|---|
  | lasstreffen.at | A | 157.180.42.4 | Website (Caddy auf Hetzner) |
  | www.lasstreffen.at | CNAME | lasstreffen.at | Caddy leitet auf Apex um |
  | api.lasstreffen.at | A | 157.180.42.4 | Supabase-API (Envoy hinter Caddy), apikey-Header |
  | neu.lasstreffen.at | A | 157.180.42.4 | Vorschau, noindex |
  | flights.lasstreffen.at | A | 157.180.42.4 | Altlast, kein Caddy-Site-Block (erst im Internex-Editor gesehen, 2026-10-21) |
  | lasstreffen.at | MX 10 | mail.lasstreffen.at | Ziel existiert nicht (Altlast, unverändert übernehmen) |
  | lasstreffen.at | TXT | brevo-code:136d683d506a145222964bc7ba7ebf9d | Brevo-Domainverifizierung |
  | lasstreffen.at | TXT | google-site-verification=yaXJSoHMatdzCq5abG9_Hz1_3uBlCMejRBcPOUOBe90 | Search Console |
  | _dmarc.lasstreffen.at | TXT | v=DMARC1; p=none; rua=mailto:rua@dmarc.brevo.com | DMARC |
  | brevo1._domainkey | CNAME | b1.lasstreffen-at.dkim.brevo.com | DKIM Brevo |
  | brevo2._domainkey | CNAME | b2.lasstreffen-at.dkim.brevo.com | DKIM Brevo |

  Kein AAAA, kein CAA, kein SPF-TXT.
- Caddy v2.11.4 (Image `lasstreffen/caddy-ratelimit:2.11`, Container
  `supabase-caddy`, Caddyfile `/opt/supabase/volumes/proxy/caddy/Caddyfile`
  als `/etc/caddy`). Zertifikate Let's Encrypt (lasstreffen.at gültig bis
  29.11.2026, Erneuerung ab ~30.10.). Rate-Limits mit `key {client_ip}`,
  Bot-Sperren über `remote_ip`-Listen `dc-ranges.caddy` (10.159 Netze) und
  `verified-bots.caddy` (724 Netze), wöchentlich per `lt-dc-ranges.timer`.
  Cloudflare-Netze (14 IPv4, 6 IPv6) überschneiden sich mit keiner der
  beiden Listen (per ipaddress.overlaps geprüft).
- Serverseitige Aufrufe der eigenen Domain: nur `watchdog.sh`
  (`https://lasstreffen.at/api/health`, alle 15 min). `lt-cron@*`,
  `deploy.sh`, `isr-guard.sh` gehen auf `127.0.0.1:3000`. GitHub Actions
  rufen nur `api.lasstreffen.at` (bleibt DNS-only) und SSH.
- Next.js liest die Client-IP aus dem ersten Eintrag von `X-Forwarded-For`
  (`src/lib/rate-limit.ts`, `/api/analytics`, `/api/events/[id]/interact`).

## 3. Cloudflare-Fakten, die den Plan bestimmen (Doku gelesen 2026-10-17)

- **Bot Fight Mode (Free)** stellt erkannten Automaten rechenintensive
  Challenges, schaltet JS-Detections zwingend ein und **lässt sich nicht
  per WAF-Regel überspringen** („you cannot bypass or skip Bot Fight Mode
  using WAF custom rules or Page Rules“). Einzige Ausnahme: „will not
  trigger if an IP Access rule matches the request first“. Deshalb bekommt
  der eigene Server 157.180.42.4 eine IP-Access-Regel „Allow“.
  Verified Bots sind laut Doku „historically excluded in default bot
  configurations across all plans“; das wird nach dem Cutover mit der
  Search-Console-URL-Prüfung belegt, nicht angenommen.
- **`cf.threat_score` ist dauerhaft 0** („Now, the threat score is always
  0“; „we do not recommend creating rules based on the threat score“).
  Eine „Managed Challenge bei niedrigem Traffic-Score“ ist auf Free nicht
  mehr baubar. Ersatz, mit denselben Mitteln (WAF Custom Rules, Free: 5
  Regeln, Operatoren ohne Regex): Managed Challenge für Clients mit
  Chrome-Build unter 140 (alle drei Wellen fuhren veraltete Builds; echte
  Nutzer mit altem Browser lösen die Challenge einmal) und für
  nicht-verifizierte Clients aus China (Herkunft der Baidu-Welle), jeweils
  mit `not cf.client.bot` und ohne robots.txt.
- **Security Level** ist nur noch der Schalter für „Under Attack“, bleibt
  aus.
- **ACME:** Cloudflare schreibt zu Always Use HTTPS „This process does not
  impact certificate validation“. Ob Let's Encrypt HTTP-01 durch den Proxy
  samt Bot Fight Mode funktioniert, wird direkt nach dem Cutover mit einem
  Wegwerf-Hostnamen (`cf-test.lasstreffen.at`, proxied) belegt: Caddy muss
  dafür ein neues Zertifikat bekommen. Scheitert das: DNS-01 über
  `caddy-dns/cloudflare` (Image neu bauen) oder Cloudflare Origin CA.
- **Cache:** Cloudflare cacht standardmäßig nur bekannte statische
  Dateiendungen, nie HTML. Zusätzlich zwei Cache Rules: „Eligible“ nur für
  `/_next/static/*`, `/_next/image*`, `/icons/*`, `/images/*`,
  `/favicon*`; alles andere „Bypass“. Damit kann keine RSC-/HTML-Antwort
  (Vary auf RSC-Header, personalisierte Cookies) am Edge landen.
- **Email Address Obfuscation** (Free-Default an) schreibt `@`-Adressen im
  HTML um und wird abgeschaltet (RSC-Payload, Impressum). Rocket Loader
  bleibt aus. Browser Integrity Check bleibt im Default (an).

## 4. Schritte

### Schritt A: Caddy vorbereiten (vor dem Cutover, gefahrlos)

Solange kein Cloudflare-Netz verbindet, ist `client_ip` gleich `remote_ip`;
die Änderung ist vor dem Cutover wirkungslos und danach notwendig.

1. Backup `Caddyfile.bak-2026-10-17-vor-cloudflare`.
2. Neues Skript `/opt/app/update-cf-ranges.py`: lädt
   `https://www.cloudflare.com/ips-v4` und `ips-v6`, schreibt bei
   plausibler Größe (mind. 10 IPv4-, 3 IPv6-Netze) atomar
   `cf-trusted-proxies.caddy` mit `trusted_proxies static <Netze>`.
   Wrapper `update-cf-ranges.sh` (validate, reload, sonst alte Datei
   zurück), `lt-cf-ranges.timer` täglich 04:20 UTC.
3. `update-dc-ranges.py`: Listen als `client_ip` statt `remote_ip`
   ausgeben (bestehende Dateien per sed umgestellt, der Timer schreibt sie
   künftig so).
4. Caddyfile: globaler Block
   `servers { import cf-trusted-proxies.caddy; client_ip_headers CF-Connecting-IP X-Forwarded-For }`;
   `@baidu_net` von `remote_ip` auf `client_ip`. Der Supabase-Block
   (`not remote_ip private_ranges 157.180.42.4/32`) bleibt, weil
   api.lasstreffen.at DNS-only bleibt.
5. `caddy validate`, `caddy reload`, danach `curl -I https://lasstreffen.at`
   200 und ein 403-Test gegen `@baidu_render_ua` (UA Chrome/99).

Rückweg: `cp Caddyfile.bak-2026-10-17-vor-cloudflare Caddyfile && caddy reload`.

### Schritt B: Cloudflare-Zone anlegen (braucht Cloudflare-Konto)

Per API (Token mit Zone:Read, DNS:Edit, Zone Settings:Edit, Zone WAF:Edit,
Firewall Services:Edit, Bot Management:Edit, Cache Rules:Edit) oder im
Dashboard:

1. Zone `lasstreffen.at`, Plan Free, Typ „full“. Cloudflare nennt zwei
   Nameserver (`*.ns.cloudflare.com`), diese Werte gehen an den User.
2. DNS-Records aus Abschnitt 2 anlegen. Proxied (orange): nur `@` (A) und
   `www` (CNAME). DNS-only (grau): `api`, `neu`, MX, TXT, DKIM-CNAMEs.
3. SSL/TLS: `ssl = strict` (Full strict), `always_use_https = on`,
   `min_tls_version = 1.2`, `tls_1_3 = on`, `automatic_https_rewrites = on`.
4. `email_obfuscation = off`, `rocket_loader = off`, `brotli = on`,
   `http3 = on`, `ipv6 = on` (Cloudflare beantwortet AAAA selbst; Caddy
   erreicht Cloudflare nur über IPv4, das ist richtig so).
5. Bot Fight Mode an (`PUT /zones/{id}/bot_management {"fight_mode": true}`),
   `ai_bots_protection` auf „disabled“ (robots.txt und Caddy regeln KI-Crawler
   selbst; Caddy lässt GPTBot/Claude/Perplexity bewusst zu).
6. IP Access Rule: Allow 157.180.42.4 (Watchdog, Crons, Container-Egress).
7. WAF Custom Rules (Phase `http_request_firewall_custom`), alle mit
   `not cf.client.bot and http.request.uri.path ne "/robots.txt"`:
   - Managed Challenge: `http.user_agent contains "Chrome/"` und Build < 140
     (als `contains`-Liste „Chrome/4“ … „Chrome/9“, „Chrome/10“ … „Chrome/13“).
   - Managed Challenge: `ip.src.country eq "CN"`.
   - Block: `http.user_agent contains "Chrome/99.0.4844.51"` (bekannte Welle,
     Caddy gibt dasselbe 403; doppelte Schicht ist Absicht).
   - Interaktive Challenge (seit 2026-10-23): `starts_with(http.request.uri.path, "/en/")
     and http.request.method eq "GET" and http.referer eq ""`. Zuerst als
     Managed Challenge angelegt (18:46 UTC); die Welle bestand sie, denn danach
     kamen ihre Pageviews weiter an, jetzt mit der eigenen URL als Referrer (die
     Umleitung nach bestandener Challenge). Seit 18:54 UTC `challenge`
     (interaktiv, ein Klick, dann cf_clearance-Cookie). Hintergrund: ab
     21.10. abends crawlte ein echtes Chromium 151 (passende Sec-CH-UA,
     Accept-Language en-US) über Residential-Proxys (jede Pageview eine neue IP,
     ~4.300 Pageviews/Tag = 80 % aller Pageviews, 90 % davon /en, Referer immer
     leer) an Bot Fight Mode vorbei und löste 86 `ad_request` in zwei Tagen aus.
     Menschen erreichen /en fast nur über Google (Referer gesetzt); RSC- und
     Prefetch-Requests tragen einen Referer. Beleg nach dem Anlegen: Direktaufruf
     einer /en-Event-Seite ohne Referer → `Cf-Mitigated: challenge`, mit
     Google-Referer → 200, deutsche Seite ohne Referer → 200.
   - auto-Regel (5. und letzter Slot im Free-Plan, seit 2026-10-23): pflegt
     `/opt/app/traffic-audit.py` täglich (Timer `lt-traffic-audit`, 05:35 UTC),
     `cf-setup.py` lässt Regeln mit Beschreibung `auto:` beim PUT stehen.
     Inhalt: `http.user_agent in {…}` der Kennungen mit Bot-Signatur und
     Referer leer, Aktion interaktive Challenge. Stufen und Merkmale stehen
     im Kopf des Skripts, die Grenzwerte seit 2026-12-25 nur in der Tabelle
     `ops_private_config` (dieses Repo ist öffentlich). Bericht (Pageviews, Nachtanteil,
     ad_request je IP, Caddy-403, auffällige Kennungen, Anzeigen-Anforderungen
     mit Bot-Muster) geht per Brevo an ALERT_EMAIL; Log
     `/var/log/lt-traffic-audit.log`, Zustand `/var/lib/lt-traffic-audit/state.json`.
     Trockenlauf: `python3 /opt/app/traffic-audit.py --dry-run --hours 48`.
     Kopie im Repo: `docs/ops/cloudflare/traffic-audit.py` (+ Unit-Dateien).
   - Stand seit 2026-12-10 (Abschnitt 6): die Regeln „Chrome-Build unter 140“
     und „China“ sind eine Regel, `traffic-audit.py` pflegt zwei auto-Regeln
     (Sperre an erster Stelle, Challenge am Ende).
8. Cache Rules: Eligible für die statischen Pfade aus Abschnitt 3 (Edge-TTL
   „respect origin“), Bypass für alles andere.

Rückweg vor dem Nameserver-Wechsel: Zone löschen, nichts ist live.

#### Stand Schritt B (ausgeführt 2026-10-21 per API, Skript `docs/ops/cloudflare/cf-setup.py`, Kopie von `/root/cf-setup.py` auf dem Server)

Zone-ID `962399ba2ed7d14167caf40733fdee2d`, Account `d3d4ab2e3819ff7f3144e45f00c81b2e`,
Plan Free, Status pending. Nameserver: **cortney.ns.cloudflare.com** und
**jacob.ns.cloudflare.com**. Alle 10 Records, 13 Einstellungen, Bot Fight
Mode (braucht `enable_js: true` im selben PUT, sonst 10400), IP-Access-Allow
157.180.42.4, 3 WAF-Regeln und 2 Cache-Regeln sind angelegt und
zurückgelesen. Token liegt IP-gefiltert in `/root/.cloudflare-token`; der
Server geht per IPv6 raus, API-Aufrufe deshalb immer mit IPv4 (`curl -4`).
Der Proxy ist erst nach der Delegation aktiv: vor dem Wechsel antwortet
Cloudflares Nameserver mit der Origin-IP.

### Schritt C: Nameserver bei Internex umstellen (User)

Der User trägt bei Internex die zwei Cloudflare-Nameserver ein (ersetzt
ns1-4.internex.at). Cloudflare prüft die Delegation automatisch
(Statusmail „active“), die Universal-SSL-Edge-Zertifikate werden dabei
ausgestellt. Vorher: Internex-TTL steht auf 3600, die Umschaltung ist
weltweit innerhalb von Stunden durch (NS-Caches bis 48 h).

Rückweg: Nameserver bei Internex zurück auf ns1-4.internex.at. Die
Internex-Zone bleibt unverändert bestehen und ist sofort wieder
autoritativ; Caddy läuft die ganze Zeit unverändert weiter, weil der
Origin direkt erreichbar bleibt.

### Schritt D: Belege nach dem Cutover

1. `curl -sI https://lasstreffen.at/` zeigt `cf-ray` und `server: cloudflare`.
2. Caddy-Log (`/data/bot-access.log` bzw. Zugriff per `curl` mit
   gesperrtem UA): Feld `client_ip` ist die echte Client-IP, `remote_ip`
   ein Cloudflare-Netz.
3. Search Console URL-Prüfung „Live-URL testen“ auf einer Event-Seite:
   Abruf erfolgreich, kein Challenge-HTML. Zusätzlich Caddy-Log: Googlebot
   mit `client_ip` aus den Google-Netzen.
4. `curl https://lasstreffen.at/api/health` liefert 200 JSON; Watchdog
   bleibt grün (Allow-Regel greift).
5. Event-Seite im Browser: `pagead2.googlesyndication.com/.../adsbygoogle.js`
   im Netzwerk-Log geladen, Konsole ohne CSP-Fehler.
6. Rate-Limit: 125 Seitenabrufe in einer Minute von einem Client
   (Browser-UA) über Cloudflare, ab 121 kommt 429 von Caddy (Beleg, dass
   `{client_ip}` die echte IP zählt und nicht das Cloudflare-Netz).
7. ACME: `cf-test.lasstreffen.at` (proxied) mit Site-Block anlegen, Caddy-Log
   zeigt „certificate obtained“; danach beides wieder entfernen.
8. Bot-Welle: `curl -A "<Chrome/99-UA>"` über Cloudflare bekommt 403
   (Cloudflare-Block oder Caddy); im Cloudflare-Security-Dashboard
   erscheinen Challenges/Blocks.

#### Ergebnis Schritt C und D (2026-10-21)

Internex-Eintrag 14:05 (lokal), nic.at-Zone mit der Delegation ab 15:00,
Cloudflare-Status active um 15:00, Universal-SSL-Paket active 15:08. In den
acht Minuten dazwischen scheiterte HTTPS am Edge (Apex und www waren
kurzzeitig auf DNS-only zurückgenommen). Alle Belege aus Schritt D sind
erbracht und in MASTERPLAN §3.14 festgehalten. Googlebot-Nachweis aus dem
Caddy-Volllog (log_skip für zehn Minuten aus, 13:12 bis 13:24 UTC): 7
Googlebot-Abrufe und 22 bingbot-Abrufe kamen über Cloudflare-Netze an und
bekamen 200, `client_ip` aus 66.249.68.x bzw. 157.55.39.x/207.46.13.x/
52.167.144.x, also kein `@fake_searchbot`-403 und keine Challenge. Der
Search-Console-Live-Test ist damit nur noch Zusatzkontrolle.

### Schritt E: Dokumentation

MASTERPLAN Betriebsteil (Abschnitt 3) um den Cloudflare-Stand ergänzen,
dieses Dokument verlinken, CLAUDE.md-Betriebsnotiz. Danach PR auf master.

## 5. Bekannte Nebenwirkungen

- Watchdog (`watchdog.sh`) geht nach dem Cutover über Cloudflare; dank
  IP-Access-Allow ohne Challenge. Bricht die Allow-Regel, meldet er
  „Health-Endpoint liefert HTTP 403“: das ist dann ein echter Befund
  (Cloudflare blockt den Server), kein Fehlalarm.
- Caddy versucht beim Erneuern auch TLS-ALPN-01, das hinter dem Proxy
  scheitert; Caddy fällt selbst auf HTTP-01 zurück. Bleibt der ACME-Beleg
  (D7) aus, wird auf DNS-01 umgestellt, bevor am 30.10. die Erneuerung
  ansteht.
- Cloudflare-Logs sind auf Free nur 24 h im Dashboard sichtbar; die
  Beweislage für Abuse-Meldungen bleibt deshalb das Caddy-Log mit
  `client_ip`.

## 6. Nachtrag 2026-12-10: Welle, die die Challenge löst

Anlass: AdSense meldete 5.683 Seitenaufrufe aus den USA bei 5 Impressionen.

**Befund (analytics_events, 30 Tage bis 10.12., nur lasstreffen.at):**

- Eine Kennung, `Mozilla/5.0 (Windows NT 10.0; Win64; x64) … Chrome/154.0.0.0
  Safari/537.36`, machte 29.981 von 69.137 Pageviews (43 %), von 29.111 IPs,
  29.879 von 29.930 Sitzungen mit genau einer Seite, jede Stunde des Tages
  rund 1.250 Pageviews, Google-Referrer 7. Beginn 12.11., Spitze 15.11. mit
  2.899, zuletzt rund 700 am Tag. Länder in der Stichprobe (Kopfzeile
  `Cf-Ipcountry`, 8 Abrufe): ID, US, BD, PY, also wieder ein
  Residential-Proxy-Netz wie am 23.10.
- 10.463 dieser Pageviews kamen mit `__cf_chl_tk` im Referrer an: die Welle
  löst die interaktive Challenge der /en-Regel. Ein Captcha auf weiteren
  Seiten hätte nur Menschen getroffen.
- Das Audit sah sie nicht. Nach bestandener Challenge ist die eigene Seite der
  Referrer; das zählte als „hat Referrer“ (53 % ohne statt 100 %).
- Anzeigen: 23 `ad_request` auf 29.981 Pageviews, AdSlot hielt. `adsbygoogle.js`
  lud aber bei jeder Seitenladung, AdSense zählte den Seitenaufruf.
- `neu.lasstreffen.at` (DNS-only) ging ohne Cloudflare, Bot-Sperren und
  Rate-Limits an Next.js. `Reflectionbot/1.0` (rendert mit Chromium 159, aus
  16.216.x) holte dort 218 Seiten in 17 Minuten, rund 18.000 am Tag. Im
  Tracker taucht er nicht auf.
- Aus den USA kommen daneben vor allem verifizierte Crawler ohne JavaScript
  (Stichprobe 12 Minuten: bingbot 653, OAI-SearchBot 345, Googlebot 29).

**Umgesetzt:**

1. `AdSenseScript` lädt `adsbygoogle.js` erst nach einer echten Nutzergeste
   (`src/lib/ads/human-gesture.ts`, dieselbe Regel wie in `AdSlot`). Eine
   Seitenladung ohne Geste erreicht AdSense nicht mehr, egal woher sie kommt.
2. `traffic-audit.py`: Rückkehr aus der Challenge (Referrer mit `__cf_chl_tk`
   oder die eigene Seite) zählt als ohne Referrer und als gelöste Challenge.
   Eine rotierende Kennung (Signatur R), die die Challenge löst (mehrfach und mit einem Mindestanteil), bekommt eine Sperre statt einer Challenge, in einer
   zweiten auto-Regel an erster Stelle des Rulesets. Weiter hinten erreichte
   sie /en nie: dort beendet die Challenge-Regel die Auswertung, und wer sie
   löst, kommt mit Referer zurück. Gesperrte Kennungen verfallen nach einer Frist
   (im Tracker sind sie nicht mehr zu sehen), Kennungen mit „google“ im Namen
   (Mediapartners-Google) werden nie bewertet.
3. `cf-setup.py`: Chrome-Build und China in einer Managed-Challenge-Regel, damit
   der fünfte Platz für die Sperre frei ist; auto-Sperren stehen beim PUT vorn.
4. Caddy: `neu.lasstreffen.at` leitet mit 301 auf `lasstreffen.at` weiter.

**Belege 10.12., 13:04 bis 13:10 UTC:** Trockenlauf markiert genau diese
Kennung (661 Pageviews, 660 IPs, 100 % ohne Referrer, 313 gelöste Challenges,
„R → Sperre“). Nach dem scharfen Lauf von außen: Chrome/154 ohne Referer 403
(Sperrseite) auf `/entdecken`, `/en`, `/en/events/…`; mit Google-Referer und
für `robots.txt` durchgelassen; Chrome/158 ohne Referer 200 auf `/` und
`/entdecken`, Challenge auf `/en/…` wie bisher.

**Rückwege:** `/opt/app/traffic-audit.py.bak-2026-12-10`,
`/root/cf-setup.py.bak-2026-12-10`, Regelstand vorher
`/root/cf-waf-rules.bak-2026-12-10.json`, Zustand
`/var/lib/lt-traffic-audit/state.json.bak-2026-12-10`,
`Caddyfile.bak-2026-12-10-vor-neu-redirect`. Die Sperre allein nimmt man
zurück, indem man die Kennung aus `state.json` löscht und das Audit laufen lässt.

**Offen:** Der API-Token hat kein Analytics-Recht; wie oft die Sperre greift,
zeigt nur das Dashboard (Security → Events). Die Sperre hängt am leeren
Referer: setzt die Welle künftig einen, hält nur noch Schicht 1.

### Nachtrag 2026-12-12: dieselbe Welle, auf vier Versionen verteilt

Die letzte Pageview von Chrome/154 Windows kam am 10.12. um 13:03 UTC. Am
11.12. um 09:31 UTC begann dasselbe Muster über Chrome/150 bis 153 Windows:
91 Pageviews von 91 IPs in 91 Sitzungen bis 12.12. vormittags, kein
Google-Referrer, kein `ad_request`, nur `/events` und `/en/events`, alle 30
Aufrufe von /en mit gelöster Challenge. 75 % der Event-Seiten hatten einen
Termin, der 1 bis 4 Tage vorbei war (Chrome/154: 79 %, Chrome ab 155: 16 %).
Je Version war das zu wenig für die erste Stufe des Audits. Ob derselbe Betreiber dahintersteht, zeigen die Daten
nicht.

**Umgesetzt:** zweite Stufe S in `traffic-audit.py`. Längeres Fenster,
kleinere Mindestzahl, dafür fast jede Pageview mit neuer IP und neuer Sitzung
und kein Google-Referrer. Die Sitzung
schützt einen Menschen hinter wechselnden Adressen: er hat viele Pageviews in
einer Sitzung. Sperre nach mehreren gelösten Challenges, sonst Challenge.
Rückrechnung über die 30 Audit-Läufe vom 13.11. bis 12.12.: 12 Kennungen,
jede mit genau einer Sitzung je Pageview und höchstens 5 `ad_request` je
Fenster. Darunter ein zweites Muster, das seit Wochen läuft: Chrome/148 bis
150 (Windows und Mac), je rund 200 Pageviews in 30 Tagen, die meisten auf
/en mit gelöster Challenge.

**Belege 12.12., 10:19 UTC:** Der scharfe Lauf sperrt Chrome/150, 152 und 153
Windows. Chrome/151 kam erst später dazu. Von außen: Chrome/152 ohne Referer 403 auf `/entdecken`, mit
Google-Referer 200, Chrome/158 ohne Referer 200.

**Rückweg:** `/opt/app/traffic-audit.py.bak-2026-12-12`; eine einzelne Sperre
nimmt man zurück wie oben. Die Sperre trifft auch Menschen mit genau dieser
Kennung, wenn sie ohne Referer kommen.

### Nachtrag 2026-12-14: aktuelle Kennung, nur aus zwei Ländern

Seit 12.12. schreibt `analytics_events.visitor_country` das Land der
Client-IP mit (Cloudflares `CF-IPCountry`, PR #529). Am 13.12. um 06:28 Uhr
begann ein Muster über Chrome/158 und 159 Windows, also die aktuellen
Versionen, nur aus den USA und Großbritannien: in 72 Stunden 203 Pageviews
von 91 IPs, kein externer Referrer (leer, Challenge-Rückkehr oder eigene
Website), kein `ad_request`, 107 gelöste Challenges. Am 14.12. bis 13:40 Uhr
waren es 113 von 606 Pageviews des Tages (19 %). Dieselben Kennungen aus
Österreich: 190 Pageviews, 78 mit externem Referrer.

Die Stufen R und S sahen es nicht. Je Kennung gerechnet tragen die Besucher
aus Österreich Google-Referrer bei, und jede IP kam mehrfach (Stufe S verlangt
eine neue IP je Pageview).

**Umgesetzt:** dritte Stufe L in `traffic-audit.py`, je Kennung und Land
(außer AT und DE). Mindestzahl an Pageviews und IPs, kaum
externe Referrer, kaum Anzeigen-Abrufe. Sperre nach mehreren gelösten
Challenges, sonst Challenge. Die
Regel trifft nur diese Kennung aus diesem Land (`ip.src.country`), wieder nur
ohne Referer; `state.json` führt solche Einträge unter „Kennung @Land“. Die
IP-Mindestzahl schützt den einen Menschen, der viele Seiten direkt aufruft.
Der Ausdruck einer Regel bleibt unter 4.000 Zeichen, die ältesten Einträge
fallen zuerst.

**Belege 14.12., 12:48 UTC:** Der scharfe Lauf sperrt Chrome/158 aus US und GB
und Chrome/159 aus US, sonst kein Paar. Aus Österreich von außen: Chrome/158
und 159 ohne Referer 200, Chrome/148 (überall gesperrt) 403, mit
Google-Referer 200. Aus den USA ließ sich die Sperre nicht von außen prüfen.

**Rückweg:** `/opt/app/traffic-audit.py.bak-2026-12-14` und
`/var/lib/lt-traffic-audit/state.json.bak-2026-12-14`.

### Nachtrag 2026-12-25: Grenzwerte privat, Stufe G, Lauf alle zwei Stunden

Ein Google-Referrer schützte eine Kennung bis dahin vor jedem Urteil. Stufe G
beurteilt Kennungen außerhalb von AT, DE und CH deshalb nach dem Verhalten
(Kopf von `traffic-audit.py`). Erkannte Kennungen stehen in
`traffic_signatures`; `/api/me/ads` schaltet für sie die Werbung ab, bevor eine
Cloudflare-Regel nötig wird (`docs/ADS.md`). Die Challenge für Stufe G gilt wie
alle anderen nur ohne Referer: Wer aus der Suche kommt, kommt immer durch und
sieht höchstens keine Werbung.

Neue Einträge der Stufe S gelten seither ebenfalls nur außerhalb AT/DE/CH. Im
Trockenlauf stand die neueste Chrome-Version am Mac kurz vor einer weltweiten
Sperre, obwohl sie hier nur noch nicht angekommen war; Direktbesucher von hier
hätten dann 403 bekommen. Große Wellen (Stufen R und F) gelten weiter überall.

Dazu abgesichert: Zustand und Grenzwerte werden atomar geschrieben und geprüft,
parallele Läufe schließen sich aus, ein Abbruch kommt per Mail und lässt die
Regeln unverändert, `/api/cron/ads-monitor` meldet einen stehenden Audit.

Probelauf vor dem Scharfschalten: genau eine Kennung in der Stufe
„Schutz“, kein echter Besucher betroffen. Stufe L verlangt seither zusätzlich einen untypischen Tagesgang oder Sprachanteil, weil auf den
Eventseiten keine Anzeigen mehr laufen und ein fehlender Abruf allein nichts
mehr sagt; CH zählt zu den Heimatländern.

**Rückweg:** `/root/ads-sanierung-2026-12-25/` auf dem Server enthält das
vorige Skript, die Units, `state.json` und die WAF-Regeln (`waf-vorher.json`).
Eine einzelne Kennung nimmt man zurück, indem man ihren Eintrag aus
`state.json` und `traffic_signatures` löscht.

### Nachtrag 2026-12-28: Welle mit Google-Referrer kam an der Regel vorbei

Die Welle über Chrome/159 Linux, für die Stufe G am 25.12. gebaut wurde, lief
weiter: seit 20.12. täglich mehrere hundert bis 2.846 Pageviews aus bis zu 21
Ländern (vor allem USA), je Aufruf eine neue Adresse und Sitzung, jede Seite
einmal. Am 28.12. bis 16 Uhr waren es 595 von 1.018 Pageviews des Tages. Jeder
Aufruf trug den Referer `https://www.google.com/`. Die Kennung stand seit
25.12. in der Challenge-Regel, die Regel verlangte aber wie alle anderen einen
leeren Referer und traf deshalb keinen einzigen Aufruf. Die Werbung war für
die Kennung seit 26.12. aus (kein `ad_request` mehr), die Seitenaufrufe
blieben.

**Umgesetzt:** Ein Eintrag der Stufe G gilt in der Cloudflare-Regel außerhalb
von AT, DE und CH auch mit Referer (`ANY_REFERER` in `rule_entry` und
`cf_expression`). Die Einträge der Stufen R, F, S und L verlangen weiter einen
leeren Referer. Damit gilt der Satz vom 25.12. („wer aus der Suche kommt,
kommt immer durch“) für eine Kennung in der Stufe „Schutz“ nicht mehr ganz:
Ein echter Besucher mit genau dieser Kennung löst im Ausland einmal die
Challenge. Gesperrt wird er nicht.

**Belege 28.12., 15:11 UTC:** Der scharfe Lauf ändert nur die Challenge-Regel;
ihr Ausdruck führt die Kennung jetzt ohne Referer-Bedingung. Von außen ließ
sich die Challenge nicht prüfen: der eigene Server steht bei Cloudflare auf
der Ausnahmeliste (IP-Access-Regel), und der Arbeitsplatz liegt in Österreich.
Ob die Welle die Challenge löst, zeigen erst ihre nächsten Aufrufe (Rückkehr
mit der eigenen Seite als Referrer).

**Rückweg:** `/opt/app/traffic-audit.py.bak-2026-12-28` und
`/var/lib/lt-traffic-audit/state.json.bak-2026-12-28`.

### Nachtrag 2026-12-28, zweiter Teil: Sperre, wenn eine Welle die Challenge löst

Auftrag des Betreibers: Was der Audit erkennt, soll er selbst beheben. Für
Stufe G gab es bisher nur die Challenge. Kommt eine Welle durch sie hindurch,
hätte wieder jemand von Hand sperren müssen.

**Umgesetzt:** `wave_passes_challenge` in `traffic-audit.py`. Der Audit sperrt
eine Kennung der Stufe G außerhalb von AT, DE und CH, wenn drei Dinge
zusammenkommen: Der Eintrag lag ein ganzes Fenster lang unter der Challenge
(`challenged` in `state.json`), in diesem Fenster kommen weiter viele Aufrufe
mit dem Muster der Welle an, und ein großer Teil davon kehrt aus der Challenge
zurück. Die Werte stehen wie alle Grenzwerte in `ops_private_config`
(`G_BLOCK_HOURS`, `G_BLOCK_PV`, `G_BLOCK_CHL_SHARE`). Die Sperre steht in
der Sperr-Regel an erster Stelle und gilt wie die Challenge auch mit Referer.
Sie trifft dann auch echte Besucher mit genau dieser Kennung im Ausland, bis
der Eintrag verfällt; daheim bleibt die Kennung frei.

Beim Einbau fiel auf: `load_abroad` prüfte die Spaltenzahl jeder Zeile gegen
eine feste Zahl. Mit der neuen Spalte kam keine Zeile mehr durch, Stufe G
hätte ohne Fehlermeldung nichts mehr gefunden. Der Trockenlauf zeigte es
(„0 Kennungen“ statt drei); die Prüfung rechnet jetzt mit der Länge der
Spaltenliste.

**Belege 28.12., 15:21 UTC:** Trockenlauf der neuen Fassung gegen die laufende:
gleiche Kennungen, gleiche Regeln, dazu nur die Zahl der gelösten Challenges.
Der scharfe Lauf ändert in Cloudflare nichts und trägt für die Welle über
Chrome/159 Linux den Beginn der Challenge ein. Gesperrt werden kann sie
frühestens ein Fenster später.

**Rückweg:** `/opt/app/traffic-audit.py.bak-2026-12-28-vor-sperre` und
`state.json.bak-2026-12-28-vor-sperre`. Die drei neuen Grenzwerte dürfen in
`ops_private_config` stehen bleiben, die alte Fassung liest sie nicht.

### Nachtrag 2026-12-31: gesperrte Kennungen kamen mit eigenem Referer durch

Stand drei Tage nach dem 28.12.: Die Welle über Chrome/159 Linux ist weg (drei
Pageviews seit Beginn der Challenge, die Sperre der Stufe G wurde nicht
gebraucht). Der Audit hat am 29. und 30.12. von selbst neun weitere Kennungen
gesperrt (Chrome 147 bis 151 auf Mac und Linux, Stufe S).

Trotzdem zählte der Tracker im Ausland weiter rund 200 Pageviews am Tag von
17 bis 19 gesperrten Kennungen (Chrome 145 bis 153), die meisten mit leerem
`document.referrer`. Von Österreich aus gab die Sperre für dieselben Kennungen
ohne Referer 403. Ein Mitschnitt am Server (Caddy-Log zehn Minuten lang für
diese Kennungen im Ausland geöffnet, danach zurückgesetzt) zeigte den Grund:
128 Seitenabrufe gesperrter Kennungen in zehn Minuten trugen eine Seite von
lasstreffen.at als Referer-Header (`Sec-Fetch-Site: same-origin`,
`navigate`), jeder aus einem anderen Land, ohne Cookie. Die Regel verlangte
einen leeren Referer und traf sie nicht.

**Umgesetzt:** `cf_expression` in `traffic-audit.py`. Einträge der Stufen R,
F, S und L gelten außerhalb von AT, DE und CH auch mit der eigenen Website als
Referer (`OWN_REFERER`). Daheim bleibt es beim leeren Referer: dort trägt
dieselbe Kennung echte Besucher, und jeder Klick von Seite zu Seite schickt
die eigene Website als Referer mit. Jede Kennung steht nur noch einmal im
Ausdruck, damit die Länge reicht. Dazu fasst die Sperr-Regel jetzt mehr
Kennungen (`MAX_UAS` in `ops_private_config`): mit 20 Plätzen waren 8 von 28
Sperren nicht in der Regel, eine davon kam im Mitschnitt weiter durch.

**Belege 31.12., 08:47 bis 09:50 UTC:** Seitenabrufe gesperrter Kennungen am
Server vor der Regel 128 in zehn Minuten, in den 53 Minuten mit der
vollständigen Regel keiner. Von Österreich aus: gesperrte Kennung ohne Referer
403, mit eigenem Referer 200, mit Google-Referer 200.

Offene Punkte stehen nicht in diesem Dokument: das Repo ist öffentlich.

**Rückweg:** `/opt/app/traffic-audit.py.bak-2026-12-31`,
`state.json.bak-2026-12-31`, `Caddyfile.bak-2026-12-31-vor-diagnose` (gleich
dem laufenden Stand).
