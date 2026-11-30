-- notifications.type: erlaubte Arten um die ergänzen, die der Code längst
-- schreibt. Bis 30.11.2026 scheiterten diese Zeilen still an der Prüfung:
--   saved_event_reminder_7d/1d   /api/cron/send-reminders (gemerkte Events;
--                                in Prod gab es keine einzige solche Zeile)
--   comment                      Kommentar im Feed
--   comment_report               gemeldeter Kommentar (an god-Konten)
--   plan_reminder_7d/1d/3h       Plan-Erinnerungen vom Server (Push, PR #512)
-- Wächter: src/__tests__/lib/push/notification-types.test.ts.
--
-- Anwendung auf Prod (Hetzner, /opt/supabase):
--   docker compose exec -T db psql -U supabase_admin -d postgres -v ON_ERROR_STOP=1 < <datei>

SET lock_timeout = '10s';

BEGIN;

ALTER TABLE public.notifications DROP CONSTRAINT IF EXISTS notifications_type_check;
ALTER TABLE public.notifications ADD CONSTRAINT notifications_type_check CHECK (type = ANY (ARRAY[
  'event_reminder', 'friend_request', 'group_invite', 'group_message', 'event_share', 'spotify_match',
  'memory_created', 'system', 'promo', 'artist_reminder_7d', 'artist_reminder_1d',
  'saved_event_reminder_7d', 'saved_event_reminder_1d', 'comment', 'comment_report',
  'plan_reminder_7d', 'plan_reminder_1d', 'plan_reminder_3h'
]));

COMMIT;
