-- Inserate: Land der Seite, auf der eingereicht wurde.
--
-- lasstreffen.de nimmt ab 12/2026 Inserate an. Bisher stand das Land
-- nirgends: die Freigabe setzte fest 'AT', ein deutsches Inserat wäre als
-- österreichisches Event entstanden und auf keiner Seite erschienen
-- (lasstreffen.at zeigt nur AT-Orte, lasstreffen.de nur country = 'DE').
--
-- Freigegeben wird weiter im Admin von lasstreffen.at; die Freigabe liest
-- das Land aus dieser Spalte (src/lib/inserate/approve.ts) und sucht die
-- Koordinaten im Land des Inserats.
--
-- Bestehende Zeilen sind alle von lasstreffen.at: Vorgabe 'AT'.
--
-- REIHENFOLGE: vor dem Deploy ausführen. Die Inserat-Route schreibt die
-- Spalte bei jeder Einreichung, auch auf lasstreffen.at; ohne Spalte
-- scheitert jede Einreichung mit einem Fehler.
--
-- Anwendung auf Prod (Hetzner, /opt/supabase):
--   docker compose exec -T db psql -U supabase_admin -d postgres < <datei>

set statement_timeout = '5min';

alter table public.event_submissions
  add column if not exists country text not null default 'AT';

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'event_submissions_country_check'
      and conrelid = 'public.event_submissions'::regclass
  ) then
    alter table public.event_submissions
      add constraint event_submissions_country_check check (country in ('AT', 'DE'));
  end if;
end
$$;

comment on column public.event_submissions.country is
  'Land der Seite, auf der das Inserat eingereicht wurde (AT = lasstreffen.at, '
  'DE = lasstreffen.de). Bestimmt bei der Freigabe events.country, die Form '
  'der PLZ, die Liste der Bundesländer und das Land der Koordinatensuche.';

notify pgrst, 'reload schema';
select pg_sleep(0.5);
notify pgrst, 'reload schema';

do $$
begin
  if not exists (
    select 1 from information_schema.columns
    where table_schema = 'public'
      and table_name   = 'event_submissions'
      and column_name  = 'country'
  ) then
    raise exception 'event_submissions.country fehlt';
  end if;
end
$$;
