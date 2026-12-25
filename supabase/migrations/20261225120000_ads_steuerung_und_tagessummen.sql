-- Werbesteuerung, Bot-Kennungen und Tagessummen (docs/ADS.md).
--
-- Vier Tabellen, die nur der Server liest und schreibt (service_role; RLS an,
-- keine Policy, keine Rechte für anon/authenticated):
--   ad_config_versions  Schalter der Werbung, nur anhängend. Die jüngste
--                       gültige Zeile gilt; zugleich das Protokoll, wann
--                       welche Konfiguration lief.
--   ops_private_config  Grenzwerte für Audit und Monitoring. Das Repo ist
--                       öffentlich, deshalb stehen sie nur hier.
--   traffic_signatures  erkannte Bot-Wellen (Kennung und Land), gepflegt vom
--                       Traffic-Audit, gelesen von /api/me/ads.
--   ad_daily            Tagessummen ohne Personenbezug. Die Rohdaten löscht
--                       pg_cron nach 90 Tagen, die Summen bleiben 36 Monate.
--
-- Als supabase_admin anwenden:
--   docker exec -i supabase-db psql -U supabase_admin -d postgres -v ON_ERROR_STOP=1 < <datei>
--
-- Rückweg: 20261225120000 legt nur Neues an; cron.unschedule('rollup-ads-daily'),
-- cron.unschedule('purge-ads-daily'), die beiden Funktionen und vier Tabellen löschen.
-- Ohne die Tabellen antwortet /api/me/ads mit Nein, es läuft also keine Werbung.

BEGIN;

CREATE TABLE IF NOT EXISTS public.ad_config_versions (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  valid_from timestamptz NOT NULL DEFAULT now(),
  -- { "global": bool, "units": { "blog": bool, "aktivitaet": bool, "event": bool } }
  flags jsonb NOT NULL,
  -- Stand im AdSense-Konto zu diesem Zeitpunkt (Auto-Anzeigen, Formate).
  account jsonb NOT NULL DEFAULT '{}'::jsonb,
  note text NOT NULL CHECK (length(note) BETWEEN 3 AND 2000),
  release text,
  created_by uuid,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS ad_config_versions_valid_from_idx
  ON public.ad_config_versions (valid_from DESC, id DESC);

CREATE TABLE IF NOT EXISTS public.ops_private_config (
  key text PRIMARY KEY,
  value jsonb NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.traffic_signatures (
  ua text NOT NULL,
  -- Länderkürzel oder '*' (alle außer AT, DE, CH).
  country text NOT NULL,
  ref_mode text NOT NULL DEFAULT 'alle' CHECK (ref_mode IN ('leer', 'google', 'alle')),
  stage text NOT NULL CHECK (stage IN ('beobachtung', 'alarm', 'werbung_aus', 'schutz')),
  restrict_ads boolean NOT NULL DEFAULT false,
  evidence jsonb NOT NULL DEFAULT '{}'::jsonb,
  first_seen timestamptz NOT NULL DEFAULT now(),
  last_seen timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL,
  PRIMARY KEY (ua, country, ref_mode)
);

CREATE TABLE IF NOT EXISTS public.ad_daily (
  day date NOT NULL,                  -- Wiener Kalendertag
  site text NOT NULL,
  page_type text NOT NULL,            -- blog | aktivitaet | event | uebrige
  config_id bigint NOT NULL,          -- gültige Zeile aus ad_config_versions, 0 = davor
  release text NOT NULL,
  device text NOT NULL,               -- mobil | tablet | desktop
  country text NOT NULL,              -- AT DE CH US GB andere ?
  source text NOT NULL,               -- google | leer | intern | andere
  bot_class text NOT NULL,            -- unauffaellig | welle | automation
  pageviews integer NOT NULL DEFAULT 0,
  -- Alles Folgende sind eigene Beobachtungen, keine Zahlen von Google.
  init_attempts integer NOT NULL DEFAULT 0,
  ad_views integer NOT NULL DEFAULT 0,
  states jsonb NOT NULL DEFAULT '{}'::jsonb,   -- Zustand -> Anzahl
  reasons jsonb NOT NULL DEFAULT '{}'::jsonb,  -- Grund -> Anzahl
  consent jsonb NOT NULL DEFAULT '{}'::jsonb,  -- Einwilligung -> Anzahl
  PRIMARY KEY (day, site, page_type, config_id, release, device, country, source, bot_class)
);

COMMENT ON TABLE public.ad_config_versions IS 'Werbe-Schalter, nur anhängend; jüngste gültige Zeile gilt (docs/ADS.md).';
COMMENT ON TABLE public.ops_private_config IS 'Interne Grenzwerte, nicht im öffentlichen Repo.';
COMMENT ON TABLE public.traffic_signatures IS 'Erkannte Bot-Wellen je Kennung und Land, gepflegt vom Traffic-Audit.';
COMMENT ON TABLE public.ad_daily IS 'Tagessummen der Werbeintegration ohne Personenbezug (rollup_ads_day).';

ALTER TABLE public.ad_config_versions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ops_private_config ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.traffic_signatures ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ad_daily ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.ad_config_versions, public.ops_private_config, public.traffic_signatures, public.ad_daily
  FROM PUBLIC, anon, authenticated, service_role;
-- service_role bekommt über die Standardrechte sonst alles; das Protokoll
-- soll aber nur wachsen.
GRANT SELECT, INSERT ON public.ad_config_versions TO service_role;
GRANT SELECT ON public.ops_private_config, public.ad_daily TO service_role;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.traffic_signatures TO service_role;

-- Rechnet einen Wiener Tag vollständig neu (idempotent).
CREATE OR REPLACE FUNCTION public.rollup_ads_day(target_day date)
RETURNS integer
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $function$
DECLARE
  von timestamptz := target_day::timestamp AT TIME ZONE 'Europe/Vienna';
  bis timestamptz := (target_day + 1)::timestamp AT TIME ZONE 'Europe/Vienna';
  zeilen integer;
BEGIN
  -- Ein Tag, dessen Rohdaten schon angeschnitten oder gelöscht sind, bleibt wie er ist.
  IF NOT EXISTS (SELECT 1 FROM analytics_events WHERE created_at < von) THEN
    IF EXISTS (SELECT 1 FROM ad_daily WHERE day = target_day) THEN
      RETURN 0;
    END IF;
  END IF;

  DELETE FROM ad_daily WHERE day = target_day;

  WITH roh AS (
    SELECT e.event_type, e.event_data AS d, e.site, e.created_at,
      regexp_replace(split_part(split_part(coalesce(e.page, ''), '?', 1), '#', 1), '^/(en|de)(/|$)', '/') AS pfad,
      coalesce(e.referrer, '') AS ref, coalesce(e.user_agent, '') AS ua, e.visitor_country AS land
    FROM analytics_events e
    WHERE e.created_at >= von AND e.created_at < bis
      AND e.event_type IN ('page_view', 'ad_request', 'ad_view')
      -- Fake-Blöcke aus lokalen Tests.
      AND NOT (e.event_type = 'ad_request' AND coalesce(e.event_data->>'slot', '') ~ '^(\d)\1+$')
  ),
  -- ad_view: je Seitenaufruf (v) zählt nur die letzte Meldung.
  letzte AS (
    SELECT DISTINCT ON (coalesce(d->>'v', '')) * FROM roh
    WHERE event_type = 'ad_view' AND coalesce(d->>'v', '') <> ''
      AND d->>'state' IN ('nicht_faehig', 'faehig', 'container', 'skript_fehler', 'versucht',
                          'init_fehler', 'doppelt', 'gefuellt', 'leer')
    ORDER BY coalesce(d->>'v', ''), CASE WHEN d->>'n' ~ '^\d{1,4}$' THEN (d->>'n')::int ELSE 0 END DESC
  ),
  alle AS (
    SELECT * FROM roh WHERE event_type <> 'ad_view'
    UNION ALL SELECT * FROM letzte
  ),
  dim AS (
    SELECT a.event_type, a.d, a.site,
      CASE WHEN a.pfad ~ '^/blog/[^/]+/?$' THEN 'blog'
           WHEN a.pfad ~ '^/aktivitaet/[^/]+/?$' THEN 'aktivitaet'
           WHEN a.pfad ~ '^/events/.+' THEN 'event' ELSE 'uebrige' END AS page_type,
      coalesce((SELECT c.id FROM ad_config_versions c WHERE c.valid_from <= a.created_at
                ORDER BY c.valid_from DESC, c.id DESC LIMIT 1), 0) AS config_id,
      CASE WHEN a.d->>'rel' ~ '^[0-9a-f]{7,12}$' THEN a.d->>'rel' ELSE '' END AS release,
      CASE WHEN a.ua ~* 'iPad|Tablet' OR (a.ua ~* 'Android' AND a.ua !~* 'Mobile') THEN 'tablet'
           WHEN a.ua ~* 'Mobi|iPhone|Android' THEN 'mobil' ELSE 'desktop' END AS device,
      CASE WHEN a.land IS NULL THEN '?' WHEN a.land IN ('AT', 'DE', 'CH', 'US', 'GB') THEN a.land ELSE 'andere' END AS country,
      CASE WHEN a.ref = '' THEN 'leer'
           WHEN a.ref ~* '^(https?://([a-z0-9-]+\.)*google\.[a-z.]+|android-app://com\.google)' THEN 'google'
           WHEN a.ref ~* '^https?://([a-z0-9-]+\.)*lasstreffen\.(at|de)' THEN 'intern' ELSE 'andere' END AS source,
      CASE WHEN a.ua = '' OR a.ua ~* 'HeadlessChrome|Playwright|Puppeteer|Electron|Claude/|(^|[^u])bot\y|crawler|spider' THEN 'automation'
           WHEN EXISTS (SELECT 1 FROM traffic_signatures s WHERE s.ua = a.ua AND s.stage <> 'beobachtung'
                          AND (s.country = a.land OR (s.country = '*' AND a.land NOT IN ('AT', 'DE', 'CH')))
                          AND a.created_at >= s.first_seen - interval '14 days'
                          AND a.created_at < s.expires_at) THEN 'welle'
           ELSE 'unauffaellig' END AS bot_class
    FROM alle a
  ),
  summe AS (
    SELECT site, page_type, config_id, release, device, country, source, bot_class,
      count(*) FILTER (WHERE event_type = 'page_view') AS pageviews,
      count(*) FILTER (WHERE event_type = 'ad_request') AS init_attempts,
      count(*) FILTER (WHERE event_type = 'ad_view') AS ad_views
    FROM dim GROUP BY 1, 2, 3, 4, 5, 6, 7, 8
  ),
  -- Freie Werte aus dem Browser zählen nur, wenn sie im Vokabular stehen
  -- (src/lib/ads/reasons.ts, consent-state.ts).
  werte AS (
    SELECT site, page_type, config_id, release, device, country, source, bot_class, art, wert, count(*) AS n
    FROM dim CROSS JOIN LATERAL (VALUES
      ('states', d->>'state'),
      ('reasons', CASE WHEN d->>'state' = 'nicht_faehig' AND d->>'reason' IN ('build_aus', 'umgebung', 'automation',
        'seite', 'schalter', 'geraet', 'konto', 'schutz', 'haeufigkeit', 'fehler', 'zu_spaet', 'kein_platz') THEN d->>'reason' END),
      ('consent', CASE WHEN d->>'consent' IN ('ja', 'nein', 'offen', 'entfaellt', 'unbekannt') THEN d->>'consent' END)
    ) AS v(art, wert)
    WHERE event_type = 'ad_view' AND wert IS NOT NULL
    GROUP BY 1, 2, 3, 4, 5, 6, 7, 8, 9, 10
  ),
  objekte AS (
    SELECT site, page_type, config_id, release, device, country, source, bot_class,
      coalesce(jsonb_object_agg(wert, n) FILTER (WHERE art = 'states'), '{}') AS states,
      coalesce(jsonb_object_agg(wert, n) FILTER (WHERE art = 'reasons'), '{}') AS reasons,
      coalesce(jsonb_object_agg(wert, n) FILTER (WHERE art = 'consent'), '{}') AS consent
    FROM werte GROUP BY 1, 2, 3, 4, 5, 6, 7, 8
  )
  INSERT INTO ad_daily (day, site, page_type, config_id, release, device, country, source, bot_class,
                        pageviews, init_attempts, ad_views, states, reasons, consent)
  SELECT target_day, s.site, s.page_type, s.config_id, s.release, s.device, s.country, s.source, s.bot_class,
    s.pageviews, s.init_attempts, s.ad_views,
    coalesce(o.states, '{}'), coalesce(o.reasons, '{}'), coalesce(o.consent, '{}')
  FROM summe s LEFT JOIN objekte o USING (site, page_type, config_id, release, device, country, source, bot_class);

  GET DIAGNOSTICS zeilen = ROW_COUNT;
  RETURN zeilen;
END;
$function$;

REVOKE ALL ON FUNCTION public.rollup_ads_day(date) FROM PUBLIC, anon, authenticated, service_role;

-- 02:20 UTC: nach dem Ende des Wiener Tages, vor dem Löschen der Rohdaten (02:40).
-- Zwei Tage, damit ein ausgefallener Lauf am nächsten Tag nachgeholt ist.
SELECT cron.schedule('rollup-ads-daily', '20 2 * * *',
  $$SELECT public.rollup_ads_day(((now() AT TIME ZONE 'Europe/Vienna')::date - g)) FROM generate_series(1, 2) g$$);
SELECT cron.schedule('purge-ads-daily', '45 2 1 * *',
  $$DELETE FROM public.ad_daily WHERE day < current_date - interval '36 months'$$);

NOTIFY pgrst, 'reload schema';

COMMIT;
