-- Entscheidungen des Betreibers vom 30.11.2026 (docs/app-api-launch.md):
--
-- 1. Verhaltens-Tracking der App (gesehene Events, Verweildauer,
--    Gerätekennung, Klick-Analyse) nur nach ausdrücklicher Zustimmung.
--    user_preferences.tracking_consent: null = noch nicht gefragt,
--    true/false = Antwort, tracking_consent_at = wann. Ein gespeichertes Nein
--    gilt immer (/api/app/v1/signals speichert dann nichts).
-- 2. Geburtsdatum nur zur Prüfung des Mindestalters 14 (Österreich, eigene
--    Einwilligung in Dienste der Informationsgesellschaft). Ein Trigger auf
--    profiles lehnt ein neues oder geändertes Geburtsdatum unter 14 Jahren
--    ab; bestehende Zeilen bleiben unberührt (9 Altfälle, vermutlich
--    Fehleingaben, Entscheidung offen).
--
-- Anwendung auf Prod (Hetzner, /opt/supabase):
--   docker compose exec -T db psql -U supabase_admin -d postgres -v ON_ERROR_STOP=1 < <datei>

SET lock_timeout = '10s';

BEGIN;

ALTER TABLE public.user_preferences ADD COLUMN IF NOT EXISTS tracking_consent boolean;
ALTER TABLE public.user_preferences ADD COLUMN IF NOT EXISTS tracking_consent_at timestamptz;

CREATE OR REPLACE FUNCTION public.profiles_mindestalter()
RETURNS trigger
LANGUAGE plpgsql
SET search_path TO 'public'
AS $$
BEGIN
  IF NEW.birth_date IS NOT NULL
     AND (TG_OP = 'INSERT' OR NEW.birth_date IS DISTINCT FROM OLD.birth_date)
     AND NEW.birth_date > (current_date - interval '14 years')::date THEN
    RAISE EXCEPTION 'Mindestalter 14 Jahre' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.profiles_mindestalter() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS profiles_mindestalter_trg ON public.profiles;
CREATE TRIGGER profiles_mindestalter_trg
  BEFORE INSERT OR UPDATE OF birth_date ON public.profiles
  FOR EACH ROW EXECUTE FUNCTION public.profiles_mindestalter();

COMMIT;

NOTIFY pgrst, 'reload schema';
