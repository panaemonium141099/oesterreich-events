-- E-Mail-Wechsel abbrechen (Rückfrage 9 der App, 2026-12-01). GoTrue hat
-- dafür keinen Aufruf: ein angefangener Wechsel lässt `new_email` und die
-- beiden Codes am Konto stehen, bis jemand einen neuen Wechsel beginnt.
-- Die Route `DELETE /api/app/v1/me/email-change` ruft diese Funktion mit dem
-- Service-Key für den angemeldeten Nutzer auf.
--
-- Ausführen als supabase_admin (schreibt in auth). Idempotent.

CREATE OR REPLACE FUNCTION public.cancel_email_change(p_user_id uuid)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
  pending boolean;
BEGIN
  SELECT coalesce(email_change, '') <> '' INTO pending FROM auth.users WHERE id = p_user_id;
  IF NOT coalesce(pending, false) THEN
    RETURN false;
  END IF;

  UPDATE auth.users
     SET email_change = '',
         email_change_token_new = '',
         email_change_token_current = '',
         email_change_confirm_status = 0,
         email_change_sent_at = NULL
   WHERE id = p_user_id;

  -- Neuere GoTrue-Versionen führen die Codes zusätzlich hier.
  IF to_regclass('auth.one_time_tokens') IS NOT NULL THEN
    DELETE FROM auth.one_time_tokens
     WHERE user_id = p_user_id
       AND token_type::text IN ('email_change_token_new', 'email_change_token_current');
  END IF;
  RETURN true;
END;
$function$;

-- Nur der Server mit Service-Key (security_audit: keine schreibende
-- SECURITY-DEFINER-Funktion für anon oder authenticated).
REVOKE ALL ON FUNCTION public.cancel_email_change(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.cancel_email_change(uuid) TO service_role;
