-- ad_request pro Tag nach User-Agent und IP-Zahl (2026-10-17)
--
-- Seit 2026-10-17 meldet AdSlot jede AdSense-Anforderung als Analytics-Event
-- `ad_request` (event_data.slot = Anzeigenblock). Damit ist sichtbar, ob ein
-- JS-ausfuehrender Crawler (Beispiel: Baidus Render-Farm aus 116.179.33.x,
-- fester UA Chrome/99.0.4844.51, seit 17.10. per Caddy gesperrt) Anzeigen
-- ausloest. Ein echter Besucher hat wenige Requests pro Session und viele
-- verschiedene UAs; ein Crawler fuehrt zu einem UA mit vielen IPs und
-- Requests, eine Session je Pageview.
--
-- Ausfuehren auf dem Server (Prod-DB nur per SSH):
--   ssh root@157.180.42.4 'docker exec -i supabase-db psql -U postgres' \
--     < docs/ops/ad-request-nach-ua-und-ip.sql

-- 1) Pro Tag und User-Agent: Requests, IPs, Sessions, Slots
select
  (created_at at time zone 'Europe/Vienna')::date as tag,
  user_agent,
  count(*)                               as ad_requests,
  count(distinct ip_hash)                as ips,
  count(distinct session_id)             as sessions,
  count(distinct event_data->>'slot')    as slots
from analytics_events
where event_type = 'ad_request'
  and created_at >= now() - interval '14 days'
group by 1, 2
order by 1 desc, 3 desc;

-- 2) Pro Tag gesamt, mit Verhaeltnis zu den Pageviews der Anzeigen-Seiten
--    (Event-, Aktivitaets- und Blog-Detailseiten tragen Slots)
with t as (
  select
    (created_at at time zone 'Europe/Vienna')::date as tag,
    count(*) filter (where event_type = 'ad_request')  as ad_requests,
    count(distinct ip_hash) filter (where event_type = 'ad_request') as ad_ips,
    count(*) filter (where event_type = 'page_view'
                       and page ~ '^(/en)?/(events|aktivitaet|blog)/') as anzeigen_pageviews
  from analytics_events
  where created_at >= now() - interval '14 days'
    and event_type in ('ad_request', 'page_view')
  group by 1
)
select tag, ad_requests, ad_ips, anzeigen_pageviews,
       round(100.0 * ad_requests / nullif(anzeigen_pageviews, 0), 1) as prozent
from t
order by tag desc;

-- 3) Klicks in Anzeigen (seit 2026-12-20, Event `ad_click`): je Tag, Block und
--    Seitenart, daneben die Klicks auf den Ticket-Knopf. AdSense nennt Klicks
--    nur als Tagessumme; ein Block, der haeufiger geklickt wird als der
--    Ticket-Knopf, steht falsch (MASTERPLAN §3.14, Nachtrag 2026-12-20).
--    `ms_since_ads` ist die Zeit seit dem Laden von adsbygoogle.js: viele
--    Klicks unter zwei Sekunden heissen, die Anzeige erscheint unter dem
--    Finger.
with e as (
  select
    (created_at at time zone 'Europe/Vienna')::date as tag,
    event_type,
    event_data,
    case
      when page ~ '^(/en)?/events/[^/]+/\d{4}-\d{2}-\d{2}/'
        and substring(page from '/(\d{4}-\d{2}-\d{2})/')::date
            < (created_at at time zone 'Europe/Vienna')::date then 'event vorbei'
      when page ~ '^(/en)?/events/' then 'event'
      when page ~ '^(/en)?/blog/' then 'blog'
      when page ~ '^(/en)?/aktivitaet/' then 'aktivitaet'
      else 'sonst'
    end as seitenart
  from analytics_events
  where created_at >= now() - interval '14 days'
    and event_type in ('ad_click', 'ad_request', 'ticket_click', 'ticket_click_mobile')
)
select
  tag,
  seitenart,
  count(*) filter (where event_type = 'ad_request') as ad_requests,
  count(*) filter (where event_type = 'ad_click')   as ad_clicks,
  count(*) filter (where event_type = 'ad_click'
                     and (event_data->>'ms_since_ads')::int < 2000) as ad_clicks_unter_2s,
  count(*) filter (where event_type = 'ad_click'
                     and event_data->>'placement' = 'auto') as ad_clicks_auto,
  count(*) filter (where event_type like 'ticket_click%') as ticket_clicks
from e
group by 1, 2
order by 1 desc, 3 desc;
