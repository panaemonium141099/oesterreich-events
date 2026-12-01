-- E-Mail ändern (App-Übergabe 2.6): Die App ändert die Adresse über den
-- Auth-Server (`auth.updateUser({ email })`, Bestätigung per Code an beide
-- Adressen). `profiles.email` stammt aus der Registrierung
-- (`handle_new_user`) und wurde bisher nie nachgezogen; Lebenszyklus-Mails
-- und der Willkommens-Versand lesen aber dort. Stand 01.12.2026: 102 von
-- 102 Profilen stimmen mit auth.users überein.
--
-- Der Trigger zieht die Adresse nach, sobald der Wechsel bestätigt ist
-- (erst dann ändert GoTrue auth.users.email). Idempotent.

CREATE OR REPLACE FUNCTION public.sync_profile_email()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
BEGIN
  UPDATE public.profiles SET email = NEW.email WHERE id = NEW.id AND email IS DISTINCT FROM NEW.email;
  RETURN NEW;
END;
$function$;

-- Nur der Trigger ruft sie auf (security_audit: keine schreibende
-- SECURITY-DEFINER-Funktion für anon).
REVOKE ALL ON FUNCTION public.sync_profile_email() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS on_auth_user_email_changed ON auth.users;
CREATE TRIGGER on_auth_user_email_changed
  AFTER UPDATE OF email ON auth.users
  FOR EACH ROW
  WHEN (OLD.email IS DISTINCT FROM NEW.email)
  EXECUTE FUNCTION public.sync_profile_email();
