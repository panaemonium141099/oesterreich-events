-- Mindestalter 14 beim Registrieren mit klarer Antwort (Rückfrage 8 der App,
-- 2026-12-01). Der Trigger `profiles_mindestalter_trg` lehnt ein Geburtsdatum
-- unter 14 schon ab, aber erst in `handle_new_user`: GoTrue antwortet dann
-- HTTP 500 `{"code":"23514","message":"Mindestalter 14 Jahre"}` (am
-- 01.12.2026 gegen Prod gemessen). Dieser Hook prüft vorher und lehnt mit
-- HTTP 422 ab. Der Trigger bleibt als zweite Sperre (Profil bearbeiten).
--
-- Eingeschaltet am Auth-Server (`/opt/supabase/docker-compose.override.yml`):
--   GOTRUE_HOOK_BEFORE_USER_CREATED_ENABLED: "true"
--   GOTRUE_HOOK_BEFORE_USER_CREATED_URI: pg-functions://postgres/public/hook_before_user_created
--
-- Ausführen als supabase_admin. Idempotent.

CREATE OR REPLACE FUNCTION public.hook_before_user_created(event jsonb)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SET search_path TO ''
AS $function$
DECLARE
  raw text;
  born date;
BEGIN
  raw := coalesce(
    event #>> '{user,user_metadata,birth_date}',
    event #>> '{user,raw_user_meta_data,birth_date}'
  );
  IF raw IS NULL OR raw !~ '^\d{4}-\d{2}-\d{2}$' THEN
    RETURN '{}'::jsonb;
  END IF;
  BEGIN
    born := raw::date;
  EXCEPTION WHEN others THEN
    RETURN '{}'::jsonb;
  END;
  IF born > (current_date - interval '14 years')::date THEN
    RETURN jsonb_build_object(
      'error', jsonb_build_object('http_code', 422, 'message', 'Mindestalter 14 Jahre')
    );
  END IF;
  RETURN '{}'::jsonb;
END;
$function$;

REVOKE ALL ON FUNCTION public.hook_before_user_created(jsonb) FROM PUBLIC, anon, authenticated;
GRANT USAGE ON SCHEMA public TO supabase_auth_admin;
GRANT EXECUTE ON FUNCTION public.hook_before_user_created(jsonb) TO supabase_auth_admin;
