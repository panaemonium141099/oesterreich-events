-- Index für die Hauptliste der Bundesland-Seiten: die 20 besten kommenden
-- Events eines Bundeslands, nach Score.
--
-- Befund 2026-12-25 (Prod, EXPLAIN ANALYZE als Rolle anon, /niederoesterreich):
-- BitmapAnd über Bundesland und Datum, 22.179 Zeilen gelesen und sortiert für
-- 20 angezeigte, 24.491 Seiten von der Platte. Mit kaltem Cache nach einem
-- Deploy lief das in die 3 s von anon, die Seite stand auf 0 Events bzw. 500.
-- idx_events_score_desc hilft nicht: er sortiert NULLS FIRST, die Abfrage
-- NULLS LAST.
--
-- start_date steht als letzte Spalte, damit Vergangenes schon im Index
-- wegfällt.
--
-- CREATE INDEX CONCURRENTLY läuft nicht in einer Transaktion und nicht über
-- PostgREST: per psql ausführen, danach ANALYZE (CLAUDE.md, Bekannte Issues).
-- Rückweg: DROP INDEX CONCURRENTLY idx_events_bundesland_score_published.
CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_events_bundesland_score_published
  ON public.events (country, bundesland, event_score DESC NULLS LAST, start_date)
  WHERE publish_status IN ('published', 'published_low_confidence') AND bundesland IS NOT NULL;

ANALYZE public.events;
