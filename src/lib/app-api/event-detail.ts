/**
 * Event-Detail für die native App (`GET /api/app/v1/events/[id]`).
 *
 * Dieselben Angaben wie die Detailseite der Website, mit ihren Helfern
 * gerechnet: Kopfbild mit Bildnachweis, Beschreibung, Ort, die Zustands-Box
 * (Tickets, Eintritt frei, Abendkasse, kein Online-Verkauf) samt
 * Preiszeilen, Quelle und „Auch gelistet bei", ähnliche Events. Die App
 * rendert nur; persönliche Zustände (gemerkt, gefolgter Künstler) legt sie
 * später selbst darüber, wie die Website nach dem Laden.
 *
 * Pur: keine Datenbank, keine Uhr außer `now`. Die Form ist ein Vertrag mit
 * ausgelieferten App-Versionen (siehe landing.ts).
 */
import type { Event } from '@/types/events';
import { priceBlockItems, type PriceItem } from '@/components/Events/v4/V4PriceBlock';
import { effectiveBundesland, hubLinksFor, type RelatedRow } from '@/components/Events/v4/V4RelatedEvents';
import { BUNDESLAND_NAMES, type BundeslandId } from '@/lib/districtsAT';
import { buildAlsoListedSources, sourceLabelOf, type DuplicateSourceRow, type ListedSource } from '@/lib/events/also-listed-sources';
import { resolvePrimaryEventImage } from '@/lib/event-images/resolveEventImage';
import { bundeslandDisplayName } from '@/lib/i18n/bundesland-names';
import { DE_LOCALE } from '@/lib/site/intl';
import { resolveSourceAttribution } from '@/lib/source-attribution-overrides';
import { decodeEntities } from '@/lib/utils/decode-entities';
import { formatEventDate } from '@/lib/utils/event-time';
import { isLocationApproximate, isLocationTrusted } from '@/lib/utils/location-trust';
import { deriveEventState, isFreeAdmission } from '@/lib/v4/derive-event-state';
import { deriveTicketMeta } from '@/lib/v4/ticket-meta';
import { artistSlug } from '@/lib/artists/directory';
import type { EventLineupData } from '@/lib/events/event-lineup';
import { BILLING_LABEL, BILLING_ORDER } from '@/lib/festivals/display';
import { mapStaticUrl } from '@/lib/v4/map-static-url';
import { APP_MAP_IMAGE_SIZE, absoluteUrl, toAppEventCard, type AppEventCard, type AppLandingContext } from './landing';

export const APP_EVENT_DETAIL_VERSION = 1;

export type AppEventDetailContext = Pick<AppLandingContext, 't' | 'locale' | 'origin'> & {
  /** Öffentliches Mapbox-Token für den Kartenausschnitt; ohne Token kein Bild. */
  mapboxToken?: string | null;
  /** Gibt es zu diesem Künstler-Slug ein Künstlerblatt (`/api/app/v1/artists/[slug]`)? */
  hasArtistPage?: (slug: string) => boolean;
};

/** Zoomstufe des Kartenausschnitts: Straßenzüge rund um den Ort. */
export const APP_EVENT_MAP_ZOOM = 14;

export interface AppLineupArtist {
  name: string;
  /** Tag des Auftritts, wie das Festival ihn nennt („Freitag“); null ohne Angabe. */
  day: string | null;
  /** Bühne; null ohne Angabe. */
  stage: string | null;
  image: string | null;
  /** Slug des Künstlerblatts in der App; null, wenn es keines gibt. */
  slug: string | null;
}

/** Besetzung, gegliedert: bei Festivals nach Rolle (Headliner zuerst), sonst eine Gruppe. */
export interface AppEventLineup {
  groups: Array<{ key: string; label: string; artists: AppLineupArtist[] }>;
  /** Das Festival, zu dem die Besetzung gehört (`/api/app/v1/festivals/[slug]`). */
  festival: { slug: string; name: string } | null;
}

/** Gruppen der Besetzung aus den geladenen Zeilen; null, wenn niemand bekannt ist. */
export function toAppEventLineup(
  data: EventLineupData | null | undefined,
  ctx: Pick<AppEventDetailContext, 'hasArtistPage'> = {},
): AppEventLineup | null {
  if (!data) return null;
  const clean = (name: string | null | undefined) => decodeEntities(name ?? '').trim();

  if (data.festivalArtists.length > 0) {
    const grouped = new Map<string, AppLineupArtist[]>();
    const seen = new Set<string>();
    const sorted = [...data.festivalArtists].sort(
      (a, b) =>
        (a.day_label ?? '~').localeCompare(b.day_label ?? '~', 'de') ||
        (b.confidence_score ?? 0) - (a.confidence_score ?? 0),
    );
    for (const row of sorted) {
      const name = clean(row.artist_name_raw);
      const key = row.billing && row.billing in BILLING_LABEL ? row.billing : 'unknown';
      // Derselbe Act am selben Tag steht einmal da; an zwei Tagen zweimal.
      const id = `${name.toLowerCase()}|${row.day_label ?? ''}`;
      if (!name || seen.has(id)) continue;
      seen.add(id);
      const list = grouped.get(key) ?? [];
      list.push({ name, day: row.day_label?.trim() || null, stage: row.stage_name?.trim() || null, image: null, slug: null });
      grouped.set(key, list);
    }
    const keys = [...grouped.keys()].sort((a, b) => (BILLING_ORDER[a] ?? 99) - (BILLING_ORDER[b] ?? 99));
    if (keys.length > 0) {
      return {
        groups: keys.map(key => ({ key, label: BILLING_LABEL[key] ?? key, artists: grouped.get(key)! })),
        festival: data.festival,
      };
    }
  }

  const seen = new Set<string>();
  const artists: AppLineupArtist[] = [];
  for (const row of data.eventArtists) {
    const name = clean(row.artist_name);
    if (!name || seen.has(name.toLowerCase())) continue;
    seen.add(name.toLowerCase());
    const slug = artistSlug(name);
    artists.push({
      name,
      day: null,
      stage: null,
      image: row.artist_image?.trim() || null,
      slug: slug && ctx.hasArtistPage?.(slug) ? slug : null,
    });
  }
  if (artists.length === 0) return null;
  return { groups: [{ key: 'artists', label: 'Besetzung', artists }], festival: data.festival };
}

/** Zustand der Box ohne persönliche Daten (die legt die App darüber). */
export type AppEventBoxKind = 'ticket' | 'free' | 'doorsale' | 'unknown';

export interface AppEventDetail {
  version: typeof APP_EVENT_DETAIL_VERSION;
  id: string;
  title: string;
  /** Pfad und volle Adresse der Detailseite auf der Website (Teilen). */
  path: string;
  url: string;
  startsAt: string;
  endsAt: string | null;
  /** Ende (sonst Beginn) liegt mehr als 24 Stunden zurück. */
  isPast: boolean;
  hero: {
    /** Großes Bild: das der Quelle, sonst das Kategorie-Foto der Website. */
    image: string;
    /** Weitere Bilder der Quelle für die Galerie (ohne das erste doppelt). */
    gallery: string[];
    /** Bildnachweis; nur am Bild der Quelle, nie am Kategorie-Foto. */
    credit: { text: string; sourceUrl: string | null } | null;
    /** „Freitag, 20. November · 20:00" */
    dateLabel: string;
    /** „Gasometer · Wien" */
    placeLabel: string;
  };
  description: string | null;
  venue: {
    name: string | null;
    address: string | null;
    /** Nur, wenn der Veranstalter nicht ohnehin als Quelle genannt ist. */
    organizer: string | null;
  } | null;
  /** Kategorie zuerst, dann die Tags, ohne Dubletten. */
  chips: string[];
  /** Pflichtangabe: Quelle des Eintrags. */
  source: ListedSource | null;
  /** Quellen der Dubletten, deren Inhalte in diesen Eintrag eingeflossen sind. */
  alsoListed: ListedSource[];
  box: {
    kind: AppEventBoxKind;
    badge: string;
    /** Fette Zeile unter dem Badge; bei Tickets die Anbieterzeile. */
    headline: string;
    sub: string | null;
    /** Großer Ab-Preis („€ 12"); nur mit Zahl in der Quelle. */
    priceFrom: string | null;
    /** Aufgeschlüsselte Preiszeilen (Label leer = ganze Zeile ist der Wert). */
    priceItems: PriceItem[];
    /** Abendkasse: roher Preistext. */
    priceAtDoor: string | null;
    ticket: { url: string; provider: string } | null;
  };
  location: {
    /** Route nur bei belegten Koordinaten. */
    mapsUrl: string | null;
    /** Koordinaten vorhanden, aber nur ungefähr: Hinweis statt Route. */
    approximate: boolean;
    latitude: number | null;
    longitude: number | null;
    /**
     * Kartenausschnitt um den Ort als Bild (Mapbox Static, @2x), mit Pin.
     * Nur bei belegter Position und gesetztem Token. Unter dem Bild muss
     * der Nachweis aus `mapAttribution` stehen.
     */
    mapImage: string | null;
    mapAttribution: string | null;
  };
  /** Besetzung; null, wenn zu diesem Event niemand bekannt ist. */
  lineup: AppEventLineup | null;
  related: {
    heading: string;
    events: AppEventCard[];
  };
  /**
   * „Mehr entdecken": Gemeinde und Bundesland. Die Liste dazu:
   * `GET /events?placeId=<id>` (Gemeinde, `g:<gkz>` wie in `/places`) bzw.
   * `GET /events?bundesland=<id>`. `label` ist „Events in X“, `name` nur X (für einen
   * Filter-Chip). `path` ist die Seite auf der Website, nur zum Teilen.
   */
  hubs: Array<{ kind: 'gemeinde' | 'bundesland'; id: string; label: string; name: string; path: string }>;
  /** Nächste Ausgabe eines vergangenen Events. */
  successor: { id: string; title: string; dateLabel: string } | null;
}

export interface AppEventDetailInput {
  event: Event;
  duplicateSources: DuplicateSourceRow[];
  related: RelatedRow[];
  successor: Event | null;
  now: Date;
  /** Zeilen der Besetzung (`loadEventLineup`); fehlt = keine Besetzung. */
  lineup?: EventLineupData | null;
}

const DAY_MS = 24 * 60 * 60 * 1000;

function box(event: Event, ctx: AppEventDetailContext): AppEventDetail['box'] {
  const t = (key: string, values?: Record<string, string | number>) => ctx.t(`EventDetail.${key}`, values);
  const anon = {
    savedEventIds: new Set<string>(),
    followedArtistIds: new Set<string>(),
    artistMatchEventIds: new Set<string>(),
    lineupMatchEventIds: new Set<string>(),
  };
  const state = deriveEventState(event, anon);
  const { provider, priceFrom, priceAtDoor } = deriveTicketMeta(event);
  const labels = { admission: t('admission'), from: t('from') };
  const prices = { priceText: event.price_text, priceMin: event.price_min, priceMax: event.price_max };

  // Wie V4SideBox: Kaufen nur mit Anbieter und Link, sonst „unbekannt".
  if (state === 'ticket' && provider && event.ticket_url) {
    return {
      kind: 'ticket',
      badge: t('badgeTicket'),
      headline: t('providerLine', { name: provider }),
      sub: null,
      priceFrom: priceFrom ? priceFrom.replace(/^ab\s*/i, '') : null,
      priceItems: priceFrom ? [] : priceBlockItems(prices, labels),
      priceAtDoor: null,
      ticket: { url: event.ticket_url, provider },
    };
  }
  if (state === 'free') {
    return {
      kind: 'free',
      badge: t('badgeFree'),
      headline: t('freeHeadline'),
      sub: t('freeSub'),
      priceFrom: null,
      priceItems: priceBlockItems({ ...prices, priceTier: 'gratis' }, labels),
      priceAtDoor: null,
      ticket: null,
    };
  }
  if (state === 'soldout') {
    // Die App kennt keine eigene Art dafür (Vertrag: vier Arten). Sie zeichnet
    // die neutrale Box, Badge und Zeile sagen, was Sache ist. Kein Preis,
    // kein Kauf-Link.
    const bookedOut = isFreeAdmission(event);
    return {
      kind: 'unknown',
      badge: bookedOut ? t('badgeBookedOut') : t('badgeSoldout'),
      headline: bookedOut ? t('bookedOutHeadline') : t('soldoutHeadline'),
      sub: null,
      priceFrom: null,
      priceItems: [],
      priceAtDoor: null,
      ticket: null,
    };
  }
  if (state === 'doorsale') {
    return {
      kind: 'doorsale',
      badge: t('badgeDoorsale'),
      headline: t('doorsaleHeadline'),
      sub: t('doorsaleSub'),
      priceFrom: null,
      priceItems: [],
      priceAtDoor: priceAtDoor ?? null,
      ticket: null,
    };
  }
  return {
    kind: 'unknown',
    badge: t('badgeUnknown'),
    headline: t('unknownHeadline'),
    sub: t('unknownSub'),
    priceFrom: null,
    priceItems: priceBlockItems({ ...prices, priceTier: event.price_tier }, labels),
    priceAtDoor: null,
    ticket: null,
  };
}

export function toAppEventDetail(input: AppEventDetailInput, ctx: AppEventDetailContext): AppEventDetail {
  const { event, now } = input;
  const intl = ctx.locale === 'de' ? DE_LOCALE : 'en-GB';
  const long = { weekday: 'long', day: 'numeric', month: 'long' } as const;
  const card = toAppEventCard(event, { ...ctx, mapboxToken: null });

  // Quelle und Dubletten-Quellen wie V4EventDetail (Attributionspflicht).
  const attribution = resolveSourceAttribution(event);
  const sourceLabel = sourceLabelOf(attribution);

  // Bild wie V4EventDetail: Mini-Bilder weichen dem Kategorie-Foto, der
  // Bildnachweis steht nur am Bild der Quelle.
  const heroImage = resolvePrimaryEventImage({
    imageUrl: event.image_url,
    imageWidth: event.image_width,
    sourceId: event.source_id,
    category: event.category,
    title: event.title,
    bundesland: event.bundesland,
  });
  const images = (event.images ?? []).filter((url): url is string => typeof url === 'string' && url.trim() !== '');
  const showsSourceImage = images.length > 1 || heroImage === event.image_url?.trim();
  const gallery = images.length > 1 ? images.filter(url => url !== heroImage) : [];

  const venueName = event.location_name?.trim() || null;
  const address = event.address?.trim() && event.address.trim() !== venueName ? event.address.trim() : null;
  const organizer =
    event.organizer?.trim() && event.organizer.trim() !== attribution.name?.trim() ? event.organizer.trim() : null;

  const trusted = isLocationTrusted(event);
  const end = event.end_date || event.start_date;
  const bl = effectiveBundesland(event);
  const mapImage =
    trusted && ctx.mapboxToken && event.latitude != null && event.longitude != null
      ? mapStaticUrl([{ lng: event.longitude, lat: event.latitude }], {
          ...APP_MAP_IMAGE_SIZE,
          token: ctx.mapboxToken,
          retina: true,
          camera: { lng: event.longitude, lat: event.latitude, zoom: APP_EVENT_MAP_ZOOM },
        })
      : null;

  return {
    version: APP_EVENT_DETAIL_VERSION,
    id: event.id,
    title: card.title,
    path: card.path,
    url: `${ctx.origin}${card.path}`,
    startsAt: card.startsAt,
    endsAt: event.end_date ?? null,
    isPast: end ? new Date(end).getTime() < now.getTime() - DAY_MS : false,
    hero: {
      image: absoluteUrl(heroImage, ctx.origin),
      gallery,
      credit:
        showsSourceImage && event.image_credit
          ? { text: event.image_credit, sourceUrl: event.source_url ?? attribution.url ?? null }
          : null,
      dateLabel: formatEventDate({ start_date: event.start_date }, intl, long).label,
      placeLabel: [event.location_name, event.bundesland ? bundeslandDisplayName(event.bundesland, ctx.locale) : null]
        .filter(Boolean)
        .join(' · '),
    },
    description: event.description?.trim() ? decodeEntities(event.description.trim()) : null,
    venue: venueName || address ? { name: venueName, address, organizer } : null,
    chips: [...new Set([event.category, ...(event.tags ?? [])].filter((c): c is string => Boolean(c)))],
    source: sourceLabel ? { label: sourceLabel, url: attribution.url ?? null } : null,
    alsoListed: buildAlsoListedSources(attribution, input.duplicateSources),
    box: box(event, ctx),
    location: {
      mapsUrl: trusted
        ? `https://www.google.com/maps/dir/?api=1&destination=${event.latitude},${event.longitude}`
        : null,
      approximate: isLocationApproximate(event),
      latitude: trusted ? (event.latitude ?? null) : null,
      longitude: trusted ? (event.longitude ?? null) : null,
      mapImage,
      mapAttribution: mapImage ? '© Mapbox © OpenStreetMap' : null,
    },
    lineup: toAppEventLineup(input.lineup, ctx),
    related: {
      heading:
        bl && bl in BUNDESLAND_NAMES
          ? ctx.t('EventDetail.relatedHeadingIn', { region: BUNDESLAND_NAMES[bl as BundeslandId] })
          : ctx.t('EventDetail.relatedHeading'),
      events: input.related.map(row => toAppEventCard(row as unknown as Event, { ...ctx, mapboxToken: null })),
    },
    hubs: hubLinksFor(event).map(h => ({ kind: h.kind, id: h.id, label: h.label, name: h.name, path: h.href })),
    successor: input.successor
      ? {
          id: input.successor.id,
          title: decodeEntities(input.successor.title ?? ''),
          dateLabel: formatEventDate(input.successor, intl, long).label,
        }
      : null,
  };
}
