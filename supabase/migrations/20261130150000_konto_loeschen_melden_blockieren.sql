-- App-Launch (Store-Pflichten): Konto löschen, Melden, Blockieren.
-- Vertrag: docs/app-api-launch.md.
--
-- 1. plans.user_id hing ohne Kaskade an auth.users: jedes Konto mit einem
--    Plan ließ sich nicht löschen (auch nicht über /api/admin/users/[id]).
--    Jetzt ON DELETE CASCADE wie alle anderen Nutzerdaten.
-- 2. content_reports: Meldungen zu Inhalten anderer. Nutzer legen nur eigene
--    an und sehen nur eigene; bearbeitet wird über den Service-Schlüssel
--    (/api/admin/reports). Eine Kopie des Inhalts bleibt in `snapshot`,
--    damit die Prüfung auch nach dem Löschen möglich ist.
-- 3. user_blocks: wer wen blockiert. Durchgesetzt in der Datenbank über
--    RESTRICTIVE-Policies (UND-verknüpft mit den bestehenden, die bleiben
--    unverändert): Inhalte, Anfragen und Einladungen blockierter Personen
--    sieht der Blockierende nicht mehr. Die blockierte Person erfährt es
--    nicht; ihre eigenen Zeilen sieht sie weiter.
--
-- Anwendung auf Prod (Hetzner, /opt/supabase):
--   docker compose exec -T db psql -U supabase_admin -d postgres -v ON_ERROR_STOP=1 < <datei>

SET lock_timeout = '10s';

BEGIN;

-- ── 1. Pläne löschen mit dem Konto ──────────────────────────────────────
ALTER TABLE public.plans DROP CONSTRAINT IF EXISTS plans_user_id_fkey;
ALTER TABLE public.plans
  ADD CONSTRAINT plans_user_id_fkey FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE CASCADE;

-- ── 2. Meldungen ────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.content_reports (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  -- SET NULL: die Meldung bleibt, auch wenn die meldende Person ihr Konto löscht.
  reporter_id     uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  target_type     text NOT NULL CHECK (target_type IN
                    ('message', 'group_message', 'board_post', 'feed_post', 'feed_comment', 'photo', 'profile', 'group')),
  target_id       uuid NOT NULL,
  target_user_id  uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  reason          text NOT NULL CHECK (reason IN ('harassment', 'spam', 'illegal', 'impersonation', 'other')),
  note            text CHECK (char_length(note) <= 1000),
  snapshot        jsonb NOT NULL DEFAULT '{}'::jsonb,
  status          text NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'removed', 'dismissed')),
  created_at      timestamptz NOT NULL DEFAULT now(),
  resolved_at     timestamptz,
  resolved_by     uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  resolution_note text
);
CREATE INDEX IF NOT EXISTS content_reports_open_idx ON public.content_reports (created_at) WHERE status = 'open';
CREATE INDEX IF NOT EXISTS content_reports_reporter_idx ON public.content_reports (reporter_id);
CREATE INDEX IF NOT EXISTS content_reports_target_user_idx ON public.content_reports (target_user_id);
CREATE INDEX IF NOT EXISTS content_reports_resolved_by_idx ON public.content_reports (resolved_by);
-- Dieselbe Person meldet denselben Inhalt einmal (offen).
CREATE UNIQUE INDEX IF NOT EXISTS content_reports_once_idx
  ON public.content_reports (reporter_id, target_type, target_id) WHERE status = 'open';

ALTER TABLE public.content_reports ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.content_reports FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT ON public.content_reports TO authenticated;
GRANT ALL ON public.content_reports TO service_role;
DROP POLICY IF EXISTS content_reports_own_select ON public.content_reports;
DROP POLICY IF EXISTS content_reports_own_insert ON public.content_reports;
CREATE POLICY content_reports_own_select ON public.content_reports
  FOR SELECT TO authenticated USING ((SELECT auth.uid()) = reporter_id);
CREATE POLICY content_reports_own_insert ON public.content_reports
  FOR INSERT TO authenticated WITH CHECK (
    (SELECT auth.uid()) = reporter_id AND status = 'open' AND resolved_at IS NULL AND resolved_by IS NULL
  );

-- ── 3. Blockieren ───────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.user_blocks (
  blocker_id  uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  blocked_id  uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  created_at  timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (blocker_id, blocked_id),
  CHECK (blocker_id <> blocked_id)
);
CREATE INDEX IF NOT EXISTS user_blocks_blocked_idx ON public.user_blocks (blocked_id);

ALTER TABLE public.user_blocks ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.user_blocks FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, DELETE ON public.user_blocks TO authenticated;
GRANT ALL ON public.user_blocks TO service_role;
DROP POLICY IF EXISTS user_blocks_own_select ON public.user_blocks;
DROP POLICY IF EXISTS user_blocks_own_insert ON public.user_blocks;
DROP POLICY IF EXISTS user_blocks_own_delete ON public.user_blocks;
CREATE POLICY user_blocks_own_select ON public.user_blocks
  FOR SELECT TO authenticated USING ((SELECT auth.uid()) = blocker_id);
CREATE POLICY user_blocks_own_insert ON public.user_blocks
  FOR INSERT TO authenticated WITH CHECK ((SELECT auth.uid()) = blocker_id);
CREATE POLICY user_blocks_own_delete ON public.user_blocks
  FOR DELETE TO authenticated USING ((SELECT auth.uid()) = blocker_id);

-- Hat der Aufrufer diese Person blockiert? Nur lesend; SECURITY DEFINER,
-- damit die Policies anderer Tabellen nicht über die RLS von user_blocks
-- laufen (keine Rekursion, siehe Memory-Policies 2026-11-21).
CREATE OR REPLACE FUNCTION public.blocked_by_me(p_other uuid)
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path TO 'public'
AS $$
  SELECT p_other IS NOT NULL AND EXISTS (
    SELECT 1 FROM public.user_blocks b
    WHERE b.blocker_id = (SELECT auth.uid()) AND b.blocked_id = p_other
  );
$$;
-- Hat diese Person den Aufrufer blockiert? (nur für Einladungen in Gruppen)
CREATE OR REPLACE FUNCTION public.has_blocked_me(p_other uuid)
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path TO 'public'
AS $$
  SELECT p_other IS NOT NULL AND EXISTS (
    SELECT 1 FROM public.user_blocks b
    WHERE b.blocker_id = p_other AND b.blocked_id = (SELECT auth.uid())
  );
$$;
REVOKE ALL ON FUNCTION public.blocked_by_me(uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.has_blocked_me(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.blocked_by_me(uuid) TO anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.has_blocked_me(uuid) TO anon, authenticated, service_role;

-- RESTRICTIVE: gelten zusätzlich zu den bestehenden Policies.
DROP POLICY IF EXISTS blocks_hide_direct_messages ON public.direct_messages;
CREATE POLICY blocks_hide_direct_messages ON public.direct_messages
  AS RESTRICTIVE FOR SELECT TO authenticated USING (NOT public.blocked_by_me(sender_id));

DROP POLICY IF EXISTS blocks_hide_group_messages ON public.group_messages;
CREATE POLICY blocks_hide_group_messages ON public.group_messages
  AS RESTRICTIVE FOR SELECT TO authenticated USING (NOT public.blocked_by_me(user_id));

DROP POLICY IF EXISTS blocks_hide_pinboard ON public.group_pinboard_notes;
CREATE POLICY blocks_hide_pinboard ON public.group_pinboard_notes
  AS RESTRICTIVE FOR SELECT TO authenticated USING (NOT public.blocked_by_me(user_id));

DROP POLICY IF EXISTS blocks_hide_activities ON public.activities;
CREATE POLICY blocks_hide_activities ON public.activities
  AS RESTRICTIVE FOR SELECT TO authenticated USING (NOT public.blocked_by_me(user_id));

DROP POLICY IF EXISTS blocks_hide_activity_comments ON public.activity_comments;
CREATE POLICY blocks_hide_activity_comments ON public.activity_comments
  AS RESTRICTIVE FOR SELECT TO authenticated USING (NOT public.blocked_by_me(user_id));

DROP POLICY IF EXISTS blocks_hide_memory_photos ON public.memory_photos;
CREATE POLICY blocks_hide_memory_photos ON public.memory_photos
  AS RESTRICTIVE FOR SELECT TO authenticated USING (NOT public.blocked_by_me(uploaded_by));

DROP POLICY IF EXISTS blocks_hide_notifications ON public.notifications;
CREATE POLICY blocks_hide_notifications ON public.notifications
  AS RESTRICTIVE FOR SELECT TO authenticated USING (NOT public.blocked_by_me(from_user_id));

-- Anfragen und Einladungen von blockierten Personen sieht der Blockierende nicht.
DROP POLICY IF EXISTS blocks_hide_friend_requests ON public.friendships;
CREATE POLICY blocks_hide_friend_requests ON public.friendships
  AS RESTRICTIVE FOR SELECT TO authenticated
  USING (NOT (addressee_id = (SELECT auth.uid()) AND public.blocked_by_me(requester_id)));

DROP POLICY IF EXISTS blocks_hide_event_invites ON public.event_invites;
CREATE POLICY blocks_hide_event_invites ON public.event_invites
  AS RESTRICTIVE FOR SELECT TO authenticated
  USING (NOT (invited_user_id = (SELECT auth.uid()) AND public.blocked_by_me(invited_by)));

-- In Gruppen aufnehmen kann nur, wen die Person nicht blockiert hat.
DROP POLICY IF EXISTS blocks_no_group_invite ON public.group_members;
CREATE POLICY blocks_no_group_invite ON public.group_members
  AS RESTRICTIVE FOR INSERT TO authenticated
  WITH CHECK (user_id = (SELECT auth.uid()) OR NOT public.has_blocked_me(user_id));

COMMIT;

NOTIFY pgrst, 'reload schema';
