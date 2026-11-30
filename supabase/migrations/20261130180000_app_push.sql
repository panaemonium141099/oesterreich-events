-- Mitteilungen aufs Handy (App, Expo-Push). Vertrag: docs/app-api-push.md.
--
--   push_devices      Expo-Push-Token je Gerät. Ein Token gehört genau einem
--                     Konto (Anmelden auf einem fremden Gerät übernimmt es).
--                     Nutzer sehen und löschen ihre Geräte; angelegt wird über
--                     /api/app/v1/me/devices mit dem Service-Schlüssel.
--   push_deliveries   je Zeile in `notifications` höchstens ein Versand
--                     (Schlüssel notification_id): zurückgestellt (Ruhezeit),
--                     gesendet, übersprungen oder gescheitert, mit den Tickets
--                     von Expo für die Quittungen. Nur service_role.
--   notification_preferences.channel_push / social_enabled
--                     Push an/aus und soziale Mitteilungen an/aus.
--
-- Den Versand macht /api/cron/push-dispatch (jede Minute, systemd-Timer):
-- er liest neue Zeilen aus `notifications`, damit Handy und Glocke immer
-- dasselbe zeigen, egal welcher Teil der Website die Zeile geschrieben hat.
--
-- Anwendung auf Prod (Hetzner, /opt/supabase):
--   docker compose exec -T db psql -U supabase_admin -d postgres -v ON_ERROR_STOP=1 < <datei>

SET lock_timeout = '10s';

BEGIN;

CREATE TABLE IF NOT EXISTS public.push_devices (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id       uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  token         text NOT NULL UNIQUE CHECK (token ~ '^Expo(nent)?PushToken\[[A-Za-z0-9_-]{10,}\]$'),
  platform      text NOT NULL CHECK (platform IN ('ios', 'android')),
  device_id     text CHECK (char_length(device_id) <= 100),
  app_version   text CHECK (char_length(app_version) <= 40),
  created_at    timestamptz NOT NULL DEFAULT now(),
  last_seen_at  timestamptz NOT NULL DEFAULT now(),
  -- gesetzt, wenn Expo das Token als ungültig meldet (DeviceNotRegistered)
  disabled_at   timestamptz
);
CREATE INDEX IF NOT EXISTS push_devices_user_idx ON public.push_devices (user_id) WHERE disabled_at IS NULL;

ALTER TABLE public.push_devices ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.push_devices FROM PUBLIC, anon, authenticated;
GRANT SELECT, DELETE ON public.push_devices TO authenticated;
GRANT ALL ON public.push_devices TO service_role;
DROP POLICY IF EXISTS push_devices_own_select ON public.push_devices;
DROP POLICY IF EXISTS push_devices_own_delete ON public.push_devices;
CREATE POLICY push_devices_own_select ON public.push_devices
  FOR SELECT TO authenticated USING ((SELECT auth.uid()) = user_id);
CREATE POLICY push_devices_own_delete ON public.push_devices
  FOR DELETE TO authenticated USING ((SELECT auth.uid()) = user_id);

CREATE TABLE IF NOT EXISTS public.push_deliveries (
  notification_id    uuid PRIMARY KEY REFERENCES public.notifications(id) ON DELETE CASCADE,
  user_id            uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  status             text NOT NULL CHECK (status IN ('deferred', 'sent', 'skipped', 'failed')),
  reason             text,
  channel            text,
  send_after         timestamptz NOT NULL DEFAULT now(),
  tickets            jsonb NOT NULL DEFAULT '[]'::jsonb,
  attempts           integer NOT NULL DEFAULT 0,
  created_at         timestamptz NOT NULL DEFAULT now(),
  sent_at            timestamptz,
  receipts_checked_at timestamptz
);
CREATE INDEX IF NOT EXISTS push_deliveries_due_idx ON public.push_deliveries (send_after) WHERE status = 'deferred';
CREATE INDEX IF NOT EXISTS push_deliveries_receipts_idx ON public.push_deliveries (sent_at)
  WHERE status = 'sent' AND receipts_checked_at IS NULL;
CREATE INDEX IF NOT EXISTS push_deliveries_user_idx ON public.push_deliveries (user_id);

ALTER TABLE public.push_deliveries ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.push_deliveries FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.push_deliveries TO service_role;

-- Der Versand sucht neue Mitteilungen der letzten 24 Stunden.
CREATE INDEX IF NOT EXISTS notifications_created_idx ON public.notifications (created_at);

ALTER TABLE public.notification_preferences ADD COLUMN IF NOT EXISTS channel_push boolean NOT NULL DEFAULT true;
ALTER TABLE public.notification_preferences ADD COLUMN IF NOT EXISTS social_enabled boolean NOT NULL DEFAULT true;

COMMIT;

NOTIFY pgrst, 'reload schema';
