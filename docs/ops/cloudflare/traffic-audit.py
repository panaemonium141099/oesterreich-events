#!/usr/bin/env python3
"""Traffic-Audit: findet Bot-Wellen in analytics_events, schränkt für sie die
Werbung ein, pflegt zwei Cloudflare-WAF-Regeln ("auto: …") und mailt Berichte.

Läuft auf dem Server als /opt/app/traffic-audit.py (Timer lt-traffic-audit).
Kopie im Repo: docs/ops/cloudflare/traffic-audit.py.

DIESES REPO IST ÖFFENTLICH. Alle Grenzwerte stehen deshalb in der Datenbank
(ops_private_config, Schlüssel 'traffic_audit'; Kopie als Rückfall in
STATE_DIR) und nie in dieser Datei. Fehlt der ganze Satz, bricht der Lauf ab.

Stufen, jede verlangt mehrere Merkmale zugleich:
  R  rotierend: neue Adresse je Aufruf, kein Referrer, nachts aktiv
  F  Farm: viele Aufrufe je Adresse, kein Referrer
  S  wie R für kleine, auf viele Kennungen verteilte Wellen, dafür zusätzlich
     eine neue Sitzung je Aufruf
  L  je Kennung und Land, wenn dieselbe Kennung daheim echte Besucher trägt
  G  mit Google-Referrer (seit 2026-12-25). Der Referrer lässt sich fälschen;
     bis dahin schützte er eine Welle vor jedem Urteil. Stufe G stützt sich auf
     das Verhalten außerhalb der Heimatländer: neue Adresse und neue Sitzung je
     Aufruf, niemand liest eine zweite Seite, niemand bedient etwas, dazu ein
     untypischer Tagesgang oder Sprachanteil. Einzelne echte Besucher können
     darunter sein, deshalb kostet die Stufe sie höchstens die Werbung: aus der
     Suche kommt immer jeder auf die Website.

Eskalation je Kennung (Tabelle traffic_signatures, gelesen von /api/me/ads):
  beobachtung  Muster ab einer kleinen Zahl von Aufrufen, keine Folge
  werbung_aus  Muster bestätigt: keine Werbung für diese Kennung im Ausland.
               Sperrt niemanden aus der Website aus.
  schutz       große oder anhaltende Welle: zusätzlich Cloudflare-Regel
Der Bericht ist der Alarm: er kommt täglich und sofort bei neuen Kennungen.

Cloudflare Free erlaubt 5 WAF-Custom-Rules; drei belegt cf-setup.py, zwei
gehören diesem Skript (Beschreibung beginnt mit "auto:").
  challenge  interaktive Challenge
  block      Sperre für Kennungen, die die Challenge nachweislich lösen; steht
             im Ruleset vor allen Challenge-Regeln
Die Einträge der Stufen R, F, S und L gelten ohne Referer, damit Besucher
aus der Suche nie betroffen sind, und seit 2026-12-31 im Ausland auch mit der
eigenen Website als Referer. Anlass: Gesperrte Kennungen (Chrome 145 bis 153)
kamen aus dem Ausland weiter an, rund 200 gezählte Pageviews am Tag. Ein
Mitschnitt am Server zeigte 185 Seitenabrufe in sieben Minuten, 131 davon mit
einer Seite von lasstreffen.at als Referer, jeder aus einem anderen Land und
ohne Cookie: ein Crawler, der den Referer mitschickt, damit die Regel ihn
nicht trifft. Daheim bleibt es beim leeren Referer, denn dort trägt dieselbe
Kennung echte Besucher, und jeder Klick von Seite zu Seite schickt die eigene
Website als Referer mit. Ein Eintrag der Stufe G gilt seit 2026-12-28
auch mit Referer: die Welle über Chrome/159 Linux schickte bei jedem Aufruf
"https://www.google.com/" mit, die Regel ging deshalb an ihr vorbei, und sie
stellte tagelang rund die Hälfte aller Pageviews. Wer aus dem Ausland mit
genau dieser Kennung wirklich aus der Suche kommt, löst einmal die Challenge
und ist durch. Löst die Welle selbst die Challenge, wird die Kennung im Ausland
gesperrt (wave_passes_challenge): Der Eintrag lag ein ganzes Fenster lang unter
der Challenge, und trotzdem kommen in diesem Fenster weiter viele Aufrufe mit
dem Muster der Welle an, ein großer Teil davon als Rückkehr aus der Challenge.
Menschen erfüllen das nicht zusammen: sie lesen Folgeseiten und bedienen etwas. Die Einträge der Stufen G und S gelten nur außerhalb der Heimatländer (S-Einträge
von vor dem 25.12.2026 noch überall, bis sie verfallen). Von Cloudflare bestätigte Bots (Suchmaschinen, AdSense-Prüfer) sind immer ausgenommen.

Wer eine Challenge löst, kommt mit der eigenen Seite als Referrer zurück.
Solche Pageviews zählen als "ohne Referrer" und als bestandene Challenge.

Ausfallsicher: state.json wird atomar ersetzt, eine Sperre verhindert parallele
Läufe, und ein unlesbarer Zustand bricht ab, statt alle Regeln zu leeren. Ein
Abbruch kommt per Mail (höchstens eine am Tag). Jeder vollständige Lauf
hinterlässt ein Lebenszeichen, das /api/cron/ads-monitor prüft.

Aufruf: traffic-audit.py [--dry-run] [--mail | --auto] [--hours 24]
  --dry-run  nichts ändern (Cloudflare, Datenbank, state.json), nur Bericht
  --mail     Bericht per Brevo an ALERT_EMAIL
  --auto     Mail einmal täglich und sofort, wenn eine Kennung neu dazukommt
             (Aufruf des Timers)
"""
import argparse
import datetime as dt
import fcntl
import json
import os
import re
import socket
import subprocess
import sys
import urllib.error
import urllib.request

ENV = "/opt/app/.env.master"
TOKEN_FILE = "/root/.cloudflare-token"
STATE_DIR = "/var/lib/lt-traffic-audit"
STATE_FILE = os.path.join(STATE_DIR, "state.json")
LOG_FILE = "/var/log/lt-traffic-audit.log"
ZONE = "962399ba2ed7d14167caf40733fdee2d"
API = "https://api.cloudflare.com/client/v4"
AUTO_PREFIX = "auto:"
# Marke in rule_entry()/cf_expression(): außerhalb LAND_HOME, auch mit Referer.
ANY_REFERER = "*+referer"
# Referer der eigenen Website: im Ausland zählt er für die Regeln wie ein leerer.
OWN_REFERER = ("lasstreffen.at/",)   # trifft auch www. und die Vorschau; kurz, der Ausdruck hat 4 KB
AUTO_DESCRIPTION = (AUTO_PREFIX + " Traffic-Audit — Browser-Kennungen mit Bot-Signatur "
                    "(rotierende IPs oder Farm, Referrer leer, nachts aktiv); interaktive Challenge")
AUTO_BLOCK_DESCRIPTION = (AUTO_PREFIX + " Traffic-Audit — Sperre: rotierende Browser-Kennungen, "
                          "die die interaktive Challenge lösen (Referrer leer)")
# Aktion -> Beschreibung; je Aktion höchstens eine Regel.
AUTO_RULES = (("block", AUTO_BLOCK_DESCRIPTION), ("challenge", AUTO_DESCRIPTION))

CONFIG_FILE = os.path.join(STATE_DIR, "config.json")
MAIL_FILE = os.path.join(STATE_DIR, "last-mail")
ERROR_MAIL_FILE = os.path.join(STATE_DIR, "last-error-mail")
LOCK_FILE = os.path.join(STATE_DIR, "lock")
# Grenzwerte: Namen hier, Werte in ops_private_config['traffic_audit'].
CONFIG_KEYS = (
    "MIN_PV", "ROT_IPS_PER_PV", "FARM_PV_PER_IP", "NOREF_SHARE", "NIGHT_SHARE", "HUMAN_GOOGLE_SHARE",
    "BLOCK_CHL_SHARE", "BLOCK_CHL_MIN",
    "SLOW_HOURS", "SLOW_MIN_PV", "SLOW_IPS_PER_PV", "SLOW_SESS_PER_PV", "SLOW_BLOCK_CHL_MIN",
    "LAND_MIN_PV", "LAND_MIN_IPS", "LAND_EXT_SHARE", "LAND_ADREQ_SHARE", "LAND_EN_SHARE",
    "G_WATCH_PV", "G_ADS_PV", "G_WAF_PV", "G_IPS_PER_PV", "G_SESS_PER_PV", "G_MULTI_SHARE", "G_ACT_SHARE",
    "G_NIGHT_SHARE", "G_EN_SHARE", "G_BLOCK_HOURS", "G_BLOCK_PV", "G_BLOCK_CHL_SHARE",
    "EXPIRE_DAYS", "EXPIRE_DAYS_BLOCK", "MAX_UAS",
)
# Heimatländer der Besucher: dort trägt dieselbe Kennung echte Menschen.
LAND_HOME = {"AT", "DE", "CH"}
MAX_EXPRESSION = 4000    # Cloudflare lehnt Ausdrücke über 4 KB ab
COUNTRY_CODE = re.compile(r"[A-Z][A-Z0-9]")
# "google": Mediapartners-Google (AdSense-Crawler), Google-Read-Aloud u. a.
# tragen keines der anderen Wörter; ein Browser nennt sich nie "Google".
DECLARED_BOT = re.compile(r"bot|crawl|spider|slurp|preview|fetch|scrap|python|curl|wget|http|google", re.I)

# Längere Kennungen schreibt kein Browser. Ungeprüft könnte eine einzige
# erfundene die Regel füllen und alle anderen verdrängen.
MAX_UA_LENGTH = 512


def not_judged(ua):
    return not ua or len(ua) > MAX_UA_LENGTH or bool(DECLARED_BOT.search(ua))


# IPv4 erzwingen (Token ist auf 157.180.42.4 gefiltert, Server geht sonst IPv6 raus)
_orig = socket.getaddrinfo
socket.getaddrinfo = lambda *a, **k: [r for r in _orig(*a, **k) if r[0] == socket.AF_INET]

SEP = "\x1f"


def env(key):
    try:
        for line in open(ENV, encoding="utf-8"):
            if line.startswith(key + "="):
                return line[len(key) + 1:].strip().strip('"')
    except FileNotFoundError:
        pass
    return ""


def log(msg):
    stamp = dt.datetime.now(dt.timezone.utc).strftime("%Y-%m-%d %H:%M:%S")
    line = f"{stamp} {msg}"
    print(line)
    try:
        with open(LOG_FILE, "a", encoding="utf-8") as f:
            f.write(line + "\n")
    except OSError:
        pass


def psql(sql, **variables):
    """Führt SQL aus. Fremde Texte (Browser-Kennungen) nur als Variable
    übergeben und im SQL als :'name' einsetzen, dort quotet psql sie."""
    extra = [arg for name, value in variables.items() for arg in ("-v", f"{name}={value}")]
    out = subprocess.run(
        ["docker", "exec", "-i", "supabase-db", "psql", "-U", "postgres", "-d", "postgres",
         "-At", "-F", SEP, "-v", "ON_ERROR_STOP=1", *extra],
        input=sql, capture_output=True, text=True, timeout=300)
    if out.returncode != 0:
        raise RuntimeError("psql: " + out.stderr.strip()[:500])
    return [row.split(SEP) for row in out.stdout.splitlines() if row]


def write_atomic(path, text):
    """Ersetzt eine Datei ganz oder gar nicht, auch bei voller Platte."""
    tmp = path + ".neu"
    fd = os.open(tmp, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
    with os.fdopen(fd, "w", encoding="utf-8") as f:
        f.write(text)
        f.flush()
        os.fsync(f.fileno())
    os.replace(tmp, path)


def check_config(config):
    """Jeder Grenzwert ist eine Zahl über null, Anteile höchstens 1, sonst träfe eine Regel jeden."""
    bad = [k for k in CONFIG_KEYS
           if isinstance(config.get(k), bool) or not isinstance(config.get(k), (int, float)) or config[k] <= 0
           or (config[k] > 1 and ("SHARE" in k or k.endswith(("IPS_PER_PV", "SESS_PER_PV"))))]
    if bad:
        raise ValueError("Grenzwerte fehlen oder sind ungültig: " + ", ".join(bad))
    return config


def load_state():
    """Fehlt die Datei, beginnt der Zustand leer. Ist sie kaputt, bricht der
    Lauf ab: ein leerer Zustand würde alle Cloudflare-Regeln abschalten."""
    try:
        with open(STATE_FILE, encoding="utf-8") as f:
            return json.load(f)
    except FileNotFoundError:
        return {}


def load_config():
    """Setzt die Grenzwerte aus der Datenbank und gibt ein Problem zurück; bei einem Lesefehler gilt die
    letzte gültige Kopie auf dem Server, ohne die gibt es keinen Lauf."""
    problem = ""
    try:
        rows = psql("select value from ops_private_config where key = 'traffic_audit';")
        config = check_config(json.loads(rows[0][0]))
        write_atomic(CONFIG_FILE, json.dumps(config))
    except Exception as e:
        problem = f"Grenzwerte aus der Datenbank nicht brauchbar ({str(e)[:120]}), es gilt {CONFIG_FILE}"
        log(problem)
        config = check_config(json.load(open(CONFIG_FILE, encoding="utf-8")))
    globals().update({k: config[k] for k in CONFIG_KEYS})
    return problem


def load_abroad(hours):
    """Zähler je Kennung über alle Länder außerhalb LAND_HOME (Stufe G)."""
    home = ", ".join(f"'{c}'" for c in sorted(LAND_HOME))
    sql = f"""
with e as (
  select user_agent ua, visitor_country c, ip_hash, session_id, event_type, page, coalesce(referrer, '') r,
         extract(hour from created_at at time zone 'Europe/Vienna') h
  from analytics_events
  where created_at >= now() - interval '{int(hours)} hours'
    and visitor_country is not null and visitor_country not in ({home}) and coalesce(user_agent, '') <> ''
), s as (
  select ua, session_id, count(*) filter (where event_type = 'page_view') pv,
         count(*) filter (where event_type not in ('page_view', 'ad_request', 'ad_view')) act
  from e group by 1, 2
), sa as (
  select ua, count(*) n, count(*) filter (where pv > 1) multi, count(*) filter (where act > 0) act from s group by 1
), a as (
  select ua, count(*) pv, count(distinct ip_hash) ips, count(distinct session_id) sess,
         count(*) filter (where r ~* '^https?://([a-z0-9-]+\\.)*google\\.') gref,
         count(*) filter (where page like '/en/%' or page = '/en') en,
         count(*) filter (where h < 6) night, count(distinct c) lands,
         count(*) filter (where r <> '' and (r like '%__cf_chl_tk=%'
           or regexp_replace(split_part(r, '?', 1), '^https?://[^/]+', '') = split_part(page, '?', 1))) chl
  from e where event_type = 'page_view' group by 1
), ad as (select ua, count(*) n from e where event_type = 'ad_request' group by 1)
select a.ua, pv, ips, sess, gref, en, night, lands, sa.n, multi, act, coalesce(ad.n, 0), chl
from a join sa using (ua) left join ad using (ua) order by pv desc;
"""
    names = ("pv", "ips", "sess", "gref", "en", "night", "lands", "n", "multi", "act", "adreq", "chl")
    return [dict(ua=r[0], hours=int(hours), **dict(zip(names, map(int, r[1:]))))
            for r in psql(sql) if len(r) == len(names) + 1]


def load_rows(hours, by_country=False):
    """Zähler je Kennung; mit by_country je Kennung und Land (nur Zeilen mit Land)."""
    country_col = ", visitor_country" if by_country else ""
    country_where = " and visitor_country is not null" if by_country else ""
    sql = f"""
with e as (
  select user_agent, event_type, ip_hash, session_id, referrer, page{country_col},
         (created_at at time zone 'Europe/Vienna') lt,
         -- Rückkehr aus einer Cloudflare-Challenge: Referrer ist die eigene Seite
         (coalesce(referrer, '') <> '' and (referrer like '%__cf_chl_tk=%'
           or regexp_replace(split_part(referrer, '?', 1), '^https?://[^/]+', '') = split_part(page, '?', 1))) chl
  from analytics_events
  where created_at >= now() - interval '{int(hours)} hours'
    and event_type in ('page_view', 'ad_request'){country_where}
)
select coalesce(user_agent, ''),
  count(*) filter (where event_type = 'page_view') pv,
  count(distinct ip_hash) filter (where event_type = 'page_view') ips,
  count(*) filter (where event_type = 'page_view' and (coalesce(referrer, '') = '' or chl)) noref,
  count(*) filter (where event_type = 'page_view' and chl) chl,
  count(*) filter (where event_type = 'page_view' and referrer ilike '%google.%') gref,
  count(*) filter (where event_type = 'page_view' and page like '/en/%') en,
  count(*) filter (where event_type = 'page_view' and extract(hour from lt) < 6) night,
  count(*) filter (where event_type = 'ad_request') adreq,
  count(distinct ip_hash) filter (where event_type = 'ad_request') adips,
  count(distinct session_id) filter (where event_type = 'page_view') sess,
  -- externer Referrer: weder leer noch Challenge-Rückkehr noch die eigene Website
  count(*) filter (where event_type = 'page_view' and coalesce(referrer, '') <> '' and not chl
                   and referrer !~* '^https?://([a-z0-9-]+\\.)*lasstreffen\\.(at|de)(/|$)') ext{country_col}
from e
group by 1{", 13" if by_country else ""}
order by pv desc;
"""
    rows = []
    for r in psql(sql):
        if len(r) != (13 if by_country else 12):
            continue
        ua, *nums = r
        country = nums.pop() if by_country else None
        pv, ips, noref, chl, gref, en, night, adreq, adips, sess, ext = (int(x) for x in nums)
        rows.append(dict(ua=ua, country=country, pv=pv, ips=ips, noref=noref, chl=chl, gref=gref, en=en,
                         night=night, adreq=adreq, adips=adips, sess=sess, ext=ext, hours=int(hours)))
    return rows


def load_countries(hours):
    """Pageviews je Kennung und Land: {ua: {land: pv}}.

    visitor_country (Kürzel aus CF-IPCountry) wird seit 2026-12-12 erfasst;
    ältere Zeilen und Anfragen ohne Header stehen unter "?". Nur für den
    Bericht: kein Urteil hängt am Land.
    """
    sql = f"""
select coalesce(user_agent, ''), coalesce(visitor_country, '?'), count(*)
from analytics_events
where created_at >= now() - interval '{int(hours)} hours' and event_type = 'page_view'
group by 1, 2;
"""
    out = {}
    for r in psql(sql):
        if len(r) != 3:
            continue
        ua, country, pv = r
        out.setdefault(ua, {})[country] = int(pv)
    return out


def top_countries(by_country, n=6):
    total = sum(by_country.values())
    top = sorted(by_country.items(), key=lambda kv: (-kv[1], kv[0]))[:n]
    return " · ".join(f"{c} {v} ({pct(v, total)})" for c, v in top)


def classify(r):
    """Gibt 'R', 'F' oder None zurück."""
    if r["pv"] < MIN_PV or not_judged(r["ua"]):
        return None
    pv = r["pv"]
    if r["gref"] / pv >= HUMAN_GOOGLE_SHARE:
        return None
    if r["noref"] / pv < NOREF_SHARE:
        return None
    if r["ips"] / pv >= ROT_IPS_PER_PV and r["night"] / pv >= NIGHT_SHARE:
        return "R"
    if r["ips"] and pv / r["ips"] >= FARM_PV_PER_IP:
        return "F"
    return None


def classify_slow(r):
    """Stufe S über SLOW_HOURS: gibt 'S' oder None zurück."""
    pv = r["pv"]
    if pv < SLOW_MIN_PV or not_judged(r["ua"]):
        return None
    if r["gref"] > 0 or r["noref"] / pv < NOREF_SHARE:
        return None
    if r["ips"] / pv >= SLOW_IPS_PER_PV and r["sess"] / pv >= SLOW_SESS_PER_PV:
        return "S"
    return None


def classify_land(r):
    """Stufe L über SLOW_HOURS je Kennung und Land: gibt 'L' oder None zurück."""
    pv = r["pv"]
    if pv < LAND_MIN_PV or not_judged(r["ua"]):
        return None
    country = r.get("country") or ""
    if not COUNTRY_CODE.fullmatch(country) or country in LAND_HOME:
        return None
    if r["ips"] < LAND_MIN_IPS:
        return None
    if r["ext"] / pv > LAND_EXT_SHARE or r["adreq"] / pv > LAND_ADREQ_SHARE:
        return None
    # Ohne Anzeigen auf den Eventseiten sagt ein fehlender Anzeigen-Abruf
    # allein nichts mehr: Tagesgang oder Sprachanteil müssen dazukommen.
    if r["night"] / pv < NIGHT_SHARE and r["en"] / pv < LAND_EN_SHARE:
        return None
    return "L"


def classify_abroad(r):
    """Stufe G: gibt 'beobachtung', 'werbung_aus', 'schutz' oder None zurück."""
    pv = r["pv"]
    if pv < G_WATCH_PV or not_judged(r["ua"]):
        return None
    if r["ips"] / pv < G_IPS_PER_PV or r["sess"] / pv < G_SESS_PER_PV:
        return None
    if r["multi"] / r["n"] > G_MULTI_SHARE or r["act"] / r["n"] > G_ACT_SHARE:
        return None
    if r["night"] / pv < G_NIGHT_SHARE and r["en"] / pv < G_EN_SHARE:
        return None
    if pv >= G_WAF_PV:
        return "schutz"
    return "werbung_aus" if pv >= G_ADS_PV else "beobachtung"


def wave_passes_challenge(r):
    """Stufe G über G_BLOCK_HOURS: True, wenn die Kennung im Ausland weiter als
    Welle ankommt und ein großer Teil der Aufrufe aus der Challenge zurückkehrt.
    Nur aussagekräftig, wenn das ganze Fenster unter der Challenge lag."""
    return (classify_abroad(r) is not None and r["pv"] >= G_BLOCK_PV
            and r["chl"] >= BLOCK_CHL_MIN and r["chl"] / r["pv"] >= G_BLOCK_CHL_SHARE)


def hours_since(stamp, now):
    """Stunden seit einem ISO-Zeitpunkt aus state.json; unlesbar zählt als 0."""
    try:
        return (now - dt.datetime.fromisoformat(stamp)).total_seconds() / 3600
    except (TypeError, ValueError):
        return 0.0


def lifetime(s):
    """Tage ohne Treffer, bis ein state-Eintrag verfällt. Was gesperrt ist oder
    wegen der Regel nicht mehr auftaucht (Stufe G), hält länger."""
    return EXPIRE_DAYS_BLOCK if s.get("action") == "block" or s.get("sig") == "G" else EXPIRE_DAYS


def store_signatures(abroad, state):
    """Schreibt die Kennungen für die Werbeentscheidung. Wer eine
    Cloudflare-Regel hat (state), steht in Stufe 'schutz'; die Beobachtungen
    der Stufe G ergänzen nur. Der Rest läuft über expires_at aus."""
    today = dt.date.today()
    rows = {}
    for key, s in state.items():
        left = lifetime(s) - (today - dt.date.fromisoformat(s["last"])).days
        if left > 0:
            ua, country = s.get("ua", key), s.get("country") or "*"
            rows[(ua, country)] = dict(stage="schutz", restrict=True, days=left,
                                       evidence={"stufe": s.get("sig"), "pv": s.get("pv_max")})
    for r, stage in abroad:
        if stage and (r["ua"], "*") not in rows:
            rows[(r["ua"], "*")] = dict(
                stage=stage, restrict=stage != "beobachtung", days=EXPIRE_DAYS,
                evidence={k: r[k] for k in ("hours", "pv", "ips", "sess", "gref", "en", "night", "lands",
                                            "multi", "act", "adreq")})
    rows = [dict(ua=ua, country=country, **row) for (ua, country), row in rows.items()]
    if not rows:
        return 0
    psql("""
insert into traffic_signatures (ua, country, ref_mode, stage, restrict_ads, evidence, expires_at)
select x->>'ua', x->>'country', 'alle', x->>'stage', (x->>'restrict')::boolean, x->'evidence',
       now() + make_interval(days => (x->>'days')::int)
from jsonb_array_elements(:'payload'::jsonb) x
on conflict (ua, country, ref_mode) do update set stage = excluded.stage, restrict_ads = excluded.restrict_ads,
  evidence = excluded.evidence, last_seen = now(), expires_at = excluded.expires_at
  -- Eine abklingende Welle fällt auf 'beobachtung' zurück: ihre laufende
  -- Einschränkung bleibt trotzdem bis zum Ablauf.
  where excluded.restrict_ads or not traffic_signatures.restrict_ads or traffic_signatures.expires_at <= now();
""", payload=json.dumps(rows, ensure_ascii=True))
    return len(rows)


def state_key(r):
    """Schlüssel in state.json: die Kennung, bei Stufe L Kennung + Land."""
    return f"{r['ua']} @{r['country']}" if r.get("country") else r["ua"]


def rule_entry(key, s):
    """(Kennung, Land, "*", ANY_REFERER oder None) eines state-Eintrags für die
    Cloudflare-Regel."""
    if s.get("sig") == "G":
        return (s.get("ua", key), ANY_REFERER)
    return (s.get("ua", key), "*" if s.get("abroad") else s.get("country"))


def solves_challenge(r):
    """True, wenn die Kennung nachweislich durch die Challenge kommt."""
    need = SLOW_BLOCK_CHL_MIN if r.get("sig") in ("S", "L") else BLOCK_CHL_MIN
    return r["chl"] >= need and r["chl"] / r["pv"] >= BLOCK_CHL_SHARE


def caddy_blocks(hours):
    """Zählt Caddy-403 der letzten Stunden aus /data/bot-access.log (Top-UAs)."""
    try:
        out = subprocess.run(["docker", "exec", "supabase-caddy", "sh", "-c",
                              "tail -c 20000000 /data/bot-access.log"],
                             capture_output=True, text=True, timeout=120).stdout
    except (subprocess.SubprocessError, OSError):
        return 0, []
    since = dt.datetime.now(dt.timezone.utc).timestamp() - hours * 3600
    total, by_ua = 0, {}
    for line in out.splitlines():
        try:
            j = json.loads(line)
        except ValueError:
            continue
        if j.get("status") != 403 or j.get("ts", 0) < since:
            continue
        total += 1
        ua = j.get("request", {}).get("headers", {}).get("User-Agent", [""])[0][:80]
        by_ua[ua] = by_ua.get(ua, 0) + 1
    top = sorted(by_ua.items(), key=lambda kv: -kv[1])[:5]
    return total, top


# ---------------------------------------------------------------- Cloudflare
def cf(method, path, body=None):
    token = open(TOKEN_FILE).read().strip()
    req = urllib.request.Request(API + path, method=method,
                                 headers={"Authorization": "Bearer " + token,
                                          "Content-Type": "application/json"},
                                 data=json.dumps(body).encode() if body is not None else None)
    try:
        with urllib.request.urlopen(req, timeout=60) as resp:
            d = json.load(resp)
    except urllib.error.HTTPError as e:
        d = json.load(e)
    if not d.get("success"):
        raise RuntimeError(f"Cloudflare {method} {path}: {d.get('errors')}")
    return d["result"]


def cf_expression(entries):
    """entries: [(Kennung, Land oder None oder "*" oder ANY_REFERER)].

    Ohne Land gilt die Kennung überall, mit Land nur aus diesem Land, mit "*"
    (Stufe S) überall außerhalb LAND_HOME, mit ANY_REFERER (Stufe G) ebenso
    und gleich mit welchem Referer. Alle anderen Einträge gelten ohne Referer
    und, außerhalb LAND_HOME, auch mit der eigenen Website als Referer
    (OWN_REFERER). Jede Kennung steht nur einmal im Ausdruck."""
    def q(text):
        return '"' + text.replace("\\", "\\\\").replace('"', '\\"') + '"'

    def group(items):
        return "{" + " ".join(q(item) for item in dict.fromkeys(items)) + "}"
    home = group(sorted(LAND_HOME))
    noref = 'http.referer eq ""'
    own = "(" + " or ".join(f"http.referer contains {q(part)}" for part in OWN_REFERER) + ")"
    any_ref = [ua for ua, country in entries if country == ANY_REFERER]
    abroad = [ua for ua, country in entries if country == "*"]
    rest = [(ua, country) for ua, country in entries if country not in ("*", ANY_REFERER)]
    plain = [ua for ua, country in rest if not country]
    by_ua = {}
    for ua, country in rest:
        if country and ua not in plain and country not in by_ua.setdefault(ua, []):
            by_ua[ua].append(country)
    parts = []
    if plain:
        parts.append(f"(http.user_agent in {group(plain)} and ({noref} or (not ip.src.country in {home} and {own})))")
    for ua, countries in by_ua.items():
        parts.append(f"(http.user_agent eq {q(ua)} and ip.src.country in {group(sorted(countries))} and ({noref} or {own}))")
    if abroad:
        parts.append(f"(http.user_agent in {group(abroad)} and not ip.src.country in {home} and ({noref} or {own}))")
    if any_ref:
        parts.append(f"(http.user_agent in {group(any_ref)} and not ip.src.country in {home})")
    who = parts[0] if len(parts) == 1 else "(" + " or ".join(parts) + ")"
    return f'({who} and not cf.client.bot and http.request.uri.path ne "/robots.txt")'


def cf_auto_active():
    """Steht in Cloudflare noch eine eingeschaltete auto-Regel?"""
    ruleset = cf("GET", f"/zones/{ZONE}/rulesets/phases/http_request_firewall_custom/entrypoint")
    return any(r.get("enabled") and r.get("description", "").startswith(AUTO_PREFIX) for r in ruleset.get("rules", []))


def cf_sync_rules(by_action, dry_run):
    """Hält je Aktion höchstens eine Regel mit AUTO_PREFIX.

    by_action: {"block": [(UA, Land oder None), …], "challenge": […]}. Eine leere Liste
    deaktiviert die vorhandene Regel; ohne Kennungen wird keine angelegt
    (der Free-Plan hat fünf Plätze). Die Sperre kommt an die erste Stelle:
    weiter hinten erreichte sie /en nie, dort beendet die Challenge-Regel
    aus cf-setup.py die Auswertung, und wer sie löst, kommt mit Referer zurück.
    """
    ruleset = cf("GET", f"/zones/{ZONE}/rulesets/phases/http_request_firewall_custom/entrypoint")
    auto = [r for r in ruleset.get("rules", []) if r.get("description", "").startswith(AUTO_PREFIX)]
    results = []
    for action, description in AUTO_RULES:
        uas = by_action.get(action, [])
        mine = [r for r in auto if r.get("action") == action]
        if len(mine) > 1:
            raise RuntimeError(f"{len(mine)} auto-Regeln mit Aktion {action}, erwartet höchstens eine")
        current = mine[0] if mine else None
        if not current and not uas:
            results.append(f"{action}: keine Kennung")
            continue
        enabled = bool(uas)
        expression = cf_expression(uas) if uas else cf_expression([("traffic-audit: leer", None)])
        body = {"description": description, "expression": expression, "action": action, "enabled": enabled}
        if current and current["expression"] == expression and current["enabled"] == enabled:
            results.append(f"{action}: unverändert")
        elif dry_run:
            results.append(f"{action}: Trockenlauf, Regel würde " + ("geändert" if current else "angelegt"))
        elif current:
            cf("PATCH", f"/zones/{ZONE}/rulesets/{ruleset['id']}/rules/{current['id']}", body)
            results.append(f"{action}: Regel geändert")
        else:
            if action == "block":
                body["position"] = {"index": 1}
            cf("POST", f"/zones/{ZONE}/rulesets/{ruleset['id']}/rules", body)
            results.append(f"{action}: Regel angelegt")
    return " · ".join(results)


# ---------------------------------------------------------------- Bericht/Mail
def send_mail(subject, body):
    key, to, sender = env("BREVO_API_KEY"), env("ALERT_EMAIL"), env("EMAIL_FROM")
    if not (key and to and sender):
        log("Mail übersprungen: BREVO_API_KEY/ALERT_EMAIL/EMAIL_FROM fehlen in .env.master")
        return False
    payload = {"sender": {"email": sender, "name": env("EMAIL_FROM_NAME") or "lasstreffen Traffic-Audit"},
               "to": [{"email": to}], "subject": subject, "textContent": body}
    req = urllib.request.Request("https://api.brevo.com/v3/smtp/email",
                                 data=json.dumps(payload).encode(),
                                 headers={"api-key": key, "Content-Type": "application/json"})
    with urllib.request.urlopen(req, timeout=20) as resp:
        return resp.status < 300


def pct(a, b):
    return f"{(100.0 * a / b):.0f} %" if b else "–"


def run():
    ap = argparse.ArgumentParser()
    ap.add_argument("--dry-run", action="store_true")
    ap.add_argument("--mail", action="store_true")
    ap.add_argument("--auto", action="store_true")
    ap.add_argument("--hours", type=int, default=24)
    args = ap.parse_args()
    problems = [p for p in [load_config()] if p]
    today = dt.date.today().isoformat()

    rows = load_rows(args.hours)
    total_pv = sum(r["pv"] for r in rows)
    total_adreq = sum(r["adreq"] for r in rows)
    total_adips = sum(r["adips"] for r in rows)  # Näherung (IPs je UA addiert)
    night_all = sum(r["night"] for r in rows)

    state = load_state()
    if not state and cf_auto_active():
        raise RuntimeError(f"{STATE_FILE} fehlt oder ist leer, in Cloudflare gilt aber noch eine auto-Regel. "
                           "Sicherung zurückspielen oder die Regeln dort von Hand abschalten.")
    known = set(state)

    # Stufe S liest ein eigenes, längeres Fenster; wen die erste Stufe schon
    # führt, den beurteilt sie nicht noch einmal.
    candidates = [(r, classify(r)) for r in rows]
    first_stage = {r["ua"] for r, sig in candidates if sig}
    slow = [(r, classify_slow(r)) for r in load_rows(SLOW_HOURS) if r["ua"] not in first_stage]
    candidates += slow

    # Stufe L urteilt je Kennung und Land. Wen eine Stufe schon als ganze
    # Kennung führt oder wer als ganze Kennung gesperrt ist, braucht kein
    # Paar mehr. Ein Fehler hier hält die anderen Stufen nicht auf.
    whole_ua = first_stage | {r["ua"] for r, sig in slow if sig}
    whole_ua |= {key for key, s in state.items() if not s.get("country") and s.get("action") == "block"}
    land_error = ""
    try:
        candidates += [(r, classify_land(r)) for r in load_rows(SLOW_HOURS, by_country=True)
                       if r["ua"] not in whole_ua]
    except Exception as e:
        land_error = str(e)[:160]

    flagged = []
    for r, sig in candidates:
        if not sig:
            continue
        r["sig"] = sig
        flagged.append(r)
        key = state_key(r)
        s = state.get(key, {"first": today, "pv_max": 0})
        s.update(last=today, pv_max=max(s.get("pv_max", 0), r["pv"]), sig=sig)
        if r.get("country"):
            s.update(ua=r["ua"], country=r["country"])
        # Ein paar Dutzend Aufrufe belegen keine Sperre daheim: oft ist es die
        # neueste Browser-Version, die hier erst ankommt. Große Wellen schon.
        if sig == "S" and key not in state:
            s["abroad"] = True
        elif sig in ("R", "F"):
            s.pop("abroad", None)
        # Einmal gesperrt bleibt gesperrt, bis die Kennung verfällt.
        if sig in ("R", "S", "L") and solves_challenge(r):
            s["action"] = "block"
        r["action"] = s.get("action", "challenge")
        state[key] = s

    # Stufe G: Wellen aus dem Ausland, auch mit Google-Referrer.
    abroad, abroad_error, passing = [], "", {}
    now = dt.datetime.now(dt.timezone.utc)
    try:
        abroad = [(r, classify_abroad(r)) for r in load_abroad(SLOW_HOURS)]
        passing = {r["ua"]: r for r in load_abroad(G_BLOCK_HOURS) if wave_passes_challenge(r)}
    except Exception as e:
        abroad_error = str(e)[:160]
    for r, stage in abroad:
        if stage != "schutz" or state.get(r["ua"], {}).get("action") == "block":
            continue
        key = f"{r['ua']} @*"
        s = state.get(key, {"first": today, "pv_max": 0})
        s.update(last=today, pv_max=max(s.get("pv_max", 0), r["pv"]), sig="G", ua=r["ua"], country="*")
        # Seit wann die Challenge für diese Kennung auch mit Referer gilt.
        s.setdefault("challenged", now.isoformat(timespec="seconds"))
        # Einmal gesperrt bleibt gesperrt, bis die Kennung verfällt.
        if r["ua"] in passing and hours_since(s["challenged"], now) >= G_BLOCK_HOURS:
            p = passing[r["ua"]]
            s.update(action="block", solved={"hours": p["hours"], "pv": p["pv"], "chl": p["chl"]})
        r["action"] = s.get("action", "challenge")
        state[key] = s

    # Verfall: EXPIRE_DAYS ohne Treffer, gesperrte Kennungen EXPIRE_DAYS_BLOCK
    def cutoff(days):
        return (dt.date.today() - dt.timedelta(days=days)).isoformat()
    expired = [ua for ua, s in state.items() if s.get("last", "") < cutoff(lifetime(s))]
    for ua in expired:
        del state[ua]
    active = sorted(state.items(), key=lambda kv: kv[1].get("last", ""), reverse=True)
    by_action = {
        "block": [rule_entry(key, s) for key, s in active if s.get("action") == "block"],
        "challenge": [rule_entry(key, s) for key, s in active if s.get("action") != "block"],
    }
    # Reicht der Platz nicht, fallen zuerst ungewöhnlich lange Kennungen, dann
    # die am längsten nicht gesehenen: aufgeblähte sollen keine wirksame Sperre
    # verdrängen.
    for entries in by_action.values():
        while entries and (len(entries) > MAX_UAS or len(cf_expression(entries)) > MAX_EXPRESSION):
            long = [e for e in entries if len(e[0]) > 256]
            entries.remove(long[-1] if long else entries[-1])
    kept = set(by_action["block"]) | set(by_action["challenge"])
    active = [(key, s) for key, s in active if rule_entry(key, s) in kept]
    active_uas = [key for key, _ in active]

    # Erst der Zustand, dann die Regeln: Schlägt das Schreiben fehl (Platte
    # voll), hat sich in Cloudflare noch nichts geändert.
    if not args.dry_run:
        write_atomic(STATE_FILE, json.dumps(state, indent=1, ensure_ascii=False))
    try:
        action = cf_sync_rules(by_action, args.dry_run)
    except Exception as e:  # Bericht trotzdem schicken
        action = f"FEHLER Cloudflare: {e}"
    try:
        ads_line = ("Trockenlauf, nichts geschrieben" if args.dry_run
                    else f"{store_signatures(abroad, state)} Kennungen gemeldet")
    except Exception as e:
        ads_line = f"FEHLER: {str(e)[:160]}"

    blocks, block_top = caddy_blocks(args.hours)

    # Herkunft: gesamt über das Berichtsfenster, je auffälliger Kennung über
    # das längere Fenster der Stufe S. Ein Fehler hier hält den Lauf nicht auf.
    try:
        totals = {}
        for by_country in load_countries(args.hours).values():
            for country, pv in by_country.items():
                totals[country] = totals.get(country, 0) + pv
        country_line = "Herkunft (Land laut Cloudflare, ? = nicht erfasst): " + (top_countries(totals, 8) or "keine Pageviews")
        flagged_countries = load_countries(max(args.hours, SLOW_HOURS)) if flagged else {}
    except Exception as e:
        country_line = f"Herkunft: nicht verfügbar ({str(e)[:120]})"
        flagged_countries = {}

    # Verdächtige Anzeigen-Anforderungen: jede von einer anderen IP, ohne Referrer
    ad_susp = [r for r in rows if r["adreq"] >= 10 and r["adips"] >= 0.9 * r["adreq"]
               and r["pv"] and r["noref"] / r["pv"] >= NOREF_SHARE and r["gref"] / r["pv"] < HUMAN_GOOGLE_SHARE]

    lines = [f"Traffic-Audit lasstreffen.at — letzte {args.hours} h bis {dt.datetime.now(dt.timezone.utc):%Y-%m-%d %H:%M} UTC",
             "",
             f"Pageviews {total_pv} · Nachtanteil (0-5 Uhr Wien) {pct(night_all, total_pv)}",
             f"Anzeigen-Anforderungen {total_adreq} von ~{total_adips} IPs"
             f" ({(total_adreq / total_adips):.2f} je IP)" if total_adips else f"Anzeigen-Anforderungen {total_adreq}",
             f"Caddy-Sperren (403) {blocks}" + (": " + ", ".join(f"{n}× {ua[:40]}" for ua, n in block_top) if block_top else ""),
             country_line,
             ""]
    if flagged:
        lines.append(f"AUFFÄLLIG ({len(flagged)} Kennungen) — Cloudflare: {action}")
        for r in flagged:
            lines.append(f"  [{r['sig']}{' ' + r['country'] if r.get('country') else ''}"
                         f" → {'Sperre' if r['action'] == 'block' else 'Challenge'}] pv {r['pv']}"
                         + (f" in {r['hours']} h" if r["hours"] != args.hours else "")
                         + f" · IPs {r['ips']} · Sitzungen {r['sess']}"
                         f" · ohne Referrer {pct(r['noref'], r['pv'])} · Challenge gelöst {r['chl']}"
                         f" · Google {pct(r['gref'], r['pv'])} · nachts {pct(r['night'], r['pv'])}"
                         f" · /en {pct(r['en'], r['pv'])} · ad_request {r['adreq']}"
                         + (f" · externe Referrer {r['ext']}" if r.get("country") else ""))
            lines.append(f"      {r['ua']}")
            if not r.get("country") and flagged_countries.get(r["ua"]):
                lines.append(f"      Länder ({max(args.hours, SLOW_HOURS)} h): {top_countries(flagged_countries[r['ua']])}")
    else:
        lines.append(f"Keine Kennung in den Stufen R, F, S, L — Cloudflare: {action}")
    lines.append("")
    waves = [(r, stage) for r, stage in abroad if stage]
    lines.append(f"Wellen aus dem Ausland, Stufe G ({SLOW_HOURS} h, {len(waves)} Kennungen):")
    for r, stage in waves:
        lines.append(f"  [{stage}] pv {r['pv']} aus {r['lands']} Ländern · IPs {r['ips']} · Sitzungen {r['sess']}"
                     f" · Folgeseiten {pct(r['multi'], r['n'])} · bedient {pct(r['act'], r['n'])}"
                     f" · Google {pct(r['gref'], r['pv'])} · nachts {pct(r['night'], r['pv'])}"
                     f" · /en {pct(r['en'], r['pv'])} · ad_request {r['adreq']} · Challenge gelöst {r['chl']}"
                     + (" · → Sperre" if r.get("action") == "block" else ""))
        lines.append(f"      {r['ua']}")
    if abroad_error:
        lines.append(f"  nicht ausgewertet ({abroad_error})")
    lines.append(f"Werbung eingeschränkt (traffic_signatures): {ads_line}")
    lines.append("")
    lines.append(f"Aktive Kennungen in den auto-Regeln ({len(active_uas)}; Verfall ohne Treffer: Challenge nach"
                 f" {EXPIRE_DAYS} Tagen, Sperre nach {EXPIRE_DAYS_BLOCK}):")
    for key, s in active:
        lines.append(f"  {'Sperre' if s.get('action') == 'block' else 'Challenge'} · seit {s.get('first')} · zuletzt {s.get('last')}"
                     f" · max {s.get('pv_max')} pv · [{s.get('sig')}] {s.get('ua', key)[:100]}"
                     + (" · außerhalb AT/DE/CH, auch mit Referer" if rule_entry(key, s)[1] == ANY_REFERER
                        else " · außerhalb AT/DE/CH" if rule_entry(key, s)[1] == "*"
                        else f" · nur aus {s['country']}" if s.get("country") else ""))
    if expired:
        lines.append(f"Verfallen: {len(expired)}")
    if ad_susp:
        lines.append("")
        lines.append("Anzeigen-Anforderungen mit Bot-Muster (je IP eine, ohne Referrer):")
        for r in ad_susp:
            lines.append(f"  ad_request {r['adreq']} von {r['adips']} IPs · pv {r['pv']} · {r['ua'][:90]}")
    lines.append("")
    lines.append("Schwellen (vertraulich, ops_private_config): pv>=%d; R: IPs/pv>=%.2f & nachts>=%.0f %%; F: pv/IP>=%.0f; beide: ohne Referrer>=%.0f %%, Google<%.0f %%"
                 % (MIN_PV, ROT_IPS_PER_PV, NIGHT_SHARE * 100, FARM_PV_PER_IP, NOREF_SHARE * 100, HUMAN_GOOGLE_SHARE * 100))
    lines.append("Stufe S über %d h: pv>=%d; IPs/pv>=%.2f & Sitzungen/pv>=%.2f; kein Google-Referrer; ohne Referrer>=%.0f %%"
                 % (SLOW_HOURS, SLOW_MIN_PV, SLOW_IPS_PER_PV, SLOW_SESS_PER_PV, NOREF_SHARE * 100))
    lines.append("Stufe L über %d h je Kennung und Land (außer %s): pv>=%d; IPs>=%d; externe Referrer<=%.0f %%; ad_request<=%.0f %% der Pageviews"
                 % (SLOW_HOURS, ", ".join(sorted(LAND_HOME)), LAND_MIN_PV, LAND_MIN_IPS, LAND_EXT_SHARE * 100, LAND_ADREQ_SHARE * 100))
    lines.append("Stufe G, Sperre statt Challenge: Kennung seit >= %d h unter der Challenge, in diesen %d h weiter pv>=%d mit Wellen-Muster, Challenge gelöst >= %d und >= %.0f %%"
                 % (G_BLOCK_HOURS, G_BLOCK_HOURS, G_BLOCK_PV, BLOCK_CHL_MIN, G_BLOCK_CHL_SHARE * 100))
    if land_error:
        lines.append(f"Stufe L: nicht ausgewertet ({land_error})")
    lines.append("Sperre statt Challenge: R, S oder L und Challenge gelöst >= %d Pageviews (S, L: >= %d) und >= %.0f %% (Rückkehr aus der Challenge zählt als ohne Referrer)"
                 % (BLOCK_CHL_MIN, SLOW_BLOCK_CHL_MIN, BLOCK_CHL_SHARE * 100))
    lines.append("Skript: /opt/app/traffic-audit.py · Log: /var/log/lt-traffic-audit.log · Doku: docs/ops/cloudflare-proxy-2026-10.md")
    report = "\n".join(lines)
    print(report)
    log(f"pv={total_pv} adreq={total_adreq} flagged={len(flagged)} active={len(active_uas)} cloudflare={action}")

    new = sorted(set(state) - known)
    if new:
        report = "NEU seit dem letzten Lauf:\n  " + "\n  ".join(new) + "\n\n" + report
    if args.auto and not args.dry_run:
        try:
            last_mail = open(MAIL_FILE).read().strip()
        except OSError:
            last_mail = ""
        now = dt.datetime.now(dt.timezone.utc)
        args.mail = bool(new) or (last_mail != today and now.hour >= 5)
    problems += [p for p in (action if action.startswith("FEHLER") else "",
                             f"Werbung {ads_line}" if ads_line.startswith("FEHLER") else "",
                             f"Stufe G: {abroad_error}" if abroad_error else "",
                             f"Stufe L: {land_error}" if land_error else "") if p]
    if problems:
        report = "UNVOLLSTÄNDIGER LAUF:\n  " + "\n  ".join(problems) + "\n\n" + report
    if args.mail:
        subject = (f"🛡️ Traffic-Audit: {len(flagged) + len(waves)} Kennung(en) auffällig" if flagged or waves
                   else "✅ Traffic-Audit: sauber") + f" · ad_request {total_adreq}"
        if problems:
            subject = "⚠️ Traffic-Audit: Lauf unvollständig"
        try:
            ok = send_mail(subject, report)
            log(f"mail={'ok' if ok else 'fehlgeschlagen'}")
            if ok and args.auto:
                with open(MAIL_FILE, "w") as f:
                    f.write(today)
        except Exception as e:
            log(f"mail FEHLER: {e}")
    if not args.dry_run and not problems:
        psql("""insert into ops_private_config (key, value) values ('traffic_audit_lauf', '{}')
                on conflict (key) do update set updated_at = now();""")
    return 0


def main():
    os.makedirs(STATE_DIR, exist_ok=True)
    lock = open(LOCK_FILE, "w")
    try:
        fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
    except OSError:
        log("Es läuft schon ein Audit, dieser Lauf entfällt.")
        return 0
    try:
        return run()
    except Exception as e:
        log(f"ABBRUCH: {type(e).__name__}: {str(e)[:300]}")
        today = dt.date.today().isoformat()
        try:
            already = open(ERROR_MAIL_FILE).read().strip() == today
        except OSError:
            already = False
        if not already and "--dry-run" not in sys.argv:
            try:
                if send_mail("⚠️ Traffic-Audit abgebrochen", f"{type(e).__name__}: {str(e)[:300]}\n\n"
                             "Die Cloudflare-Regeln bleiben, wie sie sind. Log: " + LOG_FILE):
                    write_atomic(ERROR_MAIL_FILE, today)
            except Exception as mail_error:
                log(f"mail FEHLER: {mail_error}")
        return 1


if __name__ == "__main__":
    sys.exit(main())
