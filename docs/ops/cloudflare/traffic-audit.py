#!/usr/bin/env python3
"""Täglicher Traffic-Prüflauf (seit 2026-10-23): findet Bot-Schwärme in
analytics_events, pflegt EINE Cloudflare-WAF-Regel ("auto: …") mit den
auffälligen Browser-Kennungen und mailt den Bericht.

Läuft auf dem Server als /opt/app/traffic-audit.py (Timer lt-traffic-audit,
täglich 05:35 UTC). Kopie im Repo: docs/ops/cloudflare/traffic-audit.py.

Warum deterministisch: Jede Bot-Welle seit 09/2026 (AWS-Headless, Tencent,
Baidu-Render, Residential-Chromium) hatte dieselbe Signatur in den eigenen
Daten, lange bevor jemand hinsah. Signaturen je User-Agent über 24 h:
  R  rotierend: fast jede Pageview eine neue IP, Referrer leer, nachts aktiv
  F  Farm:      viele Pageviews je IP, Referrer leer
Menschen haben einen Nachtanteil (0-5 Uhr Wien) um 3 %, Bots 15-25 %; ein
Anteil Google-Referrer von >= 10 % gilt als menschlich und schützt vor
Fehltreffern. Deklarierte Bots (bot|crawl|spider …) regelt Caddy, nicht
diese Regel.

Cloudflare Free erlaubt 5 WAF-Custom-Rules; drei belegt cf-setup.py, zwei
gehören diesem Skript (Beschreibung beginnt mit "auto:"; cf-setup.py lässt
sie stehen). Bedingung beider Regeln: Referer leer, damit Besucher aus
Google nie betroffen sind.
  challenge  interaktive Challenge (die Managed Challenge bestand ein echtes
             Chromium am 23.10.). Für jede auffällige Kennung, solange nicht
             belegt ist, dass sie die Challenge löst.
  block      Sperre, steht im Ruleset VOR allen Challenge-Regeln. Für
             rotierende Kennungen, die die Challenge nachweislich lösen.
             Seit 2026-12-10: Chrome/154 Windows kam über Residential-Proxys
             (29.981 Pageviews von 29.111 IPs in 30 Tagen, 43 % aller
             Pageviews) und löste die interaktive Challenge 10.463-mal.

Wer eine Challenge löst, kommt mit der eigenen Seite als Referrer zurück
(document.referrer = Challenge-URL mit __cf_chl_tk). Solche Pageviews zählen
hier als "ohne Referrer" und zusätzlich als bestandene Challenge. Bis
2026-12-10 galten sie als "hat Referrer": die Welle lag damit bei 53 % statt
100 % ohne Referrer und blieb vier Wochen unter der Schwelle.

Zweite Stufe S (seit 2026-12-12), für Wellen unter MIN_PV: einen Tag nach
der Sperre von Chrome/154 kam dasselbe Muster über Chrome/150 bis 153
Windows wieder, je Version 12 bis 34 Pageviews am Tag. Stufe S urteilt
deshalb schon ab SLOW_MIN_PV Pageviews in SLOW_HOURS Stunden und verlangt
dafür mehr: fast jede Pageview eine neue IP UND eine neue Sitzung, kein
einziger Google-Referrer, Referrer leer. Die Sitzung schützt den einen
Menschen hinter wechselnden Adressen (VPN, Firmen-Proxy): er hat viele
Pageviews in einer Sitzung. Rückrechnung über 30 Audit-Läufe (13.11. bis
12.12.2026): 12 Kennungen, jede mit genau einer Sitzung je Pageview und
höchstens 5 Anzeigen-Abrufen je Fenster; neben der Welle ein Dauer-Muster
über Chrome/148 bis 150 (Windows, Mac), das seit Wochen die Challenge auf
/en löst. Gesperrt wird in Stufe S ab SLOW_BLOCK_CHL_MIN gelösten
Challenges, sonst Challenge.

Dritte Stufe L (seit 2026-12-14), je Kennung UND Land: zwei Tage nach
Stufe S kam ein Muster über die aktuellen Kennungen Chrome/158 und 159
Windows, nur aus den USA und Großbritannien (113 Pageviews am 14.12. bis
13:40 Uhr, 19 % des Tages, 34 IPs, kein Anzeigen-Abruf). Je Kennung gerechnet
sieht es menschlich aus, weil Besucher aus Österreich dieselbe Kennung
tragen und über Google kommen; und es nutzt jede IP mehrfach, Stufe S greift
nicht. Das Trennmerkmal: aus diesen Ländern hatte die Kennung keinen einzigen
externen Referrer (leer, Challenge-Rückkehr oder eigene Website), aus
Österreich 78 von 190. Stufe L urteilt deshalb über das Paar Kennung + Land
(visitor_country, außer LAND_HOME) ab LAND_MIN_PV Pageviews von mindestens
LAND_MIN_IPS IPs in SLOW_HOURS Stunden, wenn höchstens LAND_EXT_SHARE der
Pageviews einen externen Referrer und höchstens LAND_ADREQ_SHARE einen
Anzeigen-Abruf haben. Die Regel trifft dann nur diese Kennung aus diesem
Land (ip.src.country), wieder nur ohne Referer. Die IP-Mindestzahl schützt
den einen Menschen, der viele Seiten direkt aufruft.

Kennungen verfallen nach EXPIRE_DAYS ohne Treffer; gesperrte erst nach
EXPIRE_DAYS_BLOCK, weil eine gesperrte Welle im Tracker nicht mehr auftaucht.

Aufruf: traffic-audit.py [--dry-run] [--mail] [--hours 24]
  --dry-run  nichts an Cloudflare ändern, nur Bericht (Stdout)
  --mail     Bericht per Brevo an ALERT_EMAIL (sonst nur Stdout)
"""
import argparse
import datetime as dt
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
AUTO_DESCRIPTION = (AUTO_PREFIX + " Traffic-Audit — Browser-Kennungen mit Bot-Signatur "
                    "(rotierende IPs oder Farm, Referrer leer, nachts aktiv); interaktive Challenge")
AUTO_BLOCK_DESCRIPTION = (AUTO_PREFIX + " Traffic-Audit — Sperre: rotierende Browser-Kennungen, "
                          "die die interaktive Challenge lösen (Referrer leer)")
# Aktion -> Beschreibung; je Aktion höchstens eine Regel.
AUTO_RULES = (("block", AUTO_BLOCK_DESCRIPTION), ("challenge", AUTO_DESCRIPTION))

# Schwellen (24 h je User-Agent)
MIN_PV = 300          # darunter kein Urteil
ROT_IPS_PER_PV = 0.85 # R: Anteil neuer IPs je Pageview
FARM_PV_PER_IP = 8.0  # F: Pageviews je IP
NOREF_SHARE = 0.85    # beide: Anteil Pageviews ohne Referrer
NIGHT_SHARE = 0.12    # R: Anteil 0-5 Uhr Wien (Menschen ~0.03)
HUMAN_GOOGLE_SHARE = 0.10
# Sperre statt Challenge: Signatur R und die Kennung kommt nachweislich durch
# die Challenge (Anteil und Mindestzahl der Pageviews mit Challenge-Rückkehr).
BLOCK_CHL_SHARE = 0.05
BLOCK_CHL_MIN = 30
# Stufe S: kleine Wellen, auf mehrere Kennungen verteilt (längeres Fenster,
# niedrigere Schwelle, strengere Verhältnisse; Google: kein einziger)
SLOW_HOURS = 72
SLOW_MIN_PV = 20
SLOW_IPS_PER_PV = 0.90
SLOW_SESS_PER_PV = 0.90
SLOW_BLOCK_CHL_MIN = 5
# Stufe L: Kennung + Land (Fenster SLOW_HOURS). Heimatländer der beiden
# Seiten sind ausgenommen: dort trägt dieselbe Kennung echte Besucher.
LAND_HOME = {"AT", "DE"}
LAND_MIN_PV = 30
LAND_MIN_IPS = 10
LAND_EXT_SHARE = 0.05    # Anteil Pageviews mit externem Referrer (Google zählt dazu)
LAND_ADREQ_SHARE = 0.05  # Anzeigen-Abrufe je Pageview (Menschen: rund 0,5)
MAX_EXPRESSION = 4000    # Cloudflare lehnt Ausdrücke über 4 KB ab
COUNTRY_CODE = re.compile(r"[A-Z][A-Z0-9]")
EXPIRE_DAYS = 7
EXPIRE_DAYS_BLOCK = 30
MAX_UAS = 20          # Ausdruck bleibt unter Cloudflares 4-KB-Grenze
# "google": Mediapartners-Google (AdSense-Crawler), Google-Read-Aloud u. a.
# tragen keines der anderen Wörter; ein Browser nennt sich nie "Google".
DECLARED_BOT = re.compile(r"bot|crawl|spider|slurp|preview|fetch|scrap|python|curl|wget|http|google", re.I)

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


def psql(sql):
    out = subprocess.run(
        ["docker", "exec", "-i", "supabase-db", "psql", "-U", "postgres", "-d", "postgres",
         "-At", "-F", SEP, "-v", "ON_ERROR_STOP=1"],
        input=sql, capture_output=True, text=True, timeout=300)
    if out.returncode != 0:
        raise RuntimeError("psql: " + out.stderr.strip()[:500])
    return [row.split(SEP) for row in out.stdout.splitlines() if row]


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
    if r["pv"] < MIN_PV or not r["ua"] or DECLARED_BOT.search(r["ua"]):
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
    if pv < SLOW_MIN_PV or not r["ua"] or DECLARED_BOT.search(r["ua"]):
        return None
    if r["gref"] > 0 or r["noref"] / pv < NOREF_SHARE:
        return None
    if r["ips"] / pv >= SLOW_IPS_PER_PV and r["sess"] / pv >= SLOW_SESS_PER_PV:
        return "S"
    return None


def classify_land(r):
    """Stufe L über SLOW_HOURS je Kennung und Land: gibt 'L' oder None zurück."""
    pv = r["pv"]
    if pv < LAND_MIN_PV or not r["ua"] or DECLARED_BOT.search(r["ua"]):
        return None
    country = r.get("country") or ""
    if not COUNTRY_CODE.fullmatch(country) or country in LAND_HOME:
        return None
    if r["ips"] < LAND_MIN_IPS:
        return None
    if r["ext"] / pv > LAND_EXT_SHARE or r["adreq"] / pv > LAND_ADREQ_SHARE:
        return None
    return "L"


def state_key(r):
    """Schlüssel in state.json: die Kennung, bei Stufe L Kennung + Land."""
    return f"{r['ua']} @{r['country']}" if r.get("country") else r["ua"]


def rule_entry(key, s):
    """(Kennung, Land oder None) eines state-Eintrags für die Cloudflare-Regel."""
    return (s.get("ua", key), s.get("country"))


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
    """entries: [(Kennung, Land oder None)]. Ohne Land gilt die Kennung überall,
    mit Land nur aus diesem Land. Ohne Länder bleibt der Ausdruck wie bisher."""
    def q(text):
        return '"' + text.replace("\\", "\\\\").replace('"', '\\"') + '"'
    plain = [ua for ua, country in entries if not country]
    by_ua = {}
    for ua, country in entries:
        if country and ua not in plain and country not in by_ua.setdefault(ua, []):
            by_ua[ua].append(country)
    parts = []
    if plain:
        parts.append("http.user_agent in {" + " ".join(q(ua) for ua in plain) + "}")
    for ua, countries in by_ua.items():
        parts.append("(http.user_agent eq " + q(ua) + " and ip.src.country in {"
                     + " ".join(q(c) for c in sorted(countries)) + "})")
    who = parts[0] if len(parts) == 1 else "(" + " or ".join(parts) + ")"
    return (f"({who} and http.referer eq \"\" "
            f"and not cf.client.bot and http.request.uri.path ne \"/robots.txt\")")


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


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--dry-run", action="store_true")
    ap.add_argument("--mail", action="store_true")
    ap.add_argument("--hours", type=int, default=24)
    args = ap.parse_args()
    os.makedirs(STATE_DIR, exist_ok=True)
    today = dt.date.today().isoformat()

    rows = load_rows(args.hours)
    total_pv = sum(r["pv"] for r in rows)
    total_adreq = sum(r["adreq"] for r in rows)
    total_adips = sum(r["adips"] for r in rows)  # Näherung (IPs je UA addiert)
    night_all = sum(r["night"] for r in rows)

    try:
        state = json.load(open(STATE_FILE))
    except (OSError, ValueError):
        state = {}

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
        # Einmal gesperrt bleibt gesperrt, bis die Kennung verfällt.
        if sig in ("R", "S", "L") and solves_challenge(r):
            s["action"] = "block"
        r["action"] = s.get("action", "challenge")
        state[key] = s

    # Verfall: EXPIRE_DAYS ohne Treffer, gesperrte Kennungen EXPIRE_DAYS_BLOCK
    def cutoff(days):
        return (dt.date.today() - dt.timedelta(days=days)).isoformat()
    expired = [ua for ua, s in state.items()
               if s.get("last", "") < cutoff(EXPIRE_DAYS_BLOCK if s.get("action") == "block" else EXPIRE_DAYS)]
    for ua in expired:
        del state[ua]
    active = sorted(state.items(), key=lambda kv: kv[1].get("last", ""), reverse=True)
    by_action = {
        "block": [rule_entry(key, s) for key, s in active if s.get("action") == "block"][:MAX_UAS],
        "challenge": [rule_entry(key, s) for key, s in active if s.get("action") != "block"][:MAX_UAS],
    }
    for entries in by_action.values():  # älteste zuerst fallen lassen
        while entries and len(cf_expression(entries)) > MAX_EXPRESSION:
            entries.pop()
    kept = set(by_action["block"]) | set(by_action["challenge"])
    active = [(key, s) for key, s in active if rule_entry(key, s) in kept]
    active_uas = [key for key, _ in active]

    try:
        action = cf_sync_rules(by_action, args.dry_run)
    except Exception as e:  # Bericht trotzdem schicken
        action = f"FEHLER Cloudflare: {e}"

    if not args.dry_run:
        json.dump(state, open(STATE_FILE, "w"), indent=1, ensure_ascii=False)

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
        lines.append(f"Keine Kennung über den Schwellen — Cloudflare: {action}")
    lines.append("")
    lines.append(f"Aktive Kennungen in den auto-Regeln ({len(active_uas)}; Verfall ohne Treffer: Challenge nach"
                 f" {EXPIRE_DAYS} Tagen, Sperre nach {EXPIRE_DAYS_BLOCK}):")
    for key, s in active:
        lines.append(f"  {'Sperre' if s.get('action') == 'block' else 'Challenge'} · seit {s.get('first')} · zuletzt {s.get('last')}"
                     f" · max {s.get('pv_max')} pv · [{s.get('sig')}] {s.get('ua', key)[:100]}"
                     + (f" · nur aus {s['country']}" if s.get("country") else ""))
    if expired:
        lines.append(f"Verfallen: {len(expired)}")
    if ad_susp:
        lines.append("")
        lines.append("Anzeigen-Anforderungen mit Bot-Muster (je IP eine, ohne Referrer):")
        for r in ad_susp:
            lines.append(f"  ad_request {r['adreq']} von {r['adips']} IPs · pv {r['pv']} · {r['ua'][:90]}")
    lines.append("")
    lines.append("Schwellen: pv>=%d; R: IPs/pv>=%.2f & nachts>=%.0f %%; F: pv/IP>=%.0f; beide: ohne Referrer>=%.0f %%, Google<%.0f %%"
                 % (MIN_PV, ROT_IPS_PER_PV, NIGHT_SHARE * 100, FARM_PV_PER_IP, NOREF_SHARE * 100, HUMAN_GOOGLE_SHARE * 100))
    lines.append("Stufe S über %d h: pv>=%d; IPs/pv>=%.2f & Sitzungen/pv>=%.2f; kein Google-Referrer; ohne Referrer>=%.0f %%"
                 % (SLOW_HOURS, SLOW_MIN_PV, SLOW_IPS_PER_PV, SLOW_SESS_PER_PV, NOREF_SHARE * 100))
    lines.append("Stufe L über %d h je Kennung und Land (außer %s): pv>=%d; IPs>=%d; externe Referrer<=%.0f %%; ad_request<=%.0f %% der Pageviews"
                 % (SLOW_HOURS, ", ".join(sorted(LAND_HOME)), LAND_MIN_PV, LAND_MIN_IPS, LAND_EXT_SHARE * 100, LAND_ADREQ_SHARE * 100))
    if land_error:
        lines.append(f"Stufe L: nicht ausgewertet ({land_error})")
    lines.append("Sperre statt Challenge: R, S oder L und Challenge gelöst >= %d Pageviews (S, L: >= %d) und >= %.0f %% (Rückkehr aus der Challenge zählt als ohne Referrer)"
                 % (BLOCK_CHL_MIN, SLOW_BLOCK_CHL_MIN, BLOCK_CHL_SHARE * 100))
    lines.append("Skript: /opt/app/traffic-audit.py · Log: /var/log/lt-traffic-audit.log · Doku: docs/ops/cloudflare-proxy-2026-10.md")
    report = "\n".join(lines)
    print(report)
    log(f"pv={total_pv} adreq={total_adreq} flagged={len(flagged)} active={len(active_uas)} cloudflare={action}")

    if args.mail:
        subject = (f"🛡️ Traffic-Audit: {len(flagged)} Kennung(en) auffällig" if flagged
                   else "✅ Traffic-Audit: sauber") + f" · ad_request {total_adreq}"
        try:
            ok = send_mail(subject, report)
            log(f"mail={'ok' if ok else 'fehlgeschlagen'}")
        except Exception as e:
            log(f"mail FEHLER: {e}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
