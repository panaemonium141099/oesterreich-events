/**
 * V4RelatedEvents — „Das könnte dich auch interessieren" + Hub-Links
 * unter dem Event-Detail (MASTERPLAN §8.1: Session-Tiefe 1,4 → 3+,
 * interne Verlinkung zu den SEO-Hubs).
 *
 * RSC, ISR-sicher: cookie-freier Anon-Client (die Detailseite läuft mit
 * revalidate=3600 — jeder cookies()-Touch würde sie mit einem Runtime-500
 * aus dem statischen Pfad kippen, siehe Kommentar in page.tsx).
 *
 * Query-Disziplin (Micro-DB!): bundesland + start_date nutzen den
 * Composite-Index mit Early-Exit; category ist Residualfilter. Ohne
 * ableitbares Bundesland füllt Stufe 3 österreichweit (siehe fetchRelated).
 *
 * Nur Österreich: Jede Stufe filtert auf SITE_COUNTRY. Der Filter auf das
 * Bundesland reicht allein nicht, und Stufe 3 läuft ganz ohne ihn; sonst
 * landeten DE/CH-Events aus dem Eventim-Feed in der Sektion.
 */

import { getLocale, getTranslations } from 'next-intl/server';
import { Link } from '@/i18n/navigation';
import { createClient } from '@supabase/supabase-js';
import { EventNearbyActivities } from '@/components/Activities/NearbyActivitiesSection';
import { TourBox } from '@/components/Affiliate/TourBox';
import { V4NearbyStays } from '@/components/Events/v4/V4NearbyStays';
import { buildEventUrlV2 } from '@/lib/utils/slugify';
import { EventImage } from '@/components/Events/EventImage';
import { ALL_GEMEINDEN } from '@/lib/gemeinden/data';
import { BUNDESLAND_NAMES, type BundeslandId } from '@/lib/districtsAT';
import { getBundeslandFromPLZ } from '@/lib/location/plz-bundesland';
import type { Event } from '@/types/events';
import { formatEventDate } from '@/lib/utils/event-time';
import { SITE_COUNTRY } from '@/lib/site-country';
import { DE_LOCALE } from '@/lib/site/intl';

/**
 * Effektives Bundesland: DB-Wert, sonst deterministisch aus der PLZ.
 * 16 % der kommenden Events (gemessen 2026-07-08: 5 506 von 34 163) haben
 * bundesland NULL, 94 % davon aber eine PLZ — ohne den Fallback bekämen
 * genau diese Events weder Related-Sektion noch Hub-Links (so entdeckt am
 * Vivaldi-Karlskirche-Event, PLZ 1040, bundesland NULL).
 *
 * Guards: Ableitung NUR für AT-Events (country fehlt oder 'AT') mit
 * 4-stelliger PLZ. getBundeslandFromPLZ prüft nur Ziffern-Präfixe — eine
 * deutsche 10115 würde sonst zu 'wien', eine Schweizer 8001 zu
 * 'steiermark' (im Test gefangen, bevor es live ging).
 */
export function effectiveBundesland(
  event: Pick<Event, 'bundesland' | 'postal_code' | 'country'>,
): string | null {
  if (event.bundesland) return event.bundesland;
  if (event.country && event.country !== 'AT') return null;
  if (!event.postal_code || !/^\d{4}$/.test(event.postal_code.trim())) return null;
  return getBundeslandFromPLZ(event.postal_code.trim());
}

const LIMIT_SHOWN = 6;
const POOL = 18; // Reserve für die zweistufige Dedupe (Recurring + Cross-Source)

export interface RelatedRow {
  id: string;
  slug: string | null;
  title: string;
  start_date: string;
  location_name: string | null;
  postal_code: string | null;
  address: string | null;
  bundesland: string | null;
  category: string | null;
  image_url: string | null;
  /** optional: aeltere Fixtures/Aufrufer liefern die Spalte nicht */
  image_width?: number | null;
}

/*
 * Die frueheren Kategorie-Gradienten (Musik = lila, Kultur = blau ...) sind
 * entfallen. Sie sprangen ein, sobald image_url null war — was auf rund ein
 * Fuenftel der Events zutrifft — und erzeugten einen sichtbaren Widerspruch:
 * die Karte zeigte eine lila Flaeche mit "MUSIK", die Detailseite desselben
 * Events darunter ein richtiges Bild. Grund war, dass nur die Detailseite
 * ueber resolvePrimaryEventImage() lief. <EventImage> zieht denselben
 * Resolver in die Karte, liefert also immer ein echtes Bild (Original oder
 * lokaler Kategorie-/Region-Fallback) und macht den Gradienten ueberfluessig.
 */

// Europe/Vienna. Ohne timeZone rendert der Server in UTC (ein 19:00-Event
// stand als "17:00" im SSR-HTML) und Platzhalter-Uhrzeiten wuerden als
// erfundene "02:00" auftauchen — beides siehe event-time.ts (fn-23).
function formatDate(iso: string, fmt: string): string {
  return formatEventDate({ start_date: iso }, fmt, {
    weekday: 'short', day: 'numeric', month: 'short',
  }).label;
}

/** Normalisierter Titel als Dedupe-Schlüssel: lowercase, Diakritika
 *  (NFD-Combining-Marks U+0300–U+036F) und Satzzeichen raus,
 *  Whitespace kollabiert. */
function normTitle(t: string | null): string {
  return (t ?? '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

/**
 * Dedupe in zwei Stufen (beide live beobachtet, 2026-07-08 am
 * Vivaldi-Karlskirche-Event):
 *
 *  a) Recurring-Events: gleicher Titel + gleiches Bild an N Tagen
 *     belegen sonst mehrere Slots (Landing-Muster).
 *  b) Cross-Source-Duplikate mit IDENTISCHEM Zeitpunkt: "Nina Chuba" kam
 *     doppelt (gleiche Zeit, andere Bild-URL — Titel+Bild-Key griff
 *     nicht), "Eine kleine Nachtmusik" vs. "Eine kleine Nachtmusik -
 *     Kapuzinerkirche" (Venue-Suffix im Titel). Regel: gleiche
 *     start_date UND (Titel gleich ODER einer ist Präfix des anderen,
 *     kürzerer Titel ≥ 6 Zeichen gegen "Fest"-artige False-Positives).
 *     Beim Merge gewinnt der Datensatz MIT Bild.
 *
 * Die DB-Dedup-Pipeline markiert solche Paare eigentlich als
 * publish_status='duplicate' — sie lief aber 10 Wochen nicht; diese
 * Anzeige-Dedupe bleibt als Sicherheitsnetz unabhängig davon sinnvoll.
 */
export function dedupe(rows: RelatedRow[]): RelatedRow[] {
  const seenTitleImage = new Set<string>();
  const out: RelatedRow[] = [];

  for (const r of rows) {
    const nt = normTitle(r.title);

    // a) Recurring über Tage hinweg
    const tiKey = `${nt}::${(r.image_url ?? '').trim()}`;
    if (nt && seenTitleImage.has(tiKey)) continue;

    // b) Gleicher Zeitpunkt + Titel-Gleichheit/Präfix
    const dupIdx = out.findIndex(k => {
      if (k.start_date !== r.start_date) return false;
      const kt = normTitle(k.title);
      if (!kt || !nt) return false;
      if (kt === nt) return true;
      const shorter = kt.length <= nt.length ? kt : nt;
      const longer = kt.length <= nt.length ? nt : kt;
      return shorter.length >= 6 && longer.startsWith(shorter);
    });
    if (dupIdx >= 0) {
      if (!out[dupIdx].image_url && r.image_url) out[dupIdx] = r;
      continue;
    }

    seenTitleImage.add(tiKey);
    out.push(r);
  }
  return out;
}

const RELATED_COLS =
  'id, slug, title, start_date, location_name, postal_code, address, bundesland, category, image_url, image_width';

export async function fetchRelated(event: Event): Promise<RelatedRow[]> {
  // Die Sektion muss auf JEDER Detailseite erscheinen (User-Vorgabe
  // 2026-07-15). Ohne ableitbares Bundesland (~900 Events ohne bl+PLZ)
  // wird direkt österreichweit gefüllt; auch die bl-Pfade fallen bei
  // dünnem Ergebnis österreichweit zurück. Der unpräfixte Datums-Walk
  // ist unkritisch: identische Query-Form wie /widget/oesterreich
  // (dichter idx_events_start_date-Walk, per EXPLAIN belegt).
  const bl = effectiveBundesland(event);

  const supabase = createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    { auth: { persistSession: false } },
  );

  const base = (withBl: boolean) => {
    let q = supabase
      .from('events')
      .select(RELATED_COLS)
      .eq('visibility', 'public')
      .eq('country', SITE_COUNTRY)
      .in('publish_status', ['published', 'published_low_confidence'])
      .gte('start_date', new Date().toISOString())
      .neq('id', event.id)
      .order('start_date', { ascending: true })
      .limit(POOL);
    if (withBl && bl) q = q.eq('bundesland', bl);
    return q;
  };

  // 1. Gleiche Kategorie im gleichen Bundesland
  let rows: RelatedRow[] = [];
  if (event.category && bl) {
    const { data, error } = await base(true).eq('category', event.category);
    if (error) console.error('[related] category query failed:', error);
    rows = dedupe((data ?? []) as RelatedRow[]);
  }

  // 2. Fallback: Kategorie offen lassen, wenn zu dünn
  if (rows.length < 3 && bl) {
    const { data, error } = await base(true);
    if (error) console.error('[related] fallback query failed:', error);
    const merged = [...rows, ...((data ?? []) as RelatedRow[]).filter(r => !rows.some(x => x.id === r.id))];
    rows = dedupe(merged);
  }

  // 3. Letzte Stufe: österreichweit — garantiert eine gefüllte Sektion
  //    auch ohne Bundesland/PLZ oder in dünn besiedelten Regionen.
  //    Ohne Bundesland hält nur der Länderfilter in base() DE/CH fern.
  if (rows.length < 3) {
    const { data, error } = await base(false);
    if (error) console.error('[related] at-wide query failed:', error);
    const merged = [...rows, ...((data ?? []) as RelatedRow[]).filter(r => !rows.some(x => x.id === r.id))];
    rows = dedupe(merged);
  }

  return rows.slice(0, LIMIT_SHOWN);
}

export interface HubLink {
  href: string;
  label: string;
  /** Name allein („Ollersdorf im Burgenland“, „Burgenland“), für die App. */
  name: string;
  /** Für die App (Filter statt Pfad): Gemeinde als `g:<gkz>` wie in
   *  `/api/app/v1/places`, Bundesland als ID (`burgenland`). */
  kind: 'gemeinde' | 'bundesland';
  id: string;
}

/** Hub-Links: Gemeinde via PLZ-Registry-Lookup (nur wenn der Hub wirklich
 *  existiert — kein toter Link), Bundesland via ID-Whitelist. */
export function hubLinksFor(
  event: Pick<Event, 'postal_code' | 'bundesland' | 'country'>,
): HubLink[] {
  const links: HubLink[] = [];
  // Gemeinde-Lookup nur für AT — Schweizer PLZs sind ebenfalls 4-stellig
  // und könnten mit einer AT-Gemeinde-PLZ kollidieren.
  if (event.postal_code && (!event.country || event.country === 'AT')) {
    const g = ALL_GEMEINDEN.find(x => x.plz === event.postal_code);
    if (g) links.push({ href: `/gemeinde/${g.slug}`, label: `Events in ${g.name}`, name: g.name, kind: 'gemeinde', id: `g:${g.gkz}` });
  }
  const bl = effectiveBundesland(event);
  if (bl && bl in BUNDESLAND_NAMES) {
    links.push({
      kind: 'bundesland',
      id: bl,
      href: `/${bl}`,
      label: `Events in ${BUNDESLAND_NAMES[bl as BundeslandId]}`,
      name: BUNDESLAND_NAMES[bl as BundeslandId],
    });
  }
  return links;
}

export async function V4RelatedEvents({ event }: { event: Event }) {
  const [related, t, locale] = await Promise.all([
    fetchRelated(event),
    getTranslations('EventDetail'),
    getLocale(),
  ]);
  const dateFmt = locale === 'de' ? DE_LOCALE : 'en-GB';
  const hubs = hubLinksFor(event);
  const bl = effectiveBundesland(event);

  // fn-18 Task 4 — "In der Naehe erleben": Aktivitaeten-Cross-Link unter
  // dem Event-Detail (max 3, <= 10 km). Andockstelle bewusst hier statt
  // in page.tsx: die Sektion erscheint damit auch im Sheet/Modal, laedt
  // selbst ueber den gecachten Loader und rendert null ohne Treffer.
  // fn-21: "Unterkuenfte in der Naehe" (Booking-Affiliate) direkt unter
  // den Aktivitaeten — gleiche Andockstelle, rendert null ohne Treffer.
  const nearbyActivities =
    event.latitude != null && event.longitude != null ? (
      <>
        <EventNearbyActivities lat={event.latitude} lng={event.longitude} />
        <V4NearbyStays event={event} />
      </>
    ) : null;

  // fn-22: Touren-Box (GetYourGuide) unter den Unterkuenften. Bewusst
  // ausserhalb des lat/lng-Zweigs: sie braucht keine Koordinaten,
  // sondern nur Ort bzw. Bundesland.
  const tourBox = (
    <TourBox
      widget="activities"
      address={event.address}
      locationName={event.location_name}
      bundesland={bl}
      placement={`event-${String(event.id).slice(0, 8)}`}
    />
  );

  if (related.length === 0 && hubs.length === 0)
    return (
      <>
        {tourBox}
        {nearbyActivities}
      </>
    );

  return (
    <>
    {/* id="similar-events": Scroll-Ziel der "Ähnliche Events"-CTAs in
        V4SoldoutBox + V4MobileStickyBar (soldout). Der Anker in
        V4EventDetailContent rendert nur bei hasSimilar — und der
        similar-Prop wird nirgends gesetzt; DIESE Sektion ist auf
        Voll-Seite wie Sheet das reale Sprungziel. */}
    <section id="similar-events" className="bg-[var(--v4-surface)] text-[var(--v4-ink)]">
      <div className="max-w-[1180px] mx-auto px-4 md:px-14 py-10 md:py-14">
        {related.length > 0 && (
          <>
            <p className="text-[10.5px] font-semibold uppercase tracking-[0.22em] text-[var(--v4-ink-50)] mb-2">
              {t('relatedEyebrow')}
            </p>
            <h2 className="text-[22px] md:text-[26px] font-bold leading-tight tracking-[-0.025em] mb-6">
              {bl && bl in BUNDESLAND_NAMES
                ? t('relatedHeadingIn', { region: BUNDESLAND_NAMES[bl as BundeslandId] })
                : t('relatedHeading')}
            </h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4 mb-8">
              {related.map(ev => {
                return (
                  <Link
                    key={ev.id}
                    href={buildEventUrlV2(ev)}
                    className="press-haptic flex flex-col rounded-2xl overflow-hidden border border-[var(--v4-hairline-2)] bg-[var(--v4-surface-elevated)] hover:border-[var(--v4-hairline-3)] transition-colors"
                  >
                    <div className="w-full aspect-[16/9] relative overflow-hidden">
                      <EventImage
                        src={ev.image_url}
                        category={ev.category}
                        title={ev.title}
                        bundesland={ev.bundesland}
                        imageWidth={ev.image_width}
                        alt=""
                        wrapperClassName="absolute inset-0"
                        sizes="(max-width: 640px) 100vw, (max-width: 1024px) 50vw, 33vw"
                      />
                    </div>
                    <div className="p-4 flex flex-col gap-1.5">
                      <p className="text-[10.5px] uppercase tracking-[0.18em] font-semibold text-[var(--v4-ink-50)]">
                        {formatDate(ev.start_date, dateFmt)}
                      </p>
                      <h3 className="text-[15px] font-semibold leading-tight line-clamp-2">{ev.title}</h3>
                      {ev.location_name && (
                        <p className="text-[12.5px] text-[var(--v4-ink-70)] line-clamp-1">{ev.location_name}</p>
                      )}
                    </div>
                  </Link>
                );
              })}
            </div>
          </>
        )}

        {hubs.length > 0 && (
          <div className="flex flex-wrap items-center gap-2.5 pt-2 border-t border-[var(--v4-hairline-1)] mt-2">
            <span className="text-[11px] uppercase tracking-[0.18em] font-semibold text-[var(--v4-ink-50)] mr-1 pt-4">
              {t('moreDiscover')}
            </span>
            {hubs.map(h => (
              <Link
                key={h.href}
                href={h.href}
                className="press-haptic mt-4 inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full border border-[var(--v4-hairline-3)] text-[12.5px] font-semibold text-[var(--v4-ink)] hover:bg-[var(--v4-surface-elevated)] transition-colors"
              >
                {/* hubLinksFor liefert deutsche "Events in X"-Labels (auch fürs
                    Breadcrumb-JSON-LD der Detailseite) — hier nur die ANZEIGE
                    über die Message ziehen, Ortsname bleibt der Datenwert. */}
                {t('eventsIn', { name: h.label.replace(/^Events in /, '') })}
                <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><polyline points="9 18 15 12 9 6"/></svg>
              </Link>
            ))}
            <Link
              href="/entdecken"
              className="press-haptic mt-4 inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full border border-[var(--v4-hairline-3)] text-[12.5px] font-semibold text-[var(--v4-ink)] hover:bg-[var(--v4-surface-elevated)] transition-colors"
            >
              {t('allEvents')}
              <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><polyline points="9 18 15 12 9 6"/></svg>
            </Link>
          </div>
        )}
      </div>
    </section>
    {/* Touren direkt unter den aehnlichen Events — weiter unten, hinter
        Aktivitaeten und Unterkuenften, hat sie praktisch niemand gesehen. */}
    {tourBox}
    {nearbyActivities}
    </>
  );
}
