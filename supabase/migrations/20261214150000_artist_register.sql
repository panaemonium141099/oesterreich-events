-- Künstlerregister für die Titel-Verknüpfung (fn-34, Stufe 2 der Künstler-
-- Ausweitung auf lasstreffen.de).
--
-- Die Titel-Verknüpfung (fn-33, src/lib/artists/title-link.ts) kennt nur die
-- Künstler des Eventim-Feeds. Die Entdeckung (src/lib/artists/
-- title-discovery.ts) findet weitere Namen in den Titeln selbst und prüft
-- jeden gegen Wikidata. Diese Tabelle hält das Ergebnis je Name, damit der
-- nächtliche Lauf nur neue Namen nachschlägt:
--   accepted: Wikidata führt den Namen als lebenden Menschen mit
--             künstlerischem Beruf oder als Musik- bzw. Comedy-Gruppe. Der
--             Name gehört zum Vokabular (artist_id 'wd:<external_id>').
--   rejected: reason 'no_entry' (kein passender Eintrag; erneute Prüfung
--             frühestens nach 30 Tagen) oder 'manual'.
--
-- Einen falsch angenommenen Künstler entfernt der Betreiber mit
--   update artist_register set status = 'rejected', reason = 'manual'
--   where name_key = '…';
-- Die Entdeckung dreht das nie zurück, der nächste Lauf löscht seine
-- Titel-Zeilen aus event_artists.
--
-- Lesen und Schreiben: nur der Pipeline-Schritt mit Service-Role. Keine
-- Policy für anon/authenticated (RLS schaltet der Event-Trigger
-- api_rollen_neue_objekte_absichern ohnehin ein); die Website liest die
-- Tabelle nicht, sie liest event_artists.
--
-- Nach dem Ausführen liest PostgREST das Schema neu (NOTIFY am Ende), sonst
-- antwortet /rest/v1/artist_register mit 404.

create table if not exists public.artist_register (
  name_key text primary key,
  name text not null,
  status text not null check (status in ('accepted', 'rejected')),
  register text not null default 'wikidata',
  external_id text,
  kind text check (kind in ('person', 'group')),
  tribute boolean not null default false,
  reason text,
  places integer not null default 0,
  country text not null default 'DE',
  checked_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  constraint artist_register_accepted_has_id check (status <> 'accepted' or external_id is not null)
);

comment on table public.artist_register is
  'Künstler, die die Entdeckung in Veranstaltungstiteln gefunden und gegen Wikidata geprüft hat (fn-34). Vokabular der Titel-Verknüpfung neben dem Eventim-Feed.';
comment on column public.artist_register.name_key is
  'Name als Wortfolge (klein, ohne Diakritika), wie nameKey() in title-link.ts ihn bildet.';
comment on column public.artist_register.reason is
  'Nur bei rejected: no_entry (kein passender Wikidata-Eintrag) oder manual (vom Betreiber entfernt, bleibt).';

create index if not exists artist_register_status_idx
  on public.artist_register (status);

alter table public.artist_register enable row level security;

revoke all on public.artist_register from public, anon, authenticated;
grant all on public.artist_register to service_role;

notify pgrst, 'reload schema';
