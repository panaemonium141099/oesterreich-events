-- Werbung auf Orts-, Themen- und Listenseiten (Freigabe des Betreibers,
-- 2026-12-31): die Tagessummen führen sie als eigenen Seitentyp `uebersicht`,
-- sonst meldet der Monitor ihre Anzeigen als „falsche Seite". Das Muster ist
-- dasselbe wie AD_UNITS.uebersicht.path (src/lib/ads/ad-units.ts), Wächter in
-- ad-units.test.ts. Sonst ist die Funktion unverändert (20261225120000).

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
           WHEN a.pfad ~ '^/events/.+' THEN 'event'
           WHEN regexp_replace(a.pfad, '/+$', '') ~ '^/(?:entdecken|aktivitaeten|wo-ist-was-los|artists|blog|festivals(?:/[^/]+)?|kuenstler/[^/]+|gemeinde/[^/]+|thema/[^/]+|venues/[^/]+|was-tun/[^/]+(?:/[^/]+)?|studenten(?:/[^/]+){0,2}|(?:burgenland|kaernten|niederoesterreich|oberoesterreich|salzburg|steiermark|tirol|vorarlberg|wien)(?:/[^/]+){0,2})$' THEN 'uebersicht'
           ELSE 'uebrige' END AS page_type,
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
