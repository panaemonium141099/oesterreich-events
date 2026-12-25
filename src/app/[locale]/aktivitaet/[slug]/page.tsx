import { notFound, permanentRedirect } from 'next/navigation';
import type { Metadata } from 'next';
import { hasLocale } from 'next-intl';
import { getTranslations, setRequestLocale } from 'next-intl/server';
import { bundeslandDisplayName } from '@/lib/i18n/bundesland-names';
import { routing } from '@/i18n/routing';
import { resolveActivitySlug } from '@/lib/activities/resolver';
import {
  activityResolverStore,
  getActivityById,
} from '@/lib/activities/activity-detail-loaders';
import {
  activityAlternates,
  activityCanonicalUrl,
  isActivityIndexable,
  renderableImageUrls,
} from '@/lib/activities/indexability';
import type { PublicActivity } from '@/lib/activities/public-types';
import { getBundeslandById } from '@/lib/bundeslaender';
import { getGemeindeBySlug } from '@/lib/gemeinden/data';
import { ActivityHero } from '@/components/Activities/ActivityHero';
import { ActivityFacts } from '@/components/Activities/ActivityFacts';
import { ActivityMap } from '@/components/Activities/ActivityMap';
import { ActivityExtrasSlot } from '@/components/Activities/ActivityExtrasSlot';
import { OpenNowBadge } from '@/components/Activities/OpenNowBadge';
import { BookingBox } from '@/components/Activities/BookingBox';
import { hasAffiliateOffer } from '@/lib/affiliate/viator-types';
import { buildActivityTitle, buildActivityDescription } from '@/lib/seo/activity-meta';
import { AdSlot } from '@/components/Ads/AdSlot';

/**
 * ISR wie die Event-Detailseite (events/[...slug]/page.tsx): ohne
 * `revalidate` liefe die Route dynamic und shippt `Cache-Control:
 * private, no-store` — fatal fuer die Google-Indexierung. POI-Daten
 * aendern sich woechentlich (Ingest-Action), 1h ist grosszuegig frisch.
 */
export const revalidate = 3600;

/** ISR-Opt-in: keine Seite vorgebaut, jeder Slug beim ersten Hit gecacht. */
export const dynamicParams = true;
export async function generateStaticParams() {
  return [];
}

/** Zentrale Aufloesung fuer Page + Metadata (beide Laeufe treffen den
 *  unstable_cache der Loader — kein doppelter DB-Roundtrip). */
async function loadActivity(slugParam: string): Promise<
  | { kind: 'render'; activity: PublicActivity }
  | { kind: 'redirect'; slug: string }
  | { kind: 'not-found' }
> {
  if (!slugParam || slugParam.includes('/')) return { kind: 'not-found' };
  const resolution = await resolveActivitySlug(slugParam, activityResolverStore);
  if (resolution.outcome === 'redirect') return { kind: 'redirect', slug: resolution.slug };
  if (resolution.outcome === 'not-found') return { kind: 'not-found' };
  const activity = await getActivityById(resolution.id);
  return activity ? { kind: 'render', activity } : { kind: 'not-found' };
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ locale: string; slug: string }>;
}): Promise<Metadata> {
  const { locale: rawLocale, slug } = await params;
  const locale = hasLocale(routing.locales, rawLocale) ? rawLocale : routing.defaultLocale;
  const t = await getTranslations({ locale, namespace: 'ActivityMeta' });
  const result = await loadActivity(slug);

  if (result.kind !== 'render') {
    return { title: t('notFound'), robots: { index: false, follow: false } };
  }

  const { activity } = result;
  const bundesland = getBundeslandById(activity.bundesland);
  const bundeslandName = bundesland ? bundeslandDisplayName(bundesland.name, locale) : null;
  const where = activity.town ?? bundeslandName ?? t('austria');

  // SEO 2026-09-01: Titel/Description kommen aus strukturierten Feldern
  // statt aus dem abgeschnittenen Quelltext. Die alte Variante lieferte
  // Snippets wie "Willkommen im Seeschloss Ort!" — 20.492 Impressionen
  // pro Woche brachten dadurch nur 157 Klicks (0,8 % CTR).
  const metaInput = {
    name: activity.name,
    town: activity.town,
    bundeslandName,
    tags: activity.tags,
    description: activity.description,
    descriptionShort: activity.description_short,
    descriptionEn: activity.description_en,
    openingTimes: activity.opening_times,
    priceHint: activity.price_hint,
  };
  const title = buildActivityTitle(metaInput, t);
  const description = buildActivityDescription(metaInput, t, locale);

  // fn-17: eigener /en-Canonical + hreflang-Paar NUR mit vorhandener
  // Uebersetzung — sonst meldeten wir Google zwei URLs mit identischem
  // deutschem Text (gleiche Regel wie bei Events ueber `title_en`).
  const alternates = activityAlternates(activity.slug, locale, !!activity.description_en);

  const metadata: Metadata = {
    title: { absolute: title },
    description,
    alternates,
    openGraph: {
      title: activity.name,
      description,
      type: 'website',
      url: alternates.canonical,
    },
  };

  // Noindex-Gate (Epic E7): Thin-POIs + dauerhaft geschlossene POIs.
  if (!isActivityIndexable(activity)) {
    metadata.robots = { index: false, follow: false };
  }

  return metadata;
}

function buildJsonLd(activity: PublicActivity, locale: string): string {
  const canonical = activityCanonicalUrl(activity.slug);
  // Einheitlicher Default-Typ (Task-Spec): KEINE Typ-Verzweigung in
  // diesem Slice — deterministisch, SEO-diff-arm; Verfeinerung nach
  // Kategorie ist bewusst Follow-up.
  const jsonLd: Record<string, unknown> = {
    '@context': 'https://schema.org',
    '@type': 'TouristAttraction',
    name: activity.name,
    url: canonical,
    geo: {
      '@type': 'GeoCoordinates',
      latitude: activity.lat,
      longitude: activity.lng,
    },
    address: {
      '@type': 'PostalAddress',
      ...(activity.town ? { addressLocality: activity.town } : {}),
      addressCountry: 'AT',
    },
  };

  // Auf /en die Uebersetzung, sonst der deutsche Text. Kein Mischen:
  // ein deutscher Beschreibungstext unter einer englischen Seite waere
  // fuer Rich Results schlechter als gar keiner.
  const description = locale === 'en'
    ? activity.description_en
    : activity.description ?? activity.description_short;
  if (description) jsonLd.description = description.slice(0, 500);

  // Defensiv: images kommt roh aus dem jsonb (nur gecastet) — malformte
  // Eintraege duerfen den ISR-Render nicht crashen (Review-Finding R1).
  const imageUrls = renderableImageUrls(activity.images);
  if (imageUrls.length > 0) jsonLd.image = imageUrls.slice(0, 3);

  return JSON.stringify(jsonLd).replace(/<\/script>/gi, '<\\/script>');
}

export default async function ActivityDetailPage({
  params,
}: {
  params: Promise<{ locale: string; slug: string }>;
}) {
  const { locale: rawLocale, slug } = await params;

  // fn-17: setRequestLocale ist Pflicht, damit getTranslations im
  // statischen ISR-Pass nicht auf Request-Header zurueckfaellt (die
  // Seite wuerde sonst von static auf dynamic kippen).
  setRequestLocale(hasLocale(routing.locales, rawLocale) ? rawLocale : routing.defaultLocale);

  const result = await loadActivity(slug);

  if (result.kind === 'redirect') {
    // 301/308 auf den aktuellen kanonischen Slug (Epic E5). Bewusst die
    // DE-URL (naechster Hop des Event-Musters; /en kanonisiert eh auf DE).
    permanentRedirect(`/aktivitaet/${result.slug}`);
  }
  if (result.kind === 'not-found') {
    notFound();
  }

  const { activity } = result;
  const locale = hasLocale(routing.locales, rawLocale) ? rawLocale : routing.defaultLocale;
  const t = await getTranslations('Activity');

  const bundesland = getBundeslandById(activity.bundesland);
  const gemeinde = activity.gemeinde_slug ? getGemeindeBySlug(activity.gemeinde_slug) : null;
  const jsonLd = buildJsonLd(activity, locale);

  const hasOpening = (activity.opening_times?.length ?? 0) > 0;

  return (
    <div className="min-h-screen bg-black text-white pb-24">
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: jsonLd }} />

      <ActivityHero
        name={activity.name}
        town={activity.town}
        bundeslandLabel={bundesland ? bundeslandDisplayName(bundesland.name, locale) : null}
        tags={activity.tags}
        images={activity.images}
        closedLabel={activity.is_closed ? t('permanentlyClosed') : null}
        imageCreditPrefix={t('imageCredit')}
      >
        {/* "Jetzt geoeffnet" client-seitig (Europe/Vienna, Epic E8) —
            die ISR-Seite bleibt statisch korrekt. Nicht rendern fuer
            geschlossene POIs oder ohne normalisierte Zeiten. */}
        {hasOpening && !activity.is_closed && (
          <OpenNowBadge
            openingTimes={activity.opening_times}
            labels={{ open: t('openNow'), closed: t('closedNow') }}
          />
        )}
      </ActivityHero>

      <ActivityFacts activity={activity} gemeindeName={gemeinde?.name ?? null} />

      <ActivityMap name={activity.name} lat={activity.lat} lng={activity.lng} />

      {/* Affiliate-Buchungsflaeche (Task 5). Serverseitig faellt hier NUR
          die Boolean-Entscheidung "gibt es ein Angebot?" — kein einziges
          Viator-Feld landet im ISR-HTML (Viator-ToS: keine Indexierung
          Viator-spezifischer Inhalte). Inhalt holt die Client-Komponente
          von /api/activities/[id]/booking. Geschlossene POIs bekommen nie
          eine Box (Anzeige-Bedingung visible AND NOT is_closed). */}
      {!activity.is_closed && hasAffiliateOffer(activity.affiliate_product) && (
        <BookingBox
          activityId={activity.id}
          labels={{
            adLabel: t('bookingAdLabel'),
            providerLine: t('bookingProviderLine', { provider: 'Viator' }),
            from: t('bookingFrom'),
            priceDisclaimer: t('bookingPriceDisclaimer'),
            cta: t('bookingCta'),
            reviews: t('bookingReviews'),
            disclosure: t('bookingDisclosure', { provider: 'Viator' }),
          }}
        />
      )}

      {/* Dünne und geschlossene Einträge (noindex) bleiben werbefrei. */}
      <AdSlot unit="aktivitaet" eligible={isActivityIndexable(activity)} />

      {/* Slot-Contract fuer Task 4 (Events in der Naehe) — hier leer. */}
      <ActivityExtrasSlot activity={activity} />
    </div>
  );
}
