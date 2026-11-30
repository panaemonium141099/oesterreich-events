-- App-Personalisierung (docs/app-api-personalisierung.md):
--
--   user_preferences      Heimatort (Gemeinde-Mittelpunkt, nie der genaue
--                         Standort), Umkreis, Interessen, Schalter für die
--                         Personalisierung. Eine Zeile je Nutzer.
--   user_event_feedback   „Weniger davon" / „Mehr davon" je Event; wirkt
--                         sofort auf den nächsten Feed. Die Kategorie wird
--                         beim Schreiben mitgeschrieben, damit der Feed nicht
--                         nachschlagen muss.
--   analytics_events.device_id   gleichbleibende Gerätekennung der App für
--                         Signale ohne Anmeldung (statt einer Sitzungs-ID
--                         je App-Start).
--
-- Beide Tabellen: RLS, jeder Nutzer sieht und ändert nur seine Zeilen; anon
-- hat keine Rechte. Keine Funktionen, keine Views.
--
-- Anwendung auf Prod (Hetzner, /opt/supabase), danach Schema neu laden:
--   docker compose exec -T db psql -U supabase_admin -d postgres -v ON_ERROR_STOP=1 < <datei>

SET lock_timeout = '10s';

BEGIN;

CREATE TABLE IF NOT EXISTS public.user_preferences (
  user_id        uuid PRIMARY KEY REFERENCES public.profiles(id) ON DELETE CASCADE,
  home_place_id  text,
  home_name      text,
  home_lat       double precision,
  home_lng       double precision,
  radius_km      real NOT NULL DEFAULT 15,
  interests      text[] NOT NULL DEFAULT '{}',
  personalized   boolean NOT NULL DEFAULT true,
  updated_at     timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT user_preferences_home_complete CHECK (
    (home_lat IS NULL AND home_lng IS NULL AND home_place_id IS NULL AND home_name IS NULL)
    OR (home_lat IS NOT NULL AND home_lng IS NOT NULL AND home_place_id IS NOT NULL AND home_name IS NOT NULL)
  ),
  CONSTRAINT user_preferences_home_austria CHECK (
    home_lat IS NULL OR (home_lat BETWEEN 46 AND 49.3 AND home_lng BETWEEN 9.3 AND 17.4)
  ),
  CONSTRAINT user_preferences_radius CHECK (radius_km > 0 AND radius_km <= 200),
  CONSTRAINT user_preferences_interests CHECK (cardinality(interests) <= 20)
);

ALTER TABLE public.user_preferences ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.user_preferences FROM PUBLIC, anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.user_preferences TO authenticated;
GRANT ALL ON public.user_preferences TO service_role;

DROP POLICY IF EXISTS user_preferences_own_select ON public.user_preferences;
DROP POLICY IF EXISTS user_preferences_own_insert ON public.user_preferences;
DROP POLICY IF EXISTS user_preferences_own_update ON public.user_preferences;
DROP POLICY IF EXISTS user_preferences_own_delete ON public.user_preferences;
CREATE POLICY user_preferences_own_select ON public.user_preferences
  FOR SELECT TO authenticated USING ((SELECT auth.uid()) = user_id);
CREATE POLICY user_preferences_own_insert ON public.user_preferences
  FOR INSERT TO authenticated WITH CHECK ((SELECT auth.uid()) = user_id);
CREATE POLICY user_preferences_own_update ON public.user_preferences
  FOR UPDATE TO authenticated USING ((SELECT auth.uid()) = user_id) WITH CHECK ((SELECT auth.uid()) = user_id);
CREATE POLICY user_preferences_own_delete ON public.user_preferences
  FOR DELETE TO authenticated USING ((SELECT auth.uid()) = user_id);

CREATE TABLE IF NOT EXISTS public.user_event_feedback (
  user_id     uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  event_id    uuid NOT NULL REFERENCES public.events(id) ON DELETE CASCADE,
  kind        text NOT NULL CHECK (kind IN ('less', 'more')),
  category    text,
  created_at  timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, event_id)
);
-- Für ON DELETE CASCADE aus events (Archivlauf löscht alte Events).
CREATE INDEX IF NOT EXISTS user_event_feedback_event_idx ON public.user_event_feedback (event_id);

ALTER TABLE public.user_event_feedback ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.user_event_feedback FROM PUBLIC, anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.user_event_feedback TO authenticated;
GRANT ALL ON public.user_event_feedback TO service_role;

DROP POLICY IF EXISTS user_event_feedback_own_select ON public.user_event_feedback;
DROP POLICY IF EXISTS user_event_feedback_own_insert ON public.user_event_feedback;
DROP POLICY IF EXISTS user_event_feedback_own_update ON public.user_event_feedback;
DROP POLICY IF EXISTS user_event_feedback_own_delete ON public.user_event_feedback;
CREATE POLICY user_event_feedback_own_select ON public.user_event_feedback
  FOR SELECT TO authenticated USING ((SELECT auth.uid()) = user_id);
CREATE POLICY user_event_feedback_own_insert ON public.user_event_feedback
  FOR INSERT TO authenticated WITH CHECK ((SELECT auth.uid()) = user_id);
CREATE POLICY user_event_feedback_own_update ON public.user_event_feedback
  FOR UPDATE TO authenticated USING ((SELECT auth.uid()) = user_id) WITH CHECK ((SELECT auth.uid()) = user_id);
CREATE POLICY user_event_feedback_own_delete ON public.user_event_feedback
  FOR DELETE TO authenticated USING ((SELECT auth.uid()) = user_id);

-- Die Default-Privileges geben authenticated alle Rechte; TRUNCATE ginge an
-- RLS vorbei. Nur das, was die Policies oben brauchen.
REVOKE TRUNCATE, REFERENCES, TRIGGER ON public.user_preferences FROM authenticated;
REVOKE TRUNCATE, REFERENCES, TRIGGER ON public.user_event_feedback FROM authenticated;

-- Nullable ohne Default: nur ein Katalog-Eintrag, kein Umschreiben der Tabelle.
ALTER TABLE public.analytics_events ADD COLUMN IF NOT EXISTS device_id text;

COMMIT;

NOTIFY pgrst, 'reload schema';
