-- Herkunftsland je Analytics-Ereignis (2026-12-12).
--
-- Anlass: Frage des Betreibers, wie viel Verkehr aus China kommt. Die Tabelle
-- führte nur den IP-Hash, das Land ließ sich nicht auswerten. Cloudflare
-- liefert es mit jeder Anfrage im Header CF-IPCountry; die Routen
-- /api/analytics und /api/app/v1/signals schreiben das Kürzel jetzt mit
-- (src/lib/analytics/visitor-country.ts). Gespeichert wird nur das Kürzel
-- (ISO 3166-1 alpha-2 oder T1 für Tor), nie die IP. Ältere Zeilen bleiben NULL.
--
-- Nicht mit `site` verwechseln: das ist das Land der Seite (AT oder DE).
--
-- Reihenfolge: zuerst diese Migration, dann das Deploy. Ohne die Spalte
-- lehnt PostgREST jeden Insert der neuen Routen ab.
--
-- Anwendung auf Prod (Hetzner, /opt/supabase):
--   docker compose exec -T db psql -U supabase_admin -d postgres -v ON_ERROR_STOP=1 < <datei>

SET lock_timeout = '10s';

ALTER TABLE public.analytics_events ADD COLUMN IF NOT EXISTS visitor_country text;

COMMENT ON COLUMN public.analytics_events.visitor_country IS
  'Land der Client-IP laut Cloudflare (CF-IPCountry), nur das Kürzel; NULL vor 2026-12-12 und ohne Header';

NOTIFY pgrst, 'reload schema';
